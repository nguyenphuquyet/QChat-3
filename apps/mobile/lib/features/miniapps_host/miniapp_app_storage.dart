/// Per-app key/value storage for the device service host (ADR 039).
///
/// The installed layout keeps versions under `<app>/versions/<version>`, so the
/// store lives at `<app>/storage.json` and survives an upgrade. The page writes
/// synchronously inside the engine; the engine reports each mutation here and
/// this class rewrites the file behind the page, one write at a time.
///
/// A corrupt file is never deleted: it is moved aside as
/// `storage.json.corrupt-<millis>` and the app starts empty, so a support case
/// can still inspect the bytes.
library;

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:path/path.dart' as p;

/// The write surface one installed app's storage exposes.
abstract class MiniAppStorageSink {
  Future<void> set(String key, Object? value);
  Future<void> remove(String key);
  Future<void> clear();
}

/// A storage failure the page cannot fix; the host surfaces the code.
class MiniAppStorageError implements Exception {
  const MiniAppStorageError(this.code, this.message);

  final String code;
  final String message;

  @override
  String toString() => '$code: $message';
}

/// The loaded values plus whether a corrupt store had to be quarantined.
class MiniAppStorageLoad {
  const MiniAppStorageLoad(this.values, {this.recovered = false});

  final Map<String, Object?> values;
  final bool recovered;
}

/// The JSON-file store one installed app owns.
class MiniAppAppStorage implements MiniAppStorageSink {
  MiniAppAppStorage({
    required this.directory,
    this.quotaBytes = defaultQuotaBytes,
  });

  /// WeChat's per-app storage ceiling; the SDK contract documents the same
  /// order of magnitude.
  static const int defaultQuotaBytes = 10 * 1024 * 1024;

  static const int maxKeyLength = 128;

  /// The app directory (`<filesDir>/miniapps/apps/<appId>`).
  final String directory;
  final int quotaBytes;

  Map<String, Object?>? _values;
  Future<void> _tail = Future<void>.value();

  String get _path => p.join(directory, 'storage.json');

  /// Read the store, quarantining a corrupt file instead of truncating it.
  Future<MiniAppStorageLoad> load() async {
    final file = File(_path);
    if (!await file.exists()) {
      _values = <String, Object?>{};
      return MiniAppStorageLoad(Map<String, Object?>.of(_values!));
    }
    try {
      final decoded = jsonDecode(await file.readAsString());
      if (decoded is Map<String, Object?>) {
        _values = Map<String, Object?>.of(decoded);
        return MiniAppStorageLoad(Map<String, Object?>.of(_values!));
      }
      throw const FormatException('The storage root is not an object.');
    } on Object {
      final stamp = DateTime.now().millisecondsSinceEpoch;
      try {
        await file.rename('$_path.corrupt-$stamp');
      } on Object {
        // If the rename fails, the original stays; the app still starts empty.
      }
      _values = <String, Object?>{};
      return MiniAppStorageLoad(Map<String, Object?>.of(_values!), recovered: true);
    }
  }

  @override
  Future<void> set(String key, Object? value) {
    return _mutate((values) {
      _checkKey(key);
      values[key] = _jsonCopy(value);
    });
  }

  @override
  Future<void> remove(String key) {
    return _mutate((values) {
      _checkKey(key);
      values.remove(key);
    });
  }

  @override
  Future<void> clear() {
    return _mutate((values) => values.clear());
  }

  Future<void> _mutate(void Function(Map<String, Object?> values) change) {
    final next = _tail.then((_) async {
      final values = _values ??= <String, Object?>{};
      final draft = Map<String, Object?>.of(values);
      change(draft);
      final encoded = jsonEncode(draft);
      final bytes = Uint8List.fromList(utf8.encode(encoded));
      if (bytes.length > quotaBytes) {
        throw const MiniAppStorageError(
          'STORAGE_QUOTA_EXCEEDED',
          'The Mini App storage quota is exhausted.',
        );
      }
      await _write(bytes);
      _values = draft;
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

  void _checkKey(String key) {
    if (key.isEmpty || key.length > maxKeyLength) {
      throw const MiniAppStorageError(
        'STORAGE_KEY_INVALID',
        'The storage key must be 1 to 128 characters.',
      );
    }
  }

  /// Store a JSON copy, so a later mutation of the caller's object cannot
  /// silently change what the file holds.
  Object? _jsonCopy(Object? value) => jsonDecode(jsonEncode(value));
}
