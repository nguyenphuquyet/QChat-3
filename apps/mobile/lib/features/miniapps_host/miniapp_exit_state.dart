/// The state a page hands back from `onSaveExitState` (ADR 045, PHASE 1).
///
/// WeChat asks the page for `{ data, expireTimeStamp }` right before the Mini
/// Program may be destroyed and exposes the data as `this.exitState` on the
/// next cold start. QChat keeps the value in its own file, next to
/// `storage.json`, so `wx.setStorage` and the exit state can never overwrite
/// each other. The data is only restored when the saved route is the route the
/// next launch opens, because QChat does not implement `restartStrategy`.
///
/// A corrupt file is never deleted: it is moved aside as
/// `exit-state.json.corrupt-<millis>`, so a support case can inspect the bytes.
library;

import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

/// One saved exit state for one installed app.
class MiniAppExitState {
  const MiniAppExitState({
    required this.route,
    required this.data,
    required this.expireTimeStamp,
  });

  /// The page the state belongs to, e.g. `pages/index/index`.
  final String route;

  /// The JSON-compatible value the page returned in `data`.
  final Object? data;

  /// Epoch milliseconds after which WeChat guarantees the data is discarded.
  final int expireTimeStamp;

  /// True when [now] is at or past [expireTimeStamp].
  bool isExpired(DateTime now) =>
      now.millisecondsSinceEpoch >= expireTimeStamp;
}

/// The `exit-state.json` store one installed app owns.
class MiniAppExitStateStore {
  MiniAppExitStateStore({
    required this.directory,
    DateTime Function()? clock,
  }) : _clock = clock ?? DateTime.now;

  /// The file format marker, so a foreign JSON file is never read as state.
  static const String format = 'qchat-miniapp-exit-state';

  /// The largest file this store will read. The engine caps the serialized
  /// data at 1 MiB; the ceiling here also covers the format fields.
  static const int maxBytes = 2 * 1024 * 1024;

  /// The app directory (`<filesDir>/miniapps/apps/<appId>`).
  final String directory;
  final DateTime Function() _clock;

  String get path => p.join(directory, 'exit-state.json');

  /// Read the saved state, discarding an expired or corrupt file.
  ///
  /// Never throws: a missing, unreadable or foreign file simply means "no exit
  /// state", and the Mini App starts with `this.exitState === undefined`.
  Future<MiniAppExitState?> load() async {
    final file = File(path);
    if (!await file.exists()) return null;
    try {
      if (await file.length() > maxBytes) {
        await _quarantine();
        return null;
      }
      final decoded = jsonDecode(await file.readAsString());
      if (decoded is! Map<String, Object?>) {
        await _quarantine();
        return null;
      }
      final route = decoded['route'];
      final expire = decoded['expireTimeStamp'];
      if (decoded['format'] != format ||
          route is! String ||
          route.isEmpty ||
          route.length > 256 ||
          expire is! num) {
        await _quarantine();
        return null;
      }
      final state = MiniAppExitState(
        route: route,
        data: decoded['data'],
        expireTimeStamp: expire.toInt(),
      );
      if (state.isExpired(_clock())) {
        await clear();
        return null;
      }
      return state;
    } on Object {
      await _quarantine();
      return null;
    }
  }

  /// Write [state] atomically, so a crash during the write cannot leave a
  /// half-encoded file behind.
  Future<void> save(MiniAppExitState state) async {
    final encoded = jsonEncode(<String, Object?>{
      'format': format,
      'route': state.route,
      'expireTimeStamp': state.expireTimeStamp,
      'data': state.data,
    });
    final bytes = utf8.encode(encoded);
    final target = File(path);
    await Directory(directory).create(recursive: true);
    final temporary = File('$path.tmp');
    await temporary.writeAsBytes(bytes, flush: true);
    if (await target.exists()) await target.delete();
    await temporary.rename(path);
  }

  /// Forget the saved state. A missing file is not an error.
  Future<void> clear() async {
    try {
      final file = File(path);
      if (await file.exists()) await file.delete();
    } on Object {
      // The next launch treats an unreadable file as "no state".
    }
  }

  Future<void> _quarantine() async {
    final file = File(path);
    if (!await file.exists()) return;
    final stamp = _clock().millisecondsSinceEpoch;
    try {
      await file.rename('$path.corrupt-$stamp');
    } on Object {
      // If the rename fails, the original stays; the app still starts clean.
    }
  }
}
