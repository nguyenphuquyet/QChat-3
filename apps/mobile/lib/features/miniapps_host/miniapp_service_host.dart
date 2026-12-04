/// The Dart half of the on-device Service Runtime (ADR 039).
///
/// One [MiniAppServiceHost] drives one JavaScript engine that evaluated
/// `assets/miniapp/service-host.js`. Every interaction is a JSON command:
///
///   `{name, payload}` in, `{ok, messages, nextTimer, error?}` out.
///
/// The host renders nothing: `view.render` and friends are forwarded to the
/// WebView through [MiniAppHostBridge], storage writes go to the per-app store,
/// and anything the device cannot answer becomes `API_UNSUPPORTED` rather than a
/// silent success. Commands are serialized, because the engine is single
/// threaded and QuickJS is not re-entrant across an `await`.
library;

import 'dart:async';
import 'dart:convert';

import 'miniapp_js_engine.dart';

/// The bundle protocol this Dart host speaks. The JS side reports it on boot.
const int miniAppServiceHostProtocol = 1;

/// The host's side of the page bridge: send, report a failure, toast.
class MiniAppHostBridge {
  MiniAppHostBridge({
    required Future<void> Function(String messageJson) send,
    required void Function(String code, String message) reportError,
    required void Function(String message) toast,
    void Function(String title, bool mask)? showLoading,
    void Function()? hideLoading,
    Future<String?> Function()? readUserAgent,
    Future<bool> Function()? openAppAuthorizeSetting,
    Future<bool> Function()? openSystemBluetoothSetting,
    Future<bool> Function(String phoneNumber)? openDialer,
    Future<bool> Function(String phoneNumber, String? content)? openSmsComposer,
    Future<String?> Function()? readNetworkType,
    Future<bool> Function(bool keepScreenOn)? setKeepScreenOn,
    Future<double?> Function()? readScreenBrightness,
    Future<bool> Function(double value)? writeScreenBrightness,
    Future<Map<String, Object?>?> Function()? readBatteryInfo,
    Future<Map<String, Object?>?> Function()? readAppAuthorizeSetting,
    Future<Map<String, Object?>?> Function()? readSystemSetting,
  }) : _send = send,
       _reportError = reportError,
       _toast = toast,
       _showLoading = showLoading,
       _hideLoading = hideLoading,
       _readUserAgent = readUserAgent,
       _openAppAuthorizeSetting = openAppAuthorizeSetting,
       _openSystemBluetoothSetting = openSystemBluetoothSetting,
       _openDialer = openDialer,
       _openSmsComposer = openSmsComposer,
       _readNetworkType = readNetworkType,
       _setKeepScreenOn = setKeepScreenOn,
       _readScreenBrightness = readScreenBrightness,
       _writeScreenBrightness = writeScreenBrightness,
       _readBatteryInfo = readBatteryInfo,
       _readAppAuthorizeSetting = readAppAuthorizeSetting,
       _readSystemSetting = readSystemSetting;
  final Future<void> Function(String messageJson) _send;
  final void Function(String code, String message) _reportError;
  final void Function(String message) _toast;
  final void Function(String title, bool mask)? _showLoading;
  final void Function()? _hideLoading;
  final Future<String?> Function()? _readUserAgent;
  final Future<bool> Function()? _openAppAuthorizeSetting;
  final Future<bool> Function()? _openSystemBluetoothSetting;
  final Future<bool> Function(String phoneNumber)? _openDialer;
  final Future<bool> Function(String phoneNumber, String? content)? _openSmsComposer;
  final Future<String?> Function()? _readNetworkType;
  final Future<bool> Function(bool keepScreenOn)? _setKeepScreenOn;
  final Future<double?> Function()? _readScreenBrightness;
  final Future<bool> Function(double value)? _writeScreenBrightness;
  final Future<Map<String, Object?>?> Function()? _readBatteryInfo;
  final Future<Map<String, Object?>?> Function()? _readAppAuthorizeSetting;
  final Future<Map<String, Object?>?> Function()? _readSystemSetting;

  /// Send one full bridge event to the page.
  Future<void> send(String messageJson) => _send(messageJson);

  /// Show a host failure instead of leaving a blank page.
  void reportError(String code, String message) => _reportError(code, message);

  /// Show a short host toast (`wx.showToast`).
  void toast(String message) => _toast(message);

  /// `wx.showLoading`: draw the HUD; [mask] blocks touches behind it.
  bool get hasLoading => _showLoading != null;
  void showLoading(String title, bool mask) => _showLoading?.call(title, mask);

  /// `wx.hideLoading`: dismiss the HUD, if one is visible.
  void hideLoading() => _hideLoading?.call();

  /// The System WebView user agent, or null when the platform cannot read it.
  Future<String?> userAgent() async => _readUserAgent?.call();

  /// Whether the host opened the app's authorization settings page.
  Future<bool> openAppAuthorizeSetting() async =>
      (await _openAppAuthorizeSetting?.call()) ?? false;

