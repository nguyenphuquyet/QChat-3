/// The JavaScript engine the on-device service host runs on (ADR 039).
///
/// The host ships one bundle and drives it with a JSON command surface, so the
/// Dart side only needs to evaluate source and read back JSON. [MiniAppJsEngine]
/// is that seam: [QjsMiniAppEngine] is the real QuickJS/JavaScriptCore runtime,
/// and tests inject a fake that answers commands without a platform channel.
library;

import 'package:qchat_miniapp_quickjs/qchat_miniapp_quickjs.dart';

/// A script that failed, with the same code vocabulary the host reports.
class MiniAppEngineFailure implements Exception {
  const MiniAppEngineFailure(this.code, this.message);

  /// `RUNTIME_TIMEOUT` for an interrupted script, otherwise
  /// `RUNTIME_SCRIPT_ERROR`.
  final String code;
  final String message;

  @override
  String toString() => '$code: $message';
}

/// One isolated engine. [evaluate] returns the JSON form of the last
/// expression, exactly as the platform channel does.
abstract class MiniAppJsEngine {
  Future<Object?> evaluate(
    String source, {
    String filename = '<eval>',
    Duration timeout = const Duration(milliseconds: 2000),
  });

  Future<void> close();
}

/// The real engine: QuickJS on Android, JavaScriptCore on iOS.
class QjsMiniAppEngine implements MiniAppJsEngine {
  QjsMiniAppEngine._(this._runtime);

  static Future<QjsMiniAppEngine> create() async =>
      QjsMiniAppEngine._(await QjsRuntime.create());

  final QjsRuntime _runtime;
  bool _closed = false;

  @override
  Future<Object?> evaluate(
    String source, {
    String filename = '<eval>',
    Duration timeout = const Duration(milliseconds: 2000),
  }) async {
    if (_closed) {
      throw const MiniAppEngineFailure('RUNTIME_CRASH', 'The engine is closed.');
    }
    final result = await _runtime.eval(source, filename: filename, timeout: timeout);
    if (!result.ok) {
      final error = result.error;
      throw MiniAppEngineFailure(
        error?.name == 'TimeoutError' ? 'RUNTIME_TIMEOUT' : 'RUNTIME_SCRIPT_ERROR',
        error?.message ?? 'The script threw an error.',
      );
    }
    return result.value;
  }

  @override
  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    await _runtime.close();
  }
}
