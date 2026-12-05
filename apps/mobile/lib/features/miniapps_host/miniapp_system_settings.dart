/// The two platform settings screens a Mini App may ask the host to open.
///
/// The page never sees a native handle: `MiniAppServiceHost` answers
/// `wx.openAppAuthorizeSetting` and `wx.openSystemBluetoothSetting` by calling
/// this bridge, and a missing screen is an `API_UNSUPPORTED` error rather than
/// a false success.
library;

import 'package:flutter/services.dart';

/// A settings-screen failure the page's `fail` callback can act on.
class MiniAppSystemSettingsFailure implements Exception {
  const MiniAppSystemSettingsFailure(this.code, this.message);

  /// An `API_*` error code, e.g. `API_UNSUPPORTED`.
  final String code;

  /// A short message safe to show in the page's error surface.
  final String message;

  @override
  String toString() => 'MiniAppSystemSettingsFailure($code): $message';
}

/// Opens the Android/iOS settings screens.
///
/// Android implements both targets in `MainActivity`; iOS implements the app
/// authorization page (`UIApplication.openSettingsURLString`) and reports the
/// Bluetooth screen as unsupported, because iOS exposes no public URL for it.
class MiniAppSystemSettings {
  const MiniAppSystemSettings();

  static const MethodChannel _channel = MethodChannel('qchat/miniapp/system');

  Future<void> openAppAuthorizeSetting() => _invoke('openAppAuthorizeSetting');

  Future<void> openSystemBluetoothSetting() =>
      _invoke('openSystemBluetoothSetting');

  Future<void> _invoke(String method) async {
    try {
      await _channel.invokeMethod<void>(method);
    } on MissingPluginException {
      throw const MiniAppSystemSettingsFailure(
        'API_UNSUPPORTED',
        'This host has no settings-screen bridge.',
      );
    } on PlatformException catch (error) {
      throw MiniAppSystemSettingsFailure(
        error.code.isEmpty ? 'API_FAILED' : error.code,
        error.message ?? 'The system settings screen could not be opened.',
      );
    }
  }
}
