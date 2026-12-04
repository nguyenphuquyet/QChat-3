part of 'miniapp_webview.dart';

/// The host-issued identity of one Mini App page.
///
/// [pageId] is the host allocation (`p<n>`) used by the bridge contract, not the
/// route. [route] names the compiled page in `build/view.json`; the Android host
/// reads that page's CSS and serves it with the installed version.
@immutable
class MiniAppWebViewRequest {
  const MiniAppWebViewRequest({
    required this.appId,
    required this.version,
    required this.route,
    required this.sessionId,
    required this.pageId,
  });

  /// Manifest app id, e.g. `com.example.hello`.
  final String appId;

  /// Installed semantic version, e.g. `1.0.0`.
  final String version;

  /// Page route, e.g. `pages/index/index`.
  final String route;

  /// Host session id.
  final String sessionId;

  /// Host page id (`p1`, `p2`, ...).
  final String pageId;

  Map<String, Object?> toMap() => <String, Object?>{
        'appId': appId,
        'version': version,
        'route': route,
        'sessionId': sessionId,
        'pageId': pageId,
      };

  @override
  bool operator ==(Object other) =>
      other is MiniAppWebViewRequest &&
      other.appId == appId &&
      other.version == version &&
      other.route == route &&
      other.sessionId == sessionId &&
      other.pageId == pageId;

  @override
  int get hashCode => Object.hash(appId, version, route, sessionId, pageId);

  @override
  String toString() =>
      'MiniAppWebViewRequest($appId@$version $route session=$sessionId page=$pageId)';
}

/// Sends host messages to the page and tears it down.
///
/// One controller belongs to one [MiniAppWebView]. It is attached when the
/// platform view is created; a call before that is a programming error.
class MiniAppWebViewController {
  MethodChannel? _channel;
  bool _disposed = false;

  /// True once the platform view exists and the channel is open.
  bool get isAttached => _channel != null;

  /// Send one `view.render` / `view.theme` / `view.destroy` bridge event.
  ///
  /// [messageJson] is the JSON of a `BridgeEvent` from the shared contract. The
  /// host checks the size and binding before it reaches the page.
  Future<void> send(String messageJson) async {
    final channel = _channel;
    if (_disposed) throw StateError('The Mini App WebView controller is disposed.');
    if (channel == null) {
      throw StateError('The Mini App WebView is not attached yet.');
    }
    await channel.invokeMethod<void>('send', <String, Object?>{
      'message': messageJson,
    });
  }

  /// Ask the page to remove its tree and close.
  Future<void> destroy() async {
    final channel = _channel;
    if (channel == null) return;
    await channel.invokeMethod<void>('destroy');
  }

  /// The System WebView user agent that renders this page.
  ///
  /// Returns null before the platform view is attached, or when the platform
  /// cannot read its own user agent. The caller answers `API_UNSUPPORTED`
  /// instead of inventing a value.
  Future<String?> userAgent() async {
    final channel = _channel;
    if (_disposed || channel == null) return null;
    final value = await channel.invokeMethod<String>('userAgent');
    final agent = value?.trim();
    return agent == null || agent.isEmpty ? null : agent;
  }

  /// Open the host app's system authorization settings page.
  ///
  /// Returns false when the platform cannot open it (a torn-down view or a
  /// platform without the surface), so the caller answers `API_UNSUPPORTED`
  /// instead of reporting a page it never showed.
  Future<bool> openAppAuthorizeSetting() async {
    final channel = _channel;
    if (_disposed || channel == null) return false;
    final opened = await channel.invokeMethod<bool>('openAppAuthorizeSetting');
    return opened ?? false;
  }

  /// Open the system Bluetooth settings page. Android only.
  Future<bool> openSystemBluetoothSetting() async {
    final channel = _channel;
    if (_disposed || channel == null) return false;
    final opened = await channel.invokeMethod<bool>('openSystemBluetoothSetting');
    return opened ?? false;
  }

  /// Open the system dialer prefilled with [phoneNumber].
  ///
  /// Returns false when the platform cannot dial, so the caller answers
  /// `API_UNSUPPORTED` instead of reporting a dialer it never showed.
  Future<bool> makePhoneCall(String phoneNumber) async {
    final channel = _channel;
    if (_disposed || channel == null) return false;
    final opened = await channel.invokeMethod<bool>('makePhoneCall', <String, Object?>{
      'phoneNumber': phoneNumber,
    });
    return opened ?? false;
  }

  /// Open the system SMS composer with [phoneNumber] and an optional [content].
  Future<bool> sendSms(String phoneNumber, String? content) async {
    final channel = _channel;
    if (_disposed || channel == null) return false;
    final opened = await channel.invokeMethod<bool>('sendSms', <String, Object?>{
      'phoneNumber': phoneNumber,
      if (content != null) 'content': content,
    });
    return opened ?? false;
  }