  /// Whether the host opened the system Bluetooth settings page.
  Future<bool> openSystemBluetoothSetting() async =>
      (await _openSystemBluetoothSetting?.call()) ?? false;

  /// Whether the platform opened its dialer with [phoneNumber].
  Future<bool> openDialer(String phoneNumber) async =>
      (await _openDialer?.call(phoneNumber)) ?? false;

  /// Whether the platform opened its SMS composer. [content] is the optional
  /// prefilled body; null when the page supplied none.
  Future<bool> openSmsComposer(String phoneNumber, String? content) async =>
      (await _openSmsComposer?.call(phoneNumber, content)) ?? false;

  /// The platform battery level and charging state, or null when the device
  /// cannot read them.
  Future<Map<String, Object?>?> batteryInfo() async => _readBatteryInfo?.call();

  /// The app's privacy state for `wx.getAppAuthorizeSetting`, or null when the
  /// platform cannot read it.
  Future<Map<String, Object?>?> appAuthorizeSetting() async =>
      _readAppAuthorizeSetting?.call();

  /// The device switches for `wx.getSystemSetting`, or null when the platform
  /// cannot read any of them.
  Future<Map<String, Object?>?> systemSetting() async =>
      _readSystemSetting?.call();

  /// The platform's current connection type, or null when it cannot be read.
  Future<String?> networkType() async => _readNetworkType?.call();

  /// Whether the platform accepted the keep-awake request.
  Future<bool> keepScreenOn(bool keepScreenOn) async =>
      (await _setKeepScreenOn?.call(keepScreenOn)) ?? false;

  /// The app window's brightness (0-1), or null when it cannot be read.
  Future<double?> screenBrightness() async => _readScreenBrightness?.call();

  /// Whether the platform accepted the brightness change.
  Future<bool> setScreenBrightness(double value) async =>
      (await _writeScreenBrightness?.call(value)) ?? false;
}

/// A `wx.showModal` request, already validated by the runtime.
class MiniAppModalRequest {
  const MiniAppModalRequest({
    required this.title,
    required this.content,
    required this.showCancel,
    required this.confirmText,
    required this.cancelText,
    this.editable = false,
    this.placeholderText,
  });

  final String title;
  final String content;
  final bool showCancel;
  final String confirmText;
  final String cancelText;

  /// WeChat's editable modal: the confirm action returns the typed content.
  final bool editable;
  final String? placeholderText;
}

/// The user's answer to a [MiniAppModalRequest].
class MiniAppModalResult {
  const MiniAppModalResult({this.confirm = false, this.cancel = false, this.content});

  final bool confirm;
  final bool cancel;

  /// The typed value when the modal was editable.
  final String? content;
}

/// A `wx.showActionSheet` request, already validated by the runtime.
class MiniAppActionSheetRequest {
  const MiniAppActionSheetRequest({required this.itemList, this.alertText});

  /// One label per row, at most six, as WeChat allows.
  final List<String> itemList;
  final String? alertText;
}

/// The device surfaces a Mini App may request while its page is open.
///
/// Each member is optional on purpose: a host that cannot show a dialog leaves
/// it null, and [MiniAppServiceHost] answers `API_UNSUPPORTED` for that call
/// instead of pretending it happened.
class MiniAppHostActions {
  const MiniAppHostActions({
    this.showModal,
    this.showActionSheet,
    this.setClipboard,
    this.getClipboard,
    this.vibrate,
    this.reportPerformance,
    this.rendererUserAgent,
    this.openAppAuthorizeSetting,
    this.openSystemBluetoothSetting,
    this.makePhoneCall,
    this.sendSms,
    this.networkType,
    this.setKeepScreenOn,
    this.getScreenBrightness,
    this.setScreenBrightness,
    this.exitMiniProgram,
    this.restartMiniProgram,
  });

  final Future<MiniAppModalResult?> Function(MiniAppModalRequest request)? showModal;
  final Future<int?> Function(MiniAppActionSheetRequest request)? showActionSheet;
  final Future<void> Function(String data)? setClipboard;
  final Future<String> Function()? getClipboard;

  /// The System WebView user agent, for `wx.getRendererUserAgent`.
  ///
  /// Null when the host cannot read it; the call then fails with
  /// `API_UNSUPPORTED` instead of inventing a string.
  final Future<String?> Function()? rendererUserAgent;

  /// `heavy` is `wx.vibrateLong`, otherwise `wx.vibrateShort`.
  final void Function(bool heavy)? vibrate;

  /// A `wx.reportPerformance` metric the host records locally.
  final void Function(String id, double value, Map<String, Object?>? dimensions)? reportPerformance;

  /// Opens the app's system authorization settings page. Returns false when the
  /// platform has no such page, so the call fails with `API_UNSUPPORTED`.
  final Future<bool> Function()? openAppAuthorizeSetting;

  /// Opens the system Bluetooth settings page (Android only).
  final Future<bool> Function()? openSystemBluetoothSetting;

