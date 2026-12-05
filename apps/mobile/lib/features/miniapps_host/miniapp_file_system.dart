/// The device-side `wx.getFileSystemManager` bridge (ADR 039, PHASE 4).
///
/// The page opens files inside the QuickJS engine, so no file handle ever
/// touches the WebView. [MiniAppFileSystem] owns the `dart:io` files under one
/// app sandbox, answers each `qchat.fs` operation, and returns only paths the
/// page may read back. A path that leaves the sandbox, a missing file or an
/// unsupported compression algorithm is an error code, never a made-up success.
///
/// The service runtime has no synchronous host channel on a device, so the
/// `*Sync` manager methods are answered `API_UNSUPPORTED` by the JavaScript
/// host before they reach Dart. They are still listed in the inventory as
/// `PARTIAL`: the Node host (tests / desktop simulator) provides them.
library;

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:crypto/crypto.dart';
import 'package:path/path.dart' as p;

/// A file-system call the host refused or could not complete.
class MiniAppFileSystemFailure implements Exception {
  const MiniAppFileSystemFailure(this.code, this.message);

  /// A WeChat-style code, e.g. `API_INVALID_ARGUMENT`.
  final String code;

  /// A short message safe to show in the page's `fail` callback.
  final String message;

  @override
  String toString() => 'MiniAppFileSystemFailure($code): $message';
}

/// Opens one document for `wx.openDocument`. The app supplies a native viewer;
/// without one the call reports `API_UNSUPPORTED` instead of a fake success.
typedef MiniAppDocumentOpener =
    Future<void> Function(String filePath, String? fileType, bool showMenu);

/// Saves one file to a user-chosen location for `wx.saveFileToDisk`.
typedef MiniAppDiskSaver = Future<void> Function(String filePath);

/// Owns the sandboxed files behind `qchat.fs`.
///
/// [root] is the app directory (`<filesDir>/miniapps/apps/<appId>`). WeChat's
/// `wxfile://usr` maps to `<root>/usr`, and `wxfile://tmp_*` maps to a file
/// directly under `<root>`. Every other path is resolved relative to it.
class MiniAppFileSystem {
  MiniAppFileSystem({
    required this.root,
    MiniAppDocumentOpener? openDocument,
    MiniAppDiskSaver? saveFileToDisk,
  }) : _openDocument = openDocument,
       _saveFileToDisk = saveFileToDisk;

  final String root;
  final MiniAppDocumentOpener? _openDocument;
  final MiniAppDiskSaver? _saveFileToDisk;

  final Map<int, _OpenFile> _handles = <int, _OpenFile>{};
  int _nextFd = 1;
  int _savedSeq = 0;