  /// Read the platform battery level (0-100) and charging state.
  ///
  /// Returns null when the platform cannot read it, so the caller fails
  /// `wx.getBatteryInfo(Sync)` instead of returning a made-up number.
  Future<Map<String, Object?>?> batteryInfo() async {
    final channel = _channel;
    if (_disposed || channel == null) return null;
    final value = await channel.invokeMethod<Object?>('batteryInfo');
    if (value is! Map) return null;
    final level = value['level'];
    final isCharging = value['isCharging'];
    if (level is! int || isCharging is! bool) return null;
    return <String, Object?>{'level': level, 'isCharging': isCharging};
  }

  /// Read the app's privacy state for `wx.getAppAuthorizeSetting`.
  ///
  /// Returns null when the platform cannot read it, so the caller fails the
  /// call instead of reporting a state the user never chose.
  Future<Map<String, Object?>?> appAuthorizeSetting() async {
    final channel = _channel;
    if (_disposed || channel == null) return null;
    final value = await channel.invokeMethod<Object?>('appAuthorizeSetting');
    if (value is! Map) return null;
    const required = <String>[
      'albumAuthorized',
      'cameraAuthorized',
      'locationAuthorized',
      'microphoneAuthorized',
      'notificationAuthorized',
    ];
    final setting = <String, Object?>{};
    for (final key in required) {
      final entry = value[key];
      if (entry is! String) return null;
      setting[key] = entry;
    }
    final bluetooth = value['bluetoothAuthorized'];
    if (bluetooth is String) setting['bluetoothAuthorized'] = bluetooth;
    final reduced = value['locationReducedAccuracy'];
    final accuracy = value['locationAccuracy'];
    if (reduced is! bool || accuracy is! String) return null;
    setting['locationReducedAccuracy'] = reduced;
    setting['locationAccuracy'] = accuracy;
    return setting;
  }

  /// Read the platform's current connection type (`wifi`, `4g`, `none`, ...).
  ///
  /// Returns null when the platform cannot measure it, so the caller fails
  /// `wx.getNetworkType` instead of guessing a network.
  Future<String?> networkType() async {
    final channel = _channel;
    if (_disposed || channel == null) return null;
    final value = await channel.invokeMethod<String>('networkType');
    final type = value?.trim();
    return type == null || type.isEmpty ? null : type;
  }

  /// Read the device switches for `wx.getSystemSetting`.
  ///
  /// Only fields the platform actually measures are present: a field it cannot
  /// read is left out, so the runtime reports less instead of inventing a
  /// switch position. Null when nothing could be read.
  Future<Map<String, Object?>?> systemSetting() async {
    final channel = _channel;
    if (_disposed || channel == null) return null;
    final value = await channel.invokeMethod<Object?>('systemSetting');
    if (value is! Map) return null;
    final setting = <String, Object?>{};
    for (final key in const <String>[
      'bluetoothEnabled',
      'locationEnabled',
      'wifiEnabled',
    ]) {
      final entry = value[key];
      if (entry is bool) setting[key] = entry;
    }
    final orientation = value['deviceOrientation'];
    if (orientation == 'portrait' || orientation == 'landscape') {
      setting['deviceOrientation'] = orientation;
    }
    return setting.isEmpty ? null : setting;
  }

  /// Keep the display awake. Returns false when the platform refuses, so the
  /// caller fails `wx.setKeepScreenOn` instead of claiming success.
  Future<bool> setKeepScreenOn(bool keepScreenOn) async {
    final channel = _channel;
    if (_disposed || channel == null) return false;
    final accepted = await channel.invokeMethod<bool>('setKeepScreenOn', <String, Object?>{
      'keepScreenOn': keepScreenOn,
    });
    return accepted ?? false;
  }

  /// Read the app window's brightness (0-1). Null when the platform cannot
  /// report it, so the caller fails instead of returning a made-up value.
  Future<double?> screenBrightness() async {
    final channel = _channel;
    if (_disposed || channel == null) return null;
    final value = await channel.invokeMethod<num>('getScreenBrightness');
    if (value == null) return null;
    final brightness = value.toDouble();
    return brightness < 0 || brightness > 1 ? null : brightness;
  }

  /// Set the app window's brightness (0-1). Returns false when the platform
  /// refuses, so the caller fails `wx.setScreenBrightness`.
  Future<bool> setScreenBrightness(double value) async {
    final channel = _channel;
    if (_disposed || channel == null) return false;
    final accepted = await channel.invokeMethod<bool>('setScreenBrightness', <String, Object?>{
      'value': value,
    });
    return accepted ?? false;
  }

  void _attach(MethodChannel channel) {
    if (_disposed) {
      throw StateError('The Mini App WebView controller is disposed.');
    }
    _channel = channel;
  }

  void _detach() {
    _channel = null;
  }

  /// Called by [MiniAppWebView] when the widget leaves the tree.
  void dispose() {
    _disposed = true;
    _channel = null;
  }
}