  /// Opens the system dialer prefilled with the number. Returns false when the
  /// platform has no dialer, so the call fails with `API_UNSUPPORTED`.
  final Future<bool> Function(String phoneNumber)? makePhoneCall;

  /// Opens the system SMS composer with the number and optional body.
  final Future<bool> Function(String phoneNumber, String? content)? sendSms;

  /// The platform's current connection type, e.g. `wifi`, `4g`, `none`.
  ///
  /// Null when the host cannot measure it; the call then fails with
  /// `API_UNSUPPORTED` instead of guessing a network.
  final Future<String?> Function()? networkType;

  /// Keeps the display awake. Returns false when the platform refuses, so the
  /// call fails with `API_UNSUPPORTED`.
  final Future<bool> Function(bool keepScreenOn)? setKeepScreenOn;

  /// The app window's brightness (0-1), or null when it cannot be read.
  final Future<double?> Function()? getScreenBrightness;

  /// Sets the app window's brightness (0-1). Returns false when the platform
  /// refuses, so the call fails with `API_UNSUPPORTED`.
  final Future<bool> Function(double value)? setScreenBrightness;

  /// Closes the Mini App session. Called after the call is answered, so the
  /// page's success callback runs before the engine is torn down.
  final void Function()? exitMiniProgram;

  /// Restarts the Mini App at [path]. Returns false when the path is not a
  /// declared page, so the call fails instead of opening a blank session.
  final bool Function(String path)? restartMiniProgram;
}

/// Where the service writes the app's key/value storage.
///
/// QuickJS storage calls are synchronous, so the JS host answers them from
/// memory and reports each mutation here; a write never blocks the page.
abstract class MiniAppStorageSink {
  Future<void> set(String key, Object? value);
  Future<void> remove(String key);
  Future<void> clear();
}

/// One mutation the engine reported for the app's private file tree.
class MiniAppFileOp {
  const MiniAppFileOp.set(this.path, this.entry) : removed = false;
  const MiniAppFileOp.remove(this.path) : entry = null, removed = true;

  /// A normalized absolute path inside the sandbox (`/notes/a.txt`).
  final String path;

  /// The stored entry for a `set`: a `dir` or `file` object.
  final Object? entry;
  final bool removed;
}

/// Where the service persists the app's private file tree.
///
/// The engine answers `FileSystemManager` calls from its session copy and
/// reports each mutation here, so a reload sees the same files. A host without
/// a sink keeps the session copy and returns `API_UNSUPPORTED` for persistence,
/// never a made-up file.
abstract class MiniAppFileSink {
  Future<void> apply(List<MiniAppFileOp> ops);
}

/// The `<page-meta>` values the device chrome outside the WebView can honour.
///
/// The page itself already applied `background-color`, `page-style` and
/// `root-font-size` to its own document; this class carries only what the host
/// draws: the colour behind the WebView and the status bar. QChat has no in-page
/// title bar (ADR 041), so `navigationBarTitleText` is recorded but never drawn.
class MiniAppPageMeta {
  const MiniAppPageMeta({
    this.backgroundColor,
    this.navigationBarBackgroundColor,
    this.navigationBarTextStyle,
    this.navigationBarTitleText,
  });

  /// Build from the `host.pageMeta` payload. Values the device cannot use are
  /// dropped instead of guessed: a malformed colour is no colour.
  factory MiniAppPageMeta.fromJson(Map<String, Object?> json) {
    String? text(String key, int max) {
      final value = json[key];
      return value is String && value.isNotEmpty && value.length <= max
          ? value
          : null;
    }

    final textStyle = json['navigationBarTextStyle'];
    return MiniAppPageMeta(
      backgroundColor: text('backgroundColor', 9),
      navigationBarBackgroundColor: text('navigationBarBackgroundColor', 9),
      navigationBarTextStyle: textStyle == 'black' || textStyle == 'white'
          ? textStyle as String
          : null,
      navigationBarTitleText: text('navigationBarTitleText', 256),
    );
  }

  /// `#RGB`, `#RRGGBB` or `#RRGGBBAA`.
  final String? backgroundColor;
  final String? navigationBarBackgroundColor;

  /// `black` or `white`, as WeChat defines it.
  final String? navigationBarTextStyle;
  final String? navigationBarTitleText;

  bool get isEmpty =>
      backgroundColor == null &&
      navigationBarBackgroundColor == null &&
      navigationBarTextStyle == null &&
      navigationBarTitleText == null;
}

/// One installed app's boot configuration.
class MiniAppHostConfig {
  const MiniAppHostConfig({
    required this.appId,
    required this.appVersion,
    required this.runtimeVersion,
    required this.baseLibraryVersion,
    required this.sessionId,
    required this.route,
    required this.pageId,
    required this.theme,
    required this.files,
    this.query = const <String, String>{},
    this.storage = const <String, Object?>{},
    this.fileSystem = const <String, Object?>{},
    this.systemInfo = const <String, Object?>{},
    this.batteryInfo,
    this.appAuthorizeSetting,
    this.systemSetting,
  });

