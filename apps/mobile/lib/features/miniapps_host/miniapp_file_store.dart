/// Per-app private file tree for the device service host (ADR 039).
///
/// The engine's `FileSystemManager` keeps the live tree in its own memory and
/// reports each mutation here, one `fs.write` message at a time. This class
/// rewrites `<app>/files.json` behind the page, so a relaunch seeds
/// `qchat.fs.load` with exactly what the page last wrote.
///
/// The JSON file holds normalized absolute paths mapped to either a directory
/// (`type: dir`) or a file (`type: file`, base64 `data`, byte `size`). A corrupt
/// file is never deleted: it is moved aside as `files.json.corrupt-<millis>` and
/// the app starts with an empty tree, so a support case can still inspect it.
library;

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:path/path.dart' as p;

import 'miniapp_service_host.dart';

/// A file-store failure the page cannot fix; the host surfaces the code.
class MiniAppFileStoreError implements Exception {
  const MiniAppFileStoreError(this.code, this.message);

  final String code;
  final String message;

  @override
  String toString() => '$code: $message';
}

/// The loaded tree plus whether a corrupt store had to be quarantined.
class MiniAppFileLoad {
  const MiniAppFileLoad(this.entries, {this.recovered = false});

  final Map<String, Object?> entries;
  final bool recovered;
}

/// The JSON-file tree one installed app owns.
class MiniAppFileStore implements MiniAppFileSink {
  MiniAppFileStore({
    required this.directory,
    this.quotaBytes = defaultQuotaBytes,
  });

  /// The store is one JSON file read into memory; WeChat allows a larger user
  /// data directory, so this is a deliberate ceiling rather than its limit.
  static const int defaultQuotaBytes = 64 * 1024 * 1024;

  /// Deepest path the engine may report. Matches `qchat.fs.save` validation.
  static const int maxPathLength = 1024;

  /// The app directory (`<filesDir>/miniapps/apps/<appId>`).
  final String directory;
  final int quotaBytes;

  Map<String, Object?>? _entries;
  Future<void> _tail = Future<void>.value();

  String get _path => p.join(directory, 'files.json');

  /// Read the tree, quarantining a corrupt file instead of truncating it.
  Future<MiniAppFileLoad> load() async {
    final file = File(_path);
    if (!await file.exists()) {
      _entries = <String, Object?>{};
      return MiniAppFileLoad(Map<String, Object?>.of(_entries!));
    }
    try {
      final decoded = jsonDecode(await file.readAsString());
      if (decoded is Map<String, Object?>) {
        _entries = _cleanTree(decoded);
        return MiniAppFileLoad(Map<String, Object?>.of(_entries!));
      }
      throw const FormatException('The file root is not an object.');
    } on Object {
      final stamp = DateTime.now().millisecondsSinceEpoch;
      try {
        await file.rename('$_path.corrupt-$stamp');
      } on Object {
        // If the rename fails, the original stays; the app still starts empty.
      }
      _entries = <String, Object?>{};
      return MiniAppFileLoad(
        Map<String, Object?>.of(_entries!),
        recovered: true,
      );
    }
  }

  @override
  Future<void> apply(List<MiniAppFileOp> ops) {
    final next = _tail.then((_) async {
      final current = _entries ??= <String, Object?>{};
      final draft = Map<String, Object?>.of(current);
      var changed = false;
      for (final op in ops) {
        final path = _normalize(op.path);
        if (path == null) continue;
        if (op.removed) {
          if (path == '/') continue;
          if (_removeTree(draft, path)) changed = true;
        } else {
          final entry = _cleanEntry(op.entry);
          if (entry == null) continue;
          draft[path] = entry;
          changed = true;
        }
      }
      if (!changed) return;
      final encoded = jsonEncode(draft);
      final bytes = Uint8List.fromList(utf8.encode(encoded));
      if (bytes.length > quotaBytes) {
        throw const MiniAppFileStoreError(
          'FS_QUOTA_EXCEEDED',
          'The Mini App file store quota is exhausted.',
        );
      }
      await _write(bytes);
      _entries = draft;
    });
    _tail = next.catchError((Object _) {});
    return next;
  }

  Future<void> _write(Uint8List bytes) async {
    final target = File(_path);
    await Directory(p.dirname(_path)).create(recursive: true);
    final temporary = File('$_path.tmp');
    await temporary.writeAsBytes(bytes, flush: true);
    if (await target.exists()) await target.delete();
    await temporary.rename(_path);
  }

  /// Accept only the sandbox shape: an absolute path with no empty or `..`
  /// segment. The engine already normalizes; this is the second line of defence.
  String? _normalize(String raw) {
    if (raw.isEmpty || raw.length > maxPathLength || !raw.startsWith('/')) {
      return null;
    }
    final parts = raw.split('/');
    for (final part in parts) {
      if (part == '..') return null;
    }
    final out = <String>[];
    for (final part in parts) {
      if (part.isEmpty || part == '.') continue;
      out.add(part);
    }
    return '/${out.join('/')}';
  }

  Map<String, Object?> _cleanTree(Map<String, Object?> source) {
    final tree = <String, Object?>{};
    for (final entry in source.entries) {
      final path = _normalize(entry.key);
      if (path == null) continue;
      final value = _cleanEntry(entry.value);
      if (value == null) continue;
      tree[path] = value;
    }
    if (!tree.containsKey('/')) {
      final now = DateTime.now().millisecondsSinceEpoch;
      tree['/'] = <String, Object?>{'type': 'dir', 'mtime': now, 'atime': now};
    }
    return tree;
  }

  Map<String, Object?>? _cleanEntry(Object? value) {
    if (value is! Map) return null;
    final type = value['type'];
    final mtime = value['mtime'];
    final atime = value['atime'];
    final stamp = DateTime.now().millisecondsSinceEpoch;
    if (type == 'dir') {
      return <String, Object?>{
        'type': 'dir',
        'mtime': mtime is num ? mtime : stamp,
        'atime': atime is num ? atime : stamp,
      };
    }
    if (type == 'file') {
      final data = value['data'];
      if (data is! String) return null;
      final size = value['size'];
      return <String, Object?>{
        'type': 'file',
        'data': data,
        'size': size is num ? size : base64Decode(data).length,
        'mtime': mtime is num ? mtime : stamp,
        'atime': atime is num ? atime : stamp,
      };
    }
    return null;
  }

  bool _removeTree(Map<String, Object?> tree, String path) {
    final prefix = '$path/';
    var removed = false;
    for (final key in tree.keys.toList()) {
      if (key == path || key.startsWith(prefix)) {
        tree.remove(key);
        removed = true;
      }
    }
    return removed;
  }
}
