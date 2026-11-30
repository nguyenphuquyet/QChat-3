/// Process-wide crash hooks for the active Mini App (ADR 033, ADR 038 §5).
///
/// A crash report is only useful when it names the exact package the server
/// built, so a hook is ignored unless a session called [setActive]. The body
/// carries a fixed code as `message`, an empty `stack` and no exception text,
/// user id or page content: the dashboard groups by a stable code instead of
/// ingesting whatever a user was doing. `FlutterError.onError` is chained, not
/// replaced, so the framework still prints in debug and the app keeps its
/// existing behaviour.
library;

import 'dart:async';

import 'package:flutter/foundation.dart';

import 'miniapp_telemetry.dart';

/// The fixed codes a crash hook reports. They are not user data.
const String miniAppFlutterErrorCode = 'FLUTTER_ERROR';
const String miniAppZoneErrorCode = 'ZONE_ERROR';

const int _crashPlatformMax = 32;
const int _crashMessageMax = 500;

/// Sends one validated crash body to `POST /api/v1/crashes`.
typedef MiniAppCrashSender =
    Future<void> Function(Map<String, Object?> crash);

/// Hooks `FlutterError.onError` and reports zone errors while a Mini App is in
/// front.
class MiniAppCrashReporter {
  MiniAppCrashReporter({
    required MiniAppCrashSender send,
    String platform = 'android',
  }) : _send = send,
       _platform = platform.length <= _crashPlatformMax
           ? platform
           : platform.substring(0, _crashPlatformMax);

  final MiniAppCrashSender _send;
  final String _platform;

  late final FlutterExceptionHandler _handler = _onFlutterError;

  FlutterExceptionHandler? _previous;
  MiniAppPackageIdentity? _active;
  bool _installed = false;

  /// The package a crash would be attributed to, or null outside a session.
  MiniAppPackageIdentity? get active => _active;

  bool get isInstalled => _installed;

  /// Attribute crashes to [identity], or clear it with null. An incomplete
  /// identity is treated as no active session.
  void setActive(MiniAppPackageIdentity? identity) {
    _active = identity != null && identity.isComplete ? identity : null;
  }

  /// Replace `FlutterError.onError`, remembering the previous handler.
  void install() {
    if (_installed) return;
    _previous = FlutterError.onError;
    FlutterError.onError = _handler;
    _installed = true;
  }

  /// Restore the handler this reporter replaced. A later handler is left alone.
  void uninstall() {
    if (!_installed) return;
    if (FlutterError.onError == _handler) {
      FlutterError.onError = _previous;
    }
    _installed = false;
  }

  /// Report one framework error. Returns after the best-effort send.
  Future<void> reportFlutterError(FlutterErrorDetails details) =>
      _report(miniAppFlutterErrorCode);

  /// Report one error that escaped an async zone. Returns after the send.
  Future<void> reportZoneError(Object error, StackTrace stack) =>
      _report(miniAppZoneErrorCode);

  void _onFlutterError(FlutterErrorDetails details) {
    unawaited(reportFlutterError(details));
    _previous?.call(details);
  }

  Future<void> _report(String code) async {
    final identity = _active;
    if (identity == null) return;
    try {
      await _send(<String, Object?>{
        'appId': identity.appId,
        'version': identity.version,
        'sha256': identity.sha256,
        'platform': _platform,
        'message': code.length <= _crashMessageMax
            ? code
            : code.substring(0, _crashMessageMax),
        // Deliberately empty: no stack, no exception text, no user content.
        'stack': '',
      });
    } on Object {
      // Crash ingest is best effort; it must never mask the crash itself.
    }
  }
}