  final String appId;
  final String appVersion;
  final String runtimeVersion;
  final String baseLibraryVersion;
  final String sessionId;
  final String route;
  final String pageId;

  /// `light` or `dark`: the host's current appearance. The engine resolves
  /// `qxColorScheme` itself and ignores this when the app is fixed.
  final String theme;

  /// Every text file the package ships: `app.json`, `app.js` modules,
  /// `build/view.json`. The engine never reads the filesystem.
  final Map<String, String> files;

  final Map<String, String> query;
  final Map<String, Object?> storage;

  /// The persisted private file tree the engine seeds `FileSystemManager` from.
  final Map<String, Object?> fileSystem;

  final Map<String, Object?> systemInfo;

  /// Battery level and charging state measured by the platform. Null when the
  /// device cannot read it, so `wx.getBatteryInfo(Sync)` fails instead of
  /// returning a made-up number.
  final Map<String, Object?>? batteryInfo;

  /// The app's privacy state measured by the platform. Null when the device
  /// cannot read it, so `wx.getAppAuthorizeSetting` fails instead of reporting
  /// a state the user never chose.
  final Map<String, Object?>? appAuthorizeSetting;

  /// The device switches measured by the platform. Fields the platform cannot
  /// read are absent, so `wx.getSystemSetting` reports less rather than a made
  /// up switch position.
  final Map<String, Object?>? systemSetting;

  Map<String, Object?> toJson() => <String, Object?>{
    'appId': appId,
    'appVersion': appVersion,
    'runtimeVersion': runtimeVersion,
    'baseLibraryVersion': baseLibraryVersion,
    'sessionId': sessionId,
    'route': route,
    'pageId': pageId,
    'theme': theme,
    'files': files,
    'query': query,
    'storage': storage,
    'fileSystem': fileSystem,
    'systemInfo': systemInfo,
    if (batteryInfo != null) 'batteryInfo': batteryInfo,
    if (appAuthorizeSetting != null) 'appAuthorizeSetting': appAuthorizeSetting,
    if (systemSetting != null) 'systemSetting': systemSetting,
  };
}

/// One Mini App session on top of one engine.
class MiniAppServiceHost {
  MiniAppServiceHost({
    required MiniAppJsEngine engine,
    required String bundle,
    required MiniAppHostConfig config,
    required MiniAppStorageSink storage,
    MiniAppFileSink? files,
    this.actions,
    this.onLog,
    this.onFailure,
    this.onPageMeta,
  }) : _engine = engine,
       _bundle = bundle,
       _config = config,
       _storage = storage,
       _files = files;

  final MiniAppJsEngine _engine;
  final String _bundle;
  final MiniAppHostConfig _config;
  final MiniAppStorageSink _storage;
  final MiniAppFileSink? _files;

  /// The device surfaces this session may use; null means none.
  final MiniAppHostActions? actions;

  /// Bounded console lines the page produced; never the host log verbatim.
  final void Function(String level, String message)? onLog;

  /// Called once, with the real code, when the session cannot continue.
  ///
  /// The launcher uses it to record a runtime error after a successful launch;
  /// it is not a replacement for the page's error surface, which still gets
  /// [MiniAppHostBridge.reportError].
  final void Function(String code, String message)? onFailure;

  /// The active page's `<page-meta>`, or null when the page declares none.
  ///
  /// The device host resets this on every page transition, so the value always
  /// belongs to the page that is on screen.
  final void Function(MiniAppPageMeta? meta)? onPageMeta;

  MiniAppHostBridge? _bridge;
  Future<void> _tail = Future<void>.value();
  Timer? _timer;
  bool _started = false;
  bool _closed = false;
  bool _failed = false;
  String? _failureCode;

  bool get started => _started;

  /// True once a command failed; [failureCode] is the code it reported.
  bool get failed => _failed;

  String? get failureCode => _failureCode;

  /// Evaluate the bundle, boot the engine and open the first page.
  ///
  /// [bridge] must belong to a page that already sent `view.ready`, because a
  /// `view.render` before the platform view attaches would be dropped.
  Future<void> start(MiniAppHostBridge bridge) {
    if (_started) return Future<void>.value();
    _started = true;
    _bridge = bridge;
    return _enqueue(() async {
      try {
        final protocol = await _engine.evaluate(
          '$_bundle\n;globalThis.__qchatDeviceHost && globalThis.__qchatDeviceHost.version',
          filename: 'service-host.js',
          timeout: const Duration(seconds: 10),
        );
        if (protocol != miniAppServiceHostProtocol) {
          _fail(
            'RUNTIME_CRASH',
            'The service host bundle speaks protocol $protocol, '
                'but this app needs $miniAppServiceHostProtocol.',
          );
          return;
        }
        await _run('boot', _config.toJson());
        if (_failed) return;
        await _run('open', <String, Object?>{
          'route': _config.route,
          'pageId': _config.pageId,
          if (_config.query.isNotEmpty) 'query': _config.query,
        });
      } on MiniAppEngineFailure catch (error) {
        _fail(error.code, error.message);
      } on Object catch (error) {
        _fail('RUNTIME_CRASH', '$error');
      }
    });
  }