  /// Answer one `qchat.fs` request. The result matches the Node API host's
  /// shapes, because the engine-side SDK decodes both hosts the same way.
  Future<Map<String, Object?>> handle(Map<String, Object?> params) async {
    final op = params['op'];
    if (op is! String || op.isEmpty) {
      throw const MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        'op must be a file operation.',
      );
    }
    switch (op) {
      case 'access':
        await _entity(_path(params['path'], 'path')).exists().then((exists) {
          if (!exists) {
            throw const MiniAppFileSystemFailure(
              'API_FAILED',
              'the file does not exist.',
            );
          }
        });
        return const <String, Object?>{};
      case 'appendFile':
        await _file(_path(params['filePath'])).writeAsBytes(
          _bytes(params['dataBase64']),
          mode: FileMode.append,
          flush: false,
        );
        return const <String, Object?>{};
      case 'writeFile':
        await _file(
          _path(params['filePath']),
        ).writeAsBytes(_bytes(params['dataBase64']), flush: false);
        return const <String, Object?>{};
      case 'close':
        return _close(params);
      case 'copyFile':
      case 'rename':
        final source = _path(
          op == 'rename' ? params['oldPath'] : params['srcPath'],
          op == 'rename' ? 'oldPath' : 'srcPath',
        );
        final target = _path(
          op == 'rename' ? params['newPath'] : params['destPath'],
          op == 'rename' ? 'newPath' : 'destPath',
        );
        await _parent(target);
        final entity = _entity(source);
        if (!await entity.exists()) {
          throw const MiniAppFileSystemFailure(
            'API_FAILED',
            'the source file does not exist.',
          );
        }
        if (op == 'rename') {
          await entity.rename(target);
        } else if (entity is File) {
          await entity.copy(target);
        } else {
          await _copyDirectory(Directory(source), Directory(target));
        }
        return const <String, Object?>{};
      case 'fstat':
      case 'stat':
        return _stat(params, op == 'fstat');
      case 'ftruncate':
      case 'truncate':
        return _truncate(params, op == 'ftruncate');
      case 'getFileInfo':
        return _fileInfo(params);
      case 'getSavedFileList':
        return _savedFileList();
      case 'getSavedFileInfo':
        return _savedFileInfo(params);
      case 'mkdir':
        await _mkdir(_path(params['dirPath'], 'dirPath'), params['recursive'] == true);
        return const <String, Object?>{};
      case 'open':
        return _openHandle(params);
      case 'read':
        return _readHandle(params);
      case 'readCompressedFile':
        return _readCompressed(params);
      case 'readFile':
        return _readFile(params);
      case 'readZipEntry':
        return _readZipEntry(params);
      case 'readdir':
        return _readdir(params);
      case 'removeSavedFile':
        return _removeSavedFile(params);
      case 'rmdir':
        await _rmdir(_path(params['dirPath'], 'dirPath'), params['recursive'] == true);
        return const <String, Object?>{};
      case 'saveFile':
        return _saveFile(params);
      case 'unlink':
        await _unlink(_path(params['filePath']));
        return const <String, Object?>{};
      case 'unzip':
        await _unzip(
          _path(params['zipFilePath'], 'zipFilePath'),
          _path(params['targetPath'], 'targetPath'),
        );
        return const <String, Object?>{};
      case 'write':
        return _writeHandle(params);
      case 'openDocument':
        return _openDocumentFile(params);
      case 'saveFileToDisk':
        return _saveToDisk(params);
      default:
        throw MiniAppFileSystemFailure(
          'API_INVALID_ARGUMENT',
          'Unknown file operation: $op.',
        );
    }
  }

  /// Close every open descriptor; called when the Mini App session ends.
  Future<void> close() async {
    final handles = _handles.values.toList();
    _handles.clear();
    for (final entry in handles) {
      try {
        await entry.handle.close();
      } on Object {
        // The session is over; a failed close must not mask the shutdown.
      }
    }
  }

  // --------------------------------------------------------------- paths ----

  /// Map a page path onto the sandbox and reject an escape.
  ///
  /// Audio and video adapters use this to turn a page path into a `dart:io`
  /// path without copying the sandbox rules.
  String resolvePath(String path, [String name = 'filePath']) =>
      _path(path, name);

  /// Map a page path onto the sandbox and reject an escape.
  String _path(Object? value, [String name = 'filePath']) {
    if (value is! String ||
        value.isEmpty ||
        value.length > 1024 ||
        value.contains('\u0000')) {
      throw MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        '$name must be a non-empty path.',
      );
    }
    if (value.startsWith('http://') || value.startsWith('https://')) {
      throw MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        '$name must be a sandbox path, not a network URL.',
      );
    }
    String relative;
    if (value == 'wxfile://usr') {
      relative = 'usr';
    } else if (value.startsWith('wxfile://usr/')) {
      relative = 'usr/${value.substring('wxfile://usr/'.length)}';
    } else if (value.startsWith('wxfile://')) {
      relative = value.substring('wxfile://'.length);
    } else if (value.startsWith('/')) {
      relative = value.substring(1);
    } else {
      relative = value;
    }
    final normalized = p.posix.normalize(relative.replaceAll('\\', '/'));
    if (normalized == '.' ||
        normalized == '..' ||
        normalized.startsWith('../') ||
        p.posix.isAbsolute(normalized)) {
      throw MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        '$name escapes the app sandbox.',
      );
    }
    final parts = normalized.split('/');
    final full = p.normalize(p.joinAll(<String>[root, ...parts]));
    final rootPath = p.normalize(root);
    if (full != rootPath && !p.isWithin(rootPath, full)) {
      throw MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        '$name escapes the app sandbox.',
      );
    }
    return full;
  }

  FileSystemEntity _entity(String path) =>
      FileSystemEntity.typeSync(path) == FileSystemEntityType.directory
      ? Directory(path)
      : File(path);

  File _file(String path) => File(path);

  Future<void> _parent(String path) async {
    final parent = Directory(p.dirname(path));
    if (!await parent.exists()) await parent.create(recursive: true);
  }

  Uint8List _bytes(Object? value) {
    if (value is! String || value.isEmpty) return Uint8List(0);
    try {
      return base64Decode(value);
    } on FormatException {
      throw const MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        'data is not valid base64 bytes.',
      );
    }
  }

  int _int(Object? value, String name, {int fallback = 0}) {
    if (value == null) return fallback;
    if (value is! int || value < 0) {
      throw MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        '$name must be a non-negative integer.',
      );
    }
    return value;
  }

  // --------------------------------------------------------- information ----

  Map<String, Object?> _statOf(FileStat stat) {
    final directory = stat.type == FileSystemEntityType.directory;
    return <String, Object?>{
      'mode': directory ? 0x4000 | 0x1ff : 0x8000 | 0x1b6,
      'size': stat.size,
      'lastAccessedTime': stat.accessed.millisecondsSinceEpoch ~/ 1000,
      'lastModifiedTime': stat.modified.millisecondsSinceEpoch ~/ 1000,
    };
  }

  Future<Map<String, Object?>> _stat(
    Map<String, Object?> params,
    bool descriptor,
  ) async {
    if (descriptor) {
      final fd = _int(params['fd'], 'fd');
      final open = _handles[fd];
      if (open == null) {
        throw const MiniAppFileSystemFailure(
          'API_INVALID_ARGUMENT',
          'the file descriptor is not open.',
        );
      }
      final stat = await File(open.path).stat();
      return <String, Object?>{'stat': _statOf(stat)};
    }
    final path = _path(params['path'], 'path');
    final stat = await _entity(path).stat();
    return <String, Object?>{'stat': _statOf(stat)};
  }

  Future<Map<String, Object?>> _truncate(
    Map<String, Object?> params,
    bool descriptor,
  ) async {
    final length = _int(params['length'], 'length');
    if (descriptor) {
      final fd = _int(params['fd'], 'fd');
      final open = _handles[fd];
      if (open == null) {
        throw const MiniAppFileSystemFailure(
          'API_INVALID_ARGUMENT',
          'the file descriptor is not open.',
        );
      }
      await open.handle.truncate(length);
    } else {
      await _file(_path(params['filePath'])).open(mode: FileMode.append).then(
        (handle) async {
          await handle.truncate(length);
          await handle.close();
        },
      );
    }
    return const <String, Object?>{};
  }

  Future<Map<String, Object?>> _fileInfo(Map<String, Object?> params) async {
    final file = _file(_path(params['filePath']));
    if (!await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the file does not exist.',
      );
    }
    final bytes = await file.readAsBytes();
    final algorithm = (params['digestAlgorithm'] as String?)?.toLowerCase();
    String? digest;
    if (algorithm == null || algorithm == 'md5') {
      digest = md5.convert(bytes).toString();
    } else if (algorithm == 'sha1') {
      digest = sha1.convert(bytes).toString();
    } else if (algorithm == 'sha256') {
      digest = sha256.convert(bytes).toString();
    } else {
      throw MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        'Unsupported digest algorithm: $algorithm.',
      );
    }
    return <String, Object?>{'size': bytes.length, 'digest': digest};
  }

  // -------------------------------------------------------------- saved ----

  String get _savedDirectory => p.join(root, 'usr');

  Future<Map<String, Object?>> _savedFileList() async {
    final directory = Directory(_savedDirectory);
    if (!await directory.exists()) {
      return <String, Object?>{'fileList': <Object?>[]};
    }
    final list = <Object?>[];
    await for (final entity in directory.list(followLinks: false)) {
      if (entity is! File) continue;
      final name = p.basename(entity.path);
      if (!name.startsWith('store_')) continue;
      final stat = await entity.stat();
      list.add(<String, Object?>{
        'filePath': 'wxfile://usr/$name',
        'size': stat.size,
        'createTime': stat.changed.millisecondsSinceEpoch ~/ 1000,
      });
    }
    return <String, Object?>{'fileList': list};
  }

  Future<Map<String, Object?>> _savedFileInfo(Map<String, Object?> params) async {
    final file = _file(_path(params['filePath']));
    if (!await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the saved file does not exist.',
      );
    }
    final stat = await file.stat();
    return <String, Object?>{
      'size': stat.size,
      'createTime': stat.changed.millisecondsSinceEpoch ~/ 1000,
    };
  }

  Future<Map<String, Object?>> _removeSavedFile(
    Map<String, Object?> params,
  ) async {
    final file = _file(_path(params['filePath']));
    if (!await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the saved file does not exist.',
      );
    }
    await file.delete();
    return const <String, Object?>{};
  }

  Future<Map<String, Object?>> _saveFile(Map<String, Object?> params) async {
    final source = _file(_path(params['tempFilePath'], 'tempFilePath'));
    if (!await source.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the temporary file does not exist.',
      );
    }
    final directory = Directory(_savedDirectory);
    if (!await directory.exists()) await directory.create(recursive: true);
    _savedSeq += 1;
    final name =
        'store_${DateTime.now().microsecondsSinceEpoch}_$_savedSeq${p.extension(source.path)}';
    await source.copy(p.join(directory.path, name));
    return <String, Object?>{'savedFilePath': 'wxfile://usr/$name'};
  }

  // ---------------------------------------------------------- directories ----

  Future<void> _mkdir(String path, bool recursive) async {
    await Directory(path).create(recursive: recursive);
  }

  Future<void> _rmdir(String path, bool recursive) async {
    final directory = Directory(path);
    if (!await directory.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the directory does not exist.',
      );
    }
    if (recursive) {
      await directory.delete(recursive: true);
      return;
    }
    await directory.delete(recursive: false);
  }

  Future<Map<String, Object?>> _readdir(Map<String, Object?> params) async {
    final directory = Directory(_path(params['dirPath'], 'dirPath'));
    if (!await directory.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the directory does not exist.',
      );
    }
    final names = <String>[];
    await for (final entity in directory.list(followLinks: false)) {
      names.add(p.basename(entity.path));
    }
    return <String, Object?>{'files': names};
  }

  Future<void> _copyDirectory(Directory source, Directory target) async {
    if (!await target.exists()) await target.create(recursive: true);
    await for (final entity in source.list(followLinks: false)) {
      final name = p.basename(entity.path);
      final destination = p.join(target.path, name);
      if (entity is Directory) {
        await _copyDirectory(entity, Directory(destination));
      } else if (entity is File) {
        await entity.copy(destination);
      }
    }
  }

  Future<void> _unlink(String path) async {
    final file = File(path);
    if (!await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the file does not exist.',
      );
    }
    await file.delete();
  }

  // --------------------------------------------------------------- file ----

  Future<Map<String, Object?>> _readFile(Map<String, Object?> params) async {
    final file = _file(_path(params['filePath']));
    if (!await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the file does not exist.',
      );
    }
    final Uint8List bytes;
    final position = params['position'];
    final length = params['length'];
    if (position is int || length is int) {
      final start = position is int ? position : 0;
      final handle = await file.open(mode: FileMode.read);
      try {
        if (start > 0) await handle.setPosition(start);
        final count = length is int ? length : await handle.length() - start;
        bytes = await handle.read(count < 0 ? 0 : count);
      } finally {
        await handle.close();
      }
    } else {
      bytes = await file.readAsBytes();
    }
    return <String, Object?>{'dataBase64': base64Encode(bytes)};
  }

  Future<Map<String, Object?>> _readCompressed(
    Map<String, Object?> params,
  ) async {
    final file = _file(_path(params['filePath']));
    if (!await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the file does not exist.',
      );
    }
    final algorithm = params['compressionAlgorithm'];
    final bytes = await file.readAsBytes();
    final List<int> decoded;
    switch (algorithm) {
      case 'gzip':
        decoded = gzip.decode(bytes);
      case 'deflate':
      case 'zlib':
        decoded = ZLibCodec().decode(bytes);
      case 'br':
      case 'brotli':
        throw const MiniAppFileSystemFailure(
          'API_UNSUPPORTED',
          'The brotli decompressor is not available in this build.',
        );
      default:
        throw MiniAppFileSystemFailure(
          'API_INVALID_ARGUMENT',
          'Unsupported compression algorithm: $algorithm.',
        );
    }
    return <String, Object?>{'dataBase64': base64Encode(decoded)};
  }

  Future<Map<String, Object?>> _readZipEntry(
    Map<String, Object?> params,
  ) async {
    final file = _file(_path(params['filePath']));
    if (!await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the file does not exist.',
      );
    }
    final Archive archive;
    try {
      archive = ZipDecoder().decodeBytes(await file.readAsBytes());
    } on Object catch (error) {
      throw MiniAppFileSystemFailure(
        'API_FAILED',
        'The zip archive cannot be decoded: $error',
      );
    }
    final entries = <String, Object?>{};
    final requested = params['entries'];
    if (requested == 'all') {
      for (final entry in archive.files) {
        if (!entry.isFile) continue;
        entries[entry.name] = <String, Object?>{
          'dataBase64': base64Encode(entry.content),
        };
      }
      return <String, Object?>{'entries': entries};
    }
    if (requested is! List) {
      throw const MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        'entries must be "all" or an array.',
      );
    }
    for (final item in requested) {
      if (item is! Map) {
        throw const MiniAppFileSystemFailure(
          'API_INVALID_ARGUMENT',
          'an entry must be an object.',
        );
      }
      final name = item['path'];
      if (name is! String || name.isEmpty) {
        throw const MiniAppFileSystemFailure(
          'API_INVALID_ARGUMENT',
          'an entry has no path.',
        );
      }
      final entry = archive.files
          .where((candidate) => candidate.name == name)
          .cast<ArchiveFile?>()
          .firstWhere((candidate) => true, orElse: () => null);
      if (entry == null || !entry.isFile) {
        entries[name] = <String, Object?>{
          'dataBase64': '',
          'errMsg': 'the entry does not exist.',
        };
        continue;
      }
      final position = item['position'];
      final length = item['length'];
      final content = entry.content;
      final start = position is int && position >= 0 ? position : 0;
      final end = length is int && length >= 0
          ? start + length
          : content.length;
      final slice = start >= content.length
          ? Uint8List(0)
          : content.sublist(start, end > content.length ? content.length : end);
      entries[name] = <String, Object?>{'dataBase64': base64Encode(slice)};
    }
    return <String, Object?>{'entries': entries};
  }

  Future<void> _unzip(String zipPath, String targetPath) async {
    final file = File(zipPath);
    if (!await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the zip file does not exist.',
      );
    }
    final Archive archive;
    try {
      archive = ZipDecoder().decodeBytes(await file.readAsBytes());
    } on Object catch (error) {
      throw MiniAppFileSystemFailure(
        'API_FAILED',
        'The zip archive cannot be decoded: $error',
      );
    }
    final targetRoot = Directory(targetPath);
    if (!await targetRoot.exists()) {
      await targetRoot.create(recursive: true);
    }
    for (final entry in archive.files) {
      final name = p.posix.normalize(entry.name.replaceAll('\\', '/'));
      if (name == '.' || name == '..' || name.startsWith('../')) continue;
      final destination = p.normalize(
        p.joinAll(<String>[targetRoot.path, ...name.split('/')]),
      );
      if (!p.isWithin(p.normalize(targetRoot.path), destination)) continue;
      if (entry.isFile) {
        await Directory(p.dirname(destination)).create(recursive: true);
        await File(destination).writeAsBytes(entry.content, flush: false);
      } else {
        await Directory(destination).create(recursive: true);
      }
    }
  }

  // --------------------------------------------------------- descriptors ----

  Future<Map<String, Object?>> _openHandle(Map<String, Object?> params) async {
    final file = _file(_path(params['filePath']));
    final flag = params['flag'];
    if (flag is! String) {
      throw const MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        'flag must be a string.',
      );
    }
    FileMode mode;
    var exclusive = false;
    var rewind = false;
    switch (flag) {
      case 'r':
      case 'rs':
        mode = FileMode.read;
      case 'r+':
      case 'rs+':
        // Dart has no read/write-without-truncate mode. Append opens for
        // reading and writing; rewinding puts the pointer back at the start.
        mode = FileMode.append;
        rewind = true;
      case 'w':
      case 'w+':
        mode = FileMode.write;
      case 'wx':
      case 'wx+':
        mode = FileMode.write;
        exclusive = true;
      case 'a':
      case 'a+':
        mode = FileMode.append;
      case 'ax':
      case 'ax+':
        mode = FileMode.append;
        exclusive = true;
      default:
        throw MiniAppFileSystemFailure(
          'API_INVALID_ARGUMENT',
          'Unsupported open flag: $flag.',
        );
    }
    if (exclusive && await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the file already exists.',
      );
    }
    final handle = await file.open(mode: mode);
    if (rewind) {
      try {
        await handle.setPosition(0);
      } on Object {
        // A read-only handle on some platforms ignores the seek; reads still
        // start at the beginning.
      }
    }
    final fd = _nextFd++;
    _handles[fd] = _OpenFile(handle, file.path);
    return <String, Object?>{'fd': fd};
  }

  Future<Map<String, Object?>> _close(Map<String, Object?> params) async {
    final fd = _int(params['fd'], 'fd');
    final open = _handles.remove(fd);
    if (open == null) {
      throw const MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        'the file descriptor is not open.',
      );
    }
    await open.handle.close();
    return const <String, Object?>{};
  }

  Future<Map<String, Object?>> _readHandle(Map<String, Object?> params) async {
    final fd = _int(params['fd'], 'fd');
    final open = _handles[fd];
    if (open == null) {
      throw const MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        'the file descriptor is not open.',
      );
    }
    final position = params['position'];
    if (position is int) await open.handle.setPosition(position);
    final length = _int(params['length'], 'length');
    final bytes = await open.handle.read(length);
    return <String, Object?>{
      'bytesRead': bytes.length,
      'dataBase64': base64Encode(bytes),
    };
  }

  Future<Map<String, Object?>> _writeHandle(Map<String, Object?> params) async {
    final fd = _int(params['fd'], 'fd');
    final open = _handles[fd];
    if (open == null) {
      throw const MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        'the file descriptor is not open.',
      );
    }
    final data = _bytes(params['dataBase64']);
    final offset = _int(params['offset'], 'offset');
    final length = _int(params['length'], 'length', fallback: data.length - offset);
    if (offset + length > data.length) {
      throw const MiniAppFileSystemFailure(
        'API_INVALID_ARGUMENT',
        'offset and length exceed the data.',
      );
    }
    final position = params['position'];
    if (position is int) await open.handle.setPosition(position);
    final slice = data.sublist(offset, offset + length);
    await open.handle.writeFrom(slice);
    return <String, Object?>{'bytesWritten': length};
  }

  // -------------------------------------------------------- host viewer ----

  Future<Map<String, Object?>> _openDocumentFile(
    Map<String, Object?> params,
  ) async {
    final file = _file(_path(params['filePath']));
    if (!await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the file does not exist.',
      );
    }
    final opener = _openDocument;
    if (opener == null) {
      throw const MiniAppFileSystemFailure(
        'API_UNSUPPORTED',
        'The host has no document viewer.',
      );
    }
    final type = params['fileType'];
    await opener(
      file.path,
      type is String ? type : null,
      params['showMenu'] == true,
    );
    return const <String, Object?>{};
  }

  Future<Map<String, Object?>> _saveToDisk(Map<String, Object?> params) async {
    final file = _file(_path(params['filePath']));
    if (!await file.exists()) {
      throw const MiniAppFileSystemFailure(
        'API_FAILED',
        'the file does not exist.',
      );
    }
    final saver = _saveFileToDisk;
    if (saver == null) {
      throw const MiniAppFileSystemFailure(
        'API_UNSUPPORTED',
        'saveFileToDisk is only available on desktop.',
      );
    }
    await saver(file.path);
    return const <String, Object?>{};
  }
}

class _OpenFile {
  const _OpenFile(this.handle, this.path);

  final RandomAccessFile handle;
  final String path;
}