  /// Route one `view.event` from the WebView to the page handler.
  Future<void> event(Map<String, Object?> payload) {
    final handler = payload['handler'];
    if (handler is! String || handler.isEmpty) return Future<void>.value();
    final type = payload['type'];
    final detail = payload['detail'];
    final dataset = payload['dataset'];
    final target = payload['target'];
    final currentTarget = payload['currentTarget'];
    final mark = payload['mark'];
    final touches = payload['touches'];
    final changedTouches = payload['changedTouches'];
    final caught = payload['catch'];
    final timeStamp = payload['timeStamp'];
    return _enqueue(() => _run('event', <String, Object?>{
      'handler': handler,
      'type': type is String ? type : 'tap',
      'detail': detail is Map<String, Object?> ? detail : const <String, Object?>{},
      'dataset': dataset is Map<String, Object?> ? dataset : const <String, Object?>{},
      if (target is Map<String, Object?>) 'target': target,
      if (currentTarget is Map<String, Object?>) 'currentTarget': currentTarget,
      if (mark is Map<String, Object?>) 'mark': mark,
      if (touches is List<Object?>) 'touches': touches,
      if (changedTouches is List<Object?>) 'changedTouches': changedTouches,
      'catch': caught == true,
      'timeStamp': timeStamp is int ? timeStamp : DateTime.now().millisecondsSinceEpoch,
    }));
  }

  /// Tell the engine the host appearance changed.
  Future<void> setTheme(String theme) {
    if (theme != 'light' && theme != 'dark') return Future<void>.value();
    return _enqueue(() => _run('theme', <String, Object?>{'theme': theme}));
  }

  /// Forward one connectivity change the platform reported to the page.
  ///
  /// The event is ignored after the session closed, and an empty network type
  /// is never forwarded because the SDK would have to invent a value.
  Future<void> networkStatusChanged(bool isConnected, String networkType) {
    final type = networkType.trim();
    if (_closed || type.isEmpty) return Future<void>.value();
    return _enqueue(() => _run('networkStatus', <String, Object?>{
      'isConnected': isConnected,
      'networkType': type,
    }));
  }

  /// Forward the on-screen keyboard height the Flutter view laid out.
  ///
  /// The value is dropped after the session closed and a negative or non-finite
  /// height is never forwarded, because the SDK would have to invent a value.
  Future<void> keyboardHeightChanged(double height) {
    if (_closed || !height.isFinite || height < 0) return Future<void>.value();
    return _enqueue(() => _run('keyboardHeight', <String, Object?>{
      'height': height,
    }));
  }

  /// Tear the session down. Never throws: the screen may already be gone.
  Future<void> dispose() async {
    if (_closed) return;
    _closed = true;
    _timer?.cancel();
    _timer = null;
    final bridge = _bridge;
    _bridge = null;
    try {
      if (bridge != null) {
        // The page is being torn down, so the result envelope is dropped: it is
        // only there to reject pending calls and clear timers inside the engine.
        await _enqueue(() async {
          await _command('destroy', null);
        });
      }
    } on Object {
      // The engine may already be gone; teardown is best effort.
    }
    try {
      await _engine.close();
    } on Object {
      // Closing a closed engine is a no-op on the platform side.
    }
  }

  Future<void> _enqueue(Future<void> Function() action) {
    final next = _tail.then((_) => action());
    _tail = next.catchError((Object _) {});
    return next;
  }

  Future<void> _run(String name, Object? payload) async {
    if (_closed || _failed) return;
    try {
      await _apply(await _command(name, payload));
    } on MiniAppEngineFailure catch (error) {
      _fail(error.code, error.message);
    } on Object catch (error) {
      _fail('RUNTIME_CRASH', '$error');
    }
  }

  Future<Map<String, Object?>> _command(String name, Object? payload) async {
    final message = jsonEncode(<String, Object?>{
      'name': name,
      'payload': ?payload,
    });
    final result = await _engine.evaluate(
      '__qchatDeviceHost.command(${jsonEncode(message)})',
      filename: 'qchat-device-host.js',
      timeout: const Duration(seconds: 5),
    );
    if (result is! Map<String, Object?>) {
      throw const MiniAppEngineFailure(
        'RUNTIME_CRASH',
        'The service host returned an envelope that is not an object.',
      );
    }
    return result;
  }

  Future<void> _apply(Map<String, Object?> envelope) async {
    final messages = envelope['messages'];
    if (messages is List) {
      for (final message in messages) {
        if (message is Map<String, Object?>) await _applyMessage(message);
      }
    }
    final nextTimer = envelope['nextTimer'];
    _pumpTimer(nextTimer is int ? nextTimer : null);

    if (envelope['ok'] != true) {
      final error = envelope['error'];
      final code = error is Map ? error['code'] : null;
      final message = error is Map ? error['message'] : null;
      _fail(
        code is String ? code : 'RUNTIME_CRASH',
        message is String ? message : 'The service host rejected a command.',
      );
    }
  }

  Future<void> _applyMessage(Map<String, Object?> message) async {
    final kind = message['kind'];
    if (kind is! String) return;
    final bridge = _bridge;
    switch (kind) {
      case 'view.render':
      case 'view.theme':
      case 'view.command':
      case 'view.destroy':
        if (bridge == null) return;
        await bridge.send(jsonEncode(<String, Object?>{
          'v': 1,
          'kind': 'event',
          'appId': _config.appId,
          'sessionId': _config.sessionId,
          'pageId': _config.pageId,
          'event': kind,
          'payload': message['payload'] is Map<String, Object?>
              ? message['payload']
              : const <String, Object?>{},
        }));
      case 'storage.write':
        final payload = message['payload'];
        if (payload is! Map<String, Object?>) return;
        try {
          await _applyStorage(payload);
        } on Object catch (error) {
          _bridge?.reportError('STORAGE_WRITE_FAILED', '$error');
        }
      case 'fs.write':
        final payload = message['payload'];
        if (payload is! Map<String, Object?>) return;
        try {
          await _applyFiles(payload);
        } on Object catch (error) {
          _bridge?.reportError('FS_WRITE_FAILED', '$error');
        }
      case 'host.request':
        final payload = message['payload'];
        if (payload is Map<String, Object?>) await _answerRequest(payload);
      case 'host.pageMeta':
        final payload = message['payload'];
        if (payload is! Map<String, Object?>) return;
        final meta = payload['meta'];
        if (meta == null) {
          onPageMeta?.call(null);
        } else if (meta is Map<String, Object?>) {
          final parsed = MiniAppPageMeta.fromJson(meta);
          onPageMeta?.call(parsed.isEmpty ? null : parsed);
        }
      case 'console':
        final payload = message['payload'];
        if (payload is Map<String, Object?>) {
          final level = payload['level'];
          final text = payload['message'];
          onLog?.call(
            level is String ? level : 'log',
            text is String ? text : '',
          );
        }
    }
  }

  Future<void> _applyStorage(Map<String, Object?> payload) async {
    final operation = payload['op'];
    final key = payload['key'];
    switch (operation) {
      case 'set':
        if (key is String) await _storage.set(key, payload['value']);
      case 'remove':
        if (key is String) await _storage.remove(key);
      case 'clear':
        await _storage.clear();
    }
  }

  Future<void> _applyFiles(Map<String, Object?> payload) async {
    final sink = _files;
    final raw = payload['ops'];
    if (sink == null || raw is! List) return;
    final ops = <MiniAppFileOp>[];
    for (final item in raw) {
      if (item is! Map<String, Object?>) continue;
      final path = item['path'];
      if (path is! String) continue;
      if (item['op'] == 'remove') {
        ops.add(MiniAppFileOp.remove(path));
      } else if (item['op'] == 'set') {
        ops.add(MiniAppFileOp.set(path, item['entry']));
      }
    }
    if (ops.isEmpty) return;
    await sink.apply(ops);
  }

  /// Answer one `host.request`. Only surfaces the device actually provides are
  /// answered; everything else is `API_UNSUPPORTED`, which the page's `fail`
  /// callback sees, never a made-up success.
  Future<void> _answerRequest(Map<String, Object?> request) async {
    final id = request['id'];
    final method = request['method'];
    final params = request['params'];
    if (id is! String || method is! String) return;
    final map = params is Map<String, Object?> ? params : const <String, Object?>{};
    final actions = this.actions;

    switch (method) {
      case 'wx.showToast':
        final title = map['title'];
        if (title is String && title.trim().isNotEmpty) {
          _bridge?.toast(title.trim());
        }
        await _respondOk(id);
        return;
      case 'wx.hideToast':
        // The QChat toast dismisses itself; there is no visible toast to keep.
        await _respondOk(id);
        return;
      case 'wx.showLoading':
        final bridge = _bridge;
        final title = map['title'];
        if (bridge == null || !bridge.hasLoading) {
          await _unsupported(id, method);
          return;
        }
        if (title is! String || title.trim().isEmpty) {
          await _respondError(id, 'API_INVALID_ARGUMENT', 'showLoading needs a title.');
          return;
        }
        bridge.showLoading(title.trim(), map['mask'] == true);
        await _respondOk(id);
        return;
      case 'wx.hideLoading':
        _bridge?.hideLoading();
        await _respondOk(id);
        return;
      case 'wx.getRendererUserAgent':
        // The renderer is the System WebView, so its real user agent is the
        // answer. A platform that cannot read it settles with API_UNSUPPORTED
        // rather than an invented string.
        final userAgent = await _bridge?.userAgent();
        if (userAgent == null || userAgent.trim().isEmpty) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id, <String, Object?>{'userAgent': userAgent});
        return;
      case 'wx.openAppAuthorizeSetting':
        final openAppSettings = actions?.openAppAuthorizeSetting;
        if (openAppSettings == null || !await openAppSettings()) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id);
        return;
      case 'wx.openSystemBluetoothSetting':
        final openBluetoothSettings = actions?.openSystemBluetoothSetting;
        if (openBluetoothSettings == null || !await openBluetoothSettings()) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id);
        return;
      case 'wx.makePhoneCall':
        final phoneNumber = map['phoneNumber'];
        if (phoneNumber is! String || phoneNumber.trim().isEmpty) {
          await _respondError(id, 'API_INVALID_ARGUMENT', 'makePhoneCall needs a phoneNumber.');
          return;
        }
        final dial = actions?.makePhoneCall;
        if (dial == null || !await dial(phoneNumber.trim())) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id);
        return;
      case 'wx.sendSms':
        final phoneNumber = map['phoneNumber'];
        if (phoneNumber is! String || phoneNumber.trim().isEmpty) {
          await _respondError(id, 'API_INVALID_ARGUMENT', 'sendSms needs a phoneNumber.');
          return;
        }
        final content = map['content'];
        if (content != null && content is! String) {
          await _respondError(id, 'API_INVALID_ARGUMENT', 'content must be a string.');
          return;
        }
        final compose = actions?.sendSms;
        final body = content is String && content.isNotEmpty ? content : null;
        if (compose == null || !await compose(phoneNumber.trim(), body)) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id);
        return;
      case 'wx.getNetworkType':
        // The connection is measured live by the platform, not at launch: a
        // Wi-Fi toggle or a dropped link is reflected in the next call.
        final readNetwork = actions?.networkType;
        final networkType = await readNetwork?.call();
        if (networkType == null || networkType.trim().isEmpty) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id, <String, Object?>{'networkType': networkType});
        return;
      case 'wx.setKeepScreenOn':
        final keepScreenOn = map['keepScreenOn'];
        if (keepScreenOn is! bool) {
          await _respondError(id, 'API_INVALID_ARGUMENT', 'keepScreenOn must be a boolean.');
          return;
        }
        final keepAwake = actions?.setKeepScreenOn;
        if (keepAwake == null || !await keepAwake(keepScreenOn)) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id);
        return;
      case 'wx.getScreenBrightness':
        final readBrightness = actions?.getScreenBrightness;
        final brightness = await readBrightness?.call();
        if (brightness == null || brightness < 0 || brightness > 1) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id, <String, Object?>{'value': brightness});
        return;
      case 'wx.setScreenBrightness':
        final value = map['value'];
        if (value is! num || value < 0 || value > 1) {
          await _respondError(id, 'API_INVALID_ARGUMENT', 'value must be between 0 and 1.');
          return;
        }
        final writeBrightness = actions?.setScreenBrightness;
        if (writeBrightness == null || !await writeBrightness(value.toDouble())) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id);
        return;
      case 'wx.exitMiniProgram':
        final exit = actions?.exitMiniProgram;
        if (exit == null) {
          await _unsupported(id, method);
          return;
        }
        // Answer first: the success callback must run before the session closes.
        await _respondOk(id);
        exit();
        return;
      case 'wx.restartMiniProgram':
        final path = map['path'];
        if (path is! String || path.trim().isEmpty) {
          await _respondError(
            id,
            'API_INVALID_ARGUMENT',
            'restartMiniProgram needs a path.',
          );
          return;
        }
        final restart = actions?.restartMiniProgram;
        if (restart == null) {
          await _unsupported(id, method);
          return;
        }
        if (!restart(path.trim())) {
          await _respondError(
            id,
            'API_INVALID_ARGUMENT',
            'The restart path is not a declared page.',
          );
          return;
        }
        // The replacement session is scheduled for the next frame, so the
        // page's success callback runs before this engine is torn down.
        await _respondOk(id);
        return;
      case 'wx.setNavigationBarColor':
      case 'wx.setNavigationBarTitle':
      case 'wx.showNavigationBarLoading':
      case 'wx.hideNavigationBarLoading':
      case 'wx.setBackgroundColor':
      case 'wx.setBackgroundTextStyle':
        // QChat draws every Mini App page full screen with only the capsule;
        // there is no navigation bar or pull-down surface to repaint. The call
        // settles with a real error instead of pretending it changed chrome
        // that does not exist. `<page-meta>` still tints the status bar.
        await _respondError(
          id,
          'API_UNSUPPORTED',
          '$method is not available: QChat draws Mini App pages full screen '
              'without a navigation bar.',
        );
        return;
      case 'wx.showModal':
        final showModal = actions?.showModal;
        if (showModal == null) {
          await _unsupported(id, method);
          return;
        }
        final title = map['title'] is String ? map['title']! as String : '';
        final content = map['content'] is String ? map['content']! as String : '';
        if (title.trim().isEmpty && content.trim().isEmpty) {
          await _respondError(id, 'API_INVALID_ARGUMENT', 'showModal needs a title or content.');
          return;
        }
        final result = await showModal(
          MiniAppModalRequest(
            title: title,
            content: content,
            showCancel: map['showCancel'] != false,
            confirmText: map['confirmText'] is String && (map['confirmText']! as String).isNotEmpty
                ? map['confirmText']! as String
                : 'OK',
            cancelText: map['cancelText'] is String && (map['cancelText']! as String).isNotEmpty
                ? map['cancelText']! as String
                : 'Cancel',
            editable: map['editable'] == true,
            placeholderText: map['placeholderText'] is String ? map['placeholderText']! as String : null,
          ),
        );
        if (result == null) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id, <String, Object?>{
          'confirm': result.confirm,
          'cancel': result.cancel,
          if (result.content != null) 'content': result.content,
        });
        return;
      case 'wx.showActionSheet':
        final showActionSheet = actions?.showActionSheet;
        if (showActionSheet == null) {
          await _unsupported(id, method);
          return;
        }
        final rawItems = map['itemList'];
        final items = rawItems is List
            ? rawItems.whereType<String>().map((item) => item.trim()).where((item) => item.isNotEmpty).toList()
            : const <String>[];
        if (items.isEmpty || items.length > 6) {
          await _respondError(id, 'API_INVALID_ARGUMENT', 'itemList needs 1-6 labels.');
          return;
        }
        final tapIndex = await showActionSheet(
          MiniAppActionSheetRequest(
            itemList: items,
            alertText: map['alertText'] is String ? map['alertText']! as String : null,
          ),
        );
        if (tapIndex == null) {
          await _respondError(id, 'API_CANCELLED', 'showActionSheet:cancel');
          return;
        }
        await _respondOk(id, <String, Object?>{'tapIndex': tapIndex});
        return;
      case 'wx.setClipboardData':
        final write = actions?.setClipboard;
        final data = map['data'];
        if (write == null || data is! String) {
          await _unsupported(id, method);
          return;
        }
        await write(data);
        await _respondOk(id);
        return;
      case 'wx.getClipboardData':
        final read = actions?.getClipboard;
        if (read == null) {
          await _unsupported(id, method);
          return;
        }
        await _respondOk(id, <String, Object?>{'data': await read()});
        return;
      case 'wx.vibrateShort':
      case 'wx.vibrateLong':
        final vibrate = actions?.vibrate;
        if (vibrate == null) {
          await _unsupported(id, method);
          return;
        }
        vibrate(method == 'wx.vibrateLong');
        await _respondOk(id);
        return;
      case 'wx.reportPerformance':
        final metricId = map['id'];
        final value = map['value'];
        if (metricId is! String || metricId.isEmpty || value is! num) {
          await _respondError(id, 'API_INVALID_ARGUMENT', 'reportPerformance needs id and value.');
          return;
        }
        final dimensions = map['dimensions'];
        actions?.reportPerformance?.call(
          metricId,
          value.toDouble(),
          dimensions is Map<String, Object?> ? dimensions : null,
        );
        await _respondOk(id);
        return;
      default:
        await _unsupported(id, method);
    }
  }

  Future<void> _respondOk(String id, [Map<String, Object?>? result]) =>
      _respond(id, <String, Object?>{'ok': true, 'result': result});

  Future<void> _respondError(String id, String code, String message) =>
      _respond(id, <String, Object?>{
        'ok': false,
        'error': <String, Object?>{'code': code, 'message': message},
      });

  Future<void> _unsupported(String id, String method) => _respondError(
    id,
    'API_UNSUPPORTED',
    '$method is not available in this QChat build.',
  );

  Future<void> _respond(String id, Map<String, Object?> response) async {
    try {
      await _apply(await _command('respond', <String, Object?>{
        'id': id,
        'response': response,
      }));
    } on MiniAppEngineFailure {
      // The page is gone; the call it made is already rejected.
    }
  }

  void _pumpTimer(int? nextTimer) {
    _timer?.cancel();
    _timer = null;
    if (_closed || _failed || nextTimer == null) return;
    final wait = nextTimer < 0 ? 0 : (nextTimer > 60000 ? 60000 : nextTimer);
    _timer = Timer(Duration(milliseconds: wait), () {
      _timer = null;
      unawaited(_enqueue(() => _run('timers', <String, Object?>{
        'now': DateTime.now().millisecondsSinceEpoch,
      })));
    });
  }

  void _fail(String code, String message) {
    if (_failed || _closed) return;
    _failed = true;
    _failureCode = code;
    _timer?.cancel();
    _timer = null;
    _bridge?.reportError(code, message);
    onFailure?.call(code, message);
  }
}
