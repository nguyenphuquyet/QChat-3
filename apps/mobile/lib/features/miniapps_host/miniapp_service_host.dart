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

import 'miniapp_audio.dart';
import 'miniapp_exit_state.dart';
import 'miniapp_js_engine.dart';
import 'miniapp_network.dart';
import 'miniapp_socket.dart';
import 'miniapp_system_settings.dart';
import 'miniapp_file_system.dart';
import 'miniapp_mdns.dart';
import 'miniapp_tcp.dart';
import 'miniapp_udp.dart';

/// The bundle protocol this Dart host speaks. The JS side reports it on boot.
const int miniAppServiceHostProtocol = 1;

/// The host's side of the page bridge: send, report a failure, toast, close.
class MiniAppHostBridge {
  MiniAppHostBridge({
    required Future<void> Function(String messageJson) send,
    required void Function(String code, String message) reportError,
    required void Function(String message) toast,
    void Function()? close,
  }) : _send = send,
       _reportError = reportError,
       _toast = toast,
       _close = close;

  final Future<void> Function(String messageJson) _send;
  final void Function(String code, String message) _reportError;
  final void Function(String message) _toast;
  final void Function()? _close;

  /// Send one full bridge event to the page.
  Future<void> send(String messageJson) => _send(messageJson);

  /// Show a host failure instead of leaving a blank page.
  void reportError(String code, String message) => _reportError(code, message);

  /// Show a short host toast (`wx.showToast`).
  void toast(String message) => _toast(message);

  /// Whether this host can close the Mini App screen (`wx.exitMiniProgram`).
  bool get canClose => _close != null;

  /// Close the Mini App screen and return to the QChat screen behind it.
  void close() => _close?.call();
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
    this.systemInfo = const <String, Object?>{},
    this.exitState,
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
  final Map<String, Object?> systemInfo;

  /// `{route, data}` from the last exit, restored as `this.exitState` on the
  /// first page. Null when there is no saved state for this launch.
  final Map<String, Object?>? exitState;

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
    'systemInfo': systemInfo,
    if (exitState != null) 'exitState': exitState,
  };
}

/// One Mini App session on top of one engine.
class MiniAppServiceHost {
  MiniAppServiceHost({
    required MiniAppJsEngine engine,
    required String bundle,
    required MiniAppHostConfig config,
    required MiniAppStorageSink storage,
    this.onLog,
    this.onFailure,
    this.onPageMeta,
    this.onExitState,
    this.systemSettings = const MiniAppSystemSettings(),
    MiniAppNetworkClient? network,
    MiniAppSocketClient? socket,
    MiniAppTcpClient? tcp,
    MiniAppUdpClient? udp,
    MiniAppMdns? mdns,
    this.fileSystem,
    this.audio,
  }) : _engine = engine,
       _bundle = bundle,
       _config = config,
       _storage = storage,
       network = network ?? MiniAppNetworkClient(),
       socket = socket ?? MiniAppSocketClient(),
       tcp = tcp ?? MiniAppTcpClient(),
       udp = udp ?? MiniAppUdpClient(),
       mdns = mdns ?? MiniAppMdnsClient();

  final MiniAppJsEngine _engine;
  final String _bundle;
  final MiniAppHostConfig _config;
  final MiniAppStorageSink _storage;

  /// The platform settings screens; tests replace it with a fake.
  final MiniAppSystemSettings systemSettings;

  /// The device HTTP bridge behind `wx.request`; tests replace it with a fake
  /// or a loopback-only client.
  final MiniAppNetworkClient network;

  /// The device WebSocket bridge behind `wx.connectSocket`; tests replace it
  /// with a loopback-only client.
  final MiniAppSocketClient socket;

  /// The device raw TCP bridge behind `wx.createTCPSocket`; tests replace it
  /// with a loopback-only client.
  final MiniAppTcpClient tcp;

  /// The device UDP bridge behind `wx.createUDPSocket`; tests replace it with a
  /// loopback client.
  final MiniAppUdpClient udp;

  /// The device mDNS resolver behind `wx.startLocalServiceDiscovery`; tests
  /// replace it with a fake that emits known events.
  final MiniAppMdns mdns;

  /// The player behind `wx.createInnerAudioContext` and
  /// `wx.getBackgroundAudioManager`. Absent means every audio API reports
  /// `API_UNSUPPORTED`; the launcher passes one and tests inject a fake.
  final MiniAppAudio? audio;

  /// The sandbox behind `wx.getFileSystemManager`. Absent means every file API
  /// reports `API_UNSUPPORTED`; the launcher always passes one rooted at the
  /// app's storage directory.
  final MiniAppFileSystem? fileSystem;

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

  /// The value `onSaveExitState` returned while the session was closing.
  ///
  /// `null` means the page saved nothing (or has no callback), so a state left
  /// by an older exit must be forgotten. The callback is awaited before the
  /// engine is destroyed, so the store is written while the page is still
  /// alive.
  final Future<void> Function(MiniAppExitState? state)? onExitState;

  MiniAppHostBridge? _bridge;
  Future<void> _tail = Future<void>.value();
  Timer? _timer;
  bool _started = false;
  bool _closed = false;
  bool _failed = false;
  bool _exiting = false;
  String? _failureCode;

  /// The page call waiting on each in-flight request task, so an abort can
  /// answer the original `wx.request` with `API_CANCELLED`.
  final Map<String, String> _requestIds = <String, String>{};

  /// True while `wx.startLocalServiceDiscovery` runs; WeChat allows one search.
  bool _mdnsActive = false;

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

  /// Deliver one host audio interruption to `wx.onAudioInterruption*`.
  Future<void> audioInterruption({required bool begin}) {
    return _enqueue(
      () => _run('audioInterruption', <String, Object?>{'begin': begin}),
    );
  }

  /// Tear the session down. Never throws: the screen may already be gone.
  Future<void> dispose() async {
    if (_closed) return;
    _closed = true;
    socket.closeAll();
    tcp.closeAll();
    udp.closeAll();
    // The search holds a multicast socket; release it before the engine goes.
    unawaited(mdns.stop());
    // Close every open file descriptor; a leaked handle would keep the file
    // locked after the session is gone.
    unawaited(fileSystem?.close() ?? Future<void>.value());
    // Stop every player; an inner context left playing would outlive its page.
    unawaited(audio?.close() ?? Future<void>.value());
    _timer?.cancel();
    _timer = null;
    final bridge = _bridge;
    _bridge = null;
    try {
      if (bridge != null) {
        await _enqueue(() async {
          // WeChat asks the page for its exit state before the Mini Program may
          // be destroyed. A failure here must not stop the teardown: the screen
          // is already closing, and the last saved state stays valid.
          try {
            await _apply(await _command('saveExitState', null));
          } on Object {
            // The page is gone or its callback threw.
          }
          // The result envelope is dropped: `destroy` only rejects pending
          // calls and clears timers inside the engine.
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
      case 'view.chrome':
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
      case 'host.request':
        final payload = message['payload'];
        // A host call can wait on a socket (network, WebSocket), so it must not
        // hold the command queue: timers and task events would stall behind it.
        // `_respond` and `_pumpTaskEvent` both enqueue their engine commands, so
        // the page still sees one command at a time.
        if (payload is Map<String, Object?>) {
          unawaited(_answerRequest(payload));
        }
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
      case 'host.exitState':
        final payload = message['payload'];
        if (payload is! Map<String, Object?>) return;
        final state = payload['state'];
        if (state == null) {
          await onExitState?.call(null);
          return;
        }
        if (state is! Map<String, Object?>) return;
        final route = payload['route'];
        final expire = state['expireTimeStamp'];
        if (route is! String || expire is! num) return;
        await onExitState?.call(
          MiniAppExitState(
            route: route,
            data: state['data'],
            expireTimeStamp: expire.toInt(),
          ),
        );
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
      case 'realtimeLog':
        final payload = message['payload'];
        if (payload is Map<String, Object?>) {
          final level = payload['level'];
          final text = payload['message'];
          final tag = payload['tag'];
          final line = text is String ? text : '';
          onLog?.call(
            level is String ? level : 'info',
            tag is String && tag.isNotEmpty ? '[$tag] $line' : line,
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

  /// Answer one `host.request`. The device supports `wx.request`,
  /// `wx.connectSocket`/`qchat.task`, `wx.showToast`, `wx.exitMiniProgram`, the
  /// two settings screens and `wx.preloadWebview`. Everything else is
  /// `API_UNSUPPORTED`, which the page's `fail` callback sees, never a made-up
  /// success.
  Future<void> _answerRequest(Map<String, Object?> request) async {
    final id = request['id'];
    final method = request['method'];
    final params = request['params'];
    if (id is! String || method is! String) return;
    final map = params is Map<String, Object?> ? params : const <String, Object?>{};

    // The device host only emits this from a tap handler, like WeChat. Closing
    // twice would pop a route behind the Mini App, so the first answer wins and
    // a repeated request is acknowledged without touching the stack again.
    if (method == 'wx.exitMiniProgram') {
      final bridge = _bridge;
      if (bridge == null || !bridge.canClose) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{
            'code': 'API_UNSUPPORTED',
            'message': 'This host cannot close the Mini App screen.',
          },
        });
        return;
      }
      final alreadyExiting = _exiting;
      _exiting = true;
      await _respond(id, <String, Object?>{'ok': true, 'result': null});
      if (!alreadyExiting) bridge.close();
      return;
    }

    if (method == 'wx.showToast') {
      final title = map['title'];
      if (title is String && title.trim().isNotEmpty) {
        _bridge?.toast(title.trim());
      }
      await _respond(id, <String, Object?>{'ok': true, 'result': null});
      return;
    }

    if (method == 'wx.preloadWebview') {
      // One WebView serves the whole session, and it is already loaded before
      // page code runs; there is no per-page WebView to create ahead of time.
      await _respond(id, <String, Object?>{'ok': true, 'result': null});
      return;
    }

    if (method == 'wx.request') {
      // The page runs in the engine, not the WebView, so this request never
      // touches `fetch()`. The device owns the socket and applies the same
      // HTTPS, header, timeout and size policy as the Node API host.
      final taskId = map['taskId'];
      if (taskId is String) _requestIds[taskId] = id;
      try {
        final response = await network.request(map, sink: _pumpTaskEvent);
        await _respond(id, <String, Object?>{
          'ok': true,
          'result': response.toJson(),
        });
      } on MiniAppNetworkFailure catch (error) {
        // An abort answered the original call with API_CANCELLED; answering a
        // second time would be an unknown id at the page.
        if (error.code == 'API_CANCELLED') return;
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      } finally {
        if (taskId is String) _requestIds.remove(taskId);
      }
      return;
    }

    if (method == 'wx.connectSocket') {
      // The device owns the WebSocket; every event is pushed back through the
      // `taskEvent` command, never through the WebView.
      try {
        await socket.connect(map, _pumpTaskEvent);
        await _respond(id, <String, Object?>{'ok': true, 'result': null});
      } on MiniAppSocketFailure catch (error) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      }
      return;
    }

    if (method == 'wx.createTCPSocket' || method == 'wx.createUDPSocket') {
      // The socket object lives in the SDK; the device only allocates the real
      // socket on connect/bind, so creating one has no host work to do.
      await _respond(id, <String, Object?>{'ok': true, 'result': null});
      return;
    }

    if (method == 'wx.startLocalServiceDiscovery') {
      // One search at a time, exactly like WeChat's `scan task already exist`.
      if (_mdnsActive) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{
            'code': 'API_INVALID_ARGUMENT',
            'message': 'scan task already exist.',
          },
        });
        return;
      }
      final serviceType = map['serviceType'];
      if (serviceType is! String || serviceType.trim().isEmpty) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{
            'code': 'API_INVALID_ARGUMENT',
            'message': 'serviceType is invalid.',
          },
        });
        return;
      }
      _mdnsActive = true;
      try {
        await mdns.start(serviceType.trim(), _pumpLocalService);
        await _respond(id, <String, Object?>{'ok': true, 'result': null});
      } on MiniAppMdnsFailure catch (error) {
        _mdnsActive = false;
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      }
      return;
    }

    if (method == 'wx.stopLocalServiceDiscovery') {
      // WeChat reports `task not found` when no search is running.
      if (!_mdnsActive) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{
            'code': 'API_INVALID_ARGUMENT',
            'message': 'task not found.',
          },
        });
        return;
      }
      _mdnsActive = false;
      try {
        await mdns.stop();
        // The adapter stops silently; the host pushes the documented stop event
        // once, after the search is really gone.
        _pumpLocalService('stop', const <String, Object?>{});
        await _respond(id, <String, Object?>{'ok': true, 'result': null});
      } on MiniAppMdnsFailure catch (error) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      }
      return;
    }

    if (method == 'qchat.tcp') {
      final op = map['op'];
      try {
        switch (op) {
          case 'connect':
            await tcp.connect(map, _pumpTaskEvent);
          case 'write':
            await tcp.write(map);
          case 'bindWifi':
            await tcp.bindWifi(map);
          case 'close':
            await tcp.close(map);
          default:
            throw const MiniAppTcpFailure(
              'API_INVALID_ARGUMENT',
              'op must be connect, write, bindWifi or close.',
            );
        }
        await _respond(id, <String, Object?>{'ok': true, 'result': null});
      } on MiniAppTcpFailure catch (error) {
        // A connect failure means the socket never existed; the page still has
        // its task object and may retry, so nothing else is answered here.
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      }
      return;
    }

    if (method == 'qchat.udp') {
      final op = map['op'];
      try {
        switch (op) {
          case 'bind':
            final local = await udp.bind(map, _pumpTaskEvent);
            await _respond(id, <String, Object?>{'ok': true, 'result': local});
            return;
          case 'connect':
            await udp.connect(map);
          case 'send':
            await udp.send(map);
          case 'setTTL':
            await udp.setTTL(map);
          case 'close':
            await udp.close(map);
          default:
            throw const MiniAppUdpFailure(
              'API_INVALID_ARGUMENT',
              'op must be bind, connect, send, setTTL or close.',
            );
        }
        await _respond(id, <String, Object?>{'ok': true, 'result': null});
      } on MiniAppUdpFailure catch (error) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      }
      return;
    }

    if (method == 'qchat.task') {
      final op = map['op'];
      final taskId = map['taskId'];
      try {
        if (op == 'abort' && taskId is String && taskId.startsWith('r')) {
          // A request task is aborted through the network bridge; the original
          // `wx.request` call is answered here, once, like the Node host.
          final original = _requestIds.remove(taskId);
          await network.abort(map);
          if (original != null) {
            await _respond(original, <String, Object?>{
              'ok': false,
              'error': <String, Object?>{
                'code': 'API_CANCELLED',
                'message': 'The task was aborted.',
              },
            });
          }
        } else {
          switch (op) {
            case 'send':
              await socket.send(map);
            case 'close':
              await socket.close(map);
            case 'abort':
              await socket.abort(map);
            default:
              throw const MiniAppSocketFailure(
                'API_INVALID_ARGUMENT',
                'op must be abort, send or close.',
              );
          }
        }
        await _respond(id, <String, Object?>{'ok': true, 'result': null});
      } on MiniAppSocketFailure catch (error) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      } on MiniAppNetworkFailure catch (error) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      }
      return;
    }

    if (method == 'qchat.audio') {
      // The page object lives in the engine; this host owns the real player and
      // reports its events through the same task channel as sockets.
      final player = audio;
      if (player == null) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{
            'code': 'API_UNSUPPORTED',
            'message': 'The host has no audio player.',
          },
        });
        return;
      }
      try {
        final result = await player.handle(map, _pumpTaskEvent);
        await _respond(id, <String, Object?>{'ok': true, 'result': result});
      } on MiniAppAudioFailure catch (error) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      } on Object catch (error) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{
            'code': 'API_FAILED',
            'message': '$error',
          },
        });
      }
      return;
    }

    if (method == 'wx.setInnerAudioOption') {
      final player = audio;
      if (player == null) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{
            'code': 'API_UNSUPPORTED',
            'message': 'The host has no audio player.',
          },
        });
        return;
      }
      try {
        await player.setOption(map);
        await _respond(id, <String, Object?>{'ok': true, 'result': null});
      } on MiniAppAudioFailure catch (error) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      }
      return;
    }

    if (method == 'wx.getAvailableAudioSources') {
      final player = audio;
      if (player == null) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{
            'code': 'API_UNSUPPORTED',
            'message': 'The host has no audio player.',
          },
        });
        return;
      }
      await _respond(id, <String, Object?>{
        'ok': true,
        'result': <String, Object?>{'audioSources': player.sources()},
      });
      return;
    }

    if (method == 'qchat.fs') {
      // The engine-side manager already validated the page's arguments; the
      // device owns the files, maps page paths into the app sandbox and answers
      // with the same result shapes the Node API host produces.
      final files = fileSystem;
      if (files == null) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{
            'code': 'API_UNSUPPORTED',
            'message': 'The host has no file-system adapter.',
          },
        });
        return;
      }
      try {
        final result = await files.handle(map);
        await _respond(id, <String, Object?>{'ok': true, 'result': result});
      } on MiniAppFileSystemFailure catch (error) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      }
      return;
    }

    if (method == 'wx.openAppAuthorizeSetting' ||
        method == 'wx.openSystemBluetoothSetting') {
      try {
        if (method == 'wx.openAppAuthorizeSetting') {
          await systemSettings.openAppAuthorizeSetting();
        } else {
          await systemSettings.openSystemBluetoothSetting();
        }
        await _respond(id, <String, Object?>{'ok': true, 'result': null});
      } on MiniAppSystemSettingsFailure catch (error) {
        await _respond(id, <String, Object?>{
          'ok': false,
          'error': <String, Object?>{'code': error.code, 'message': error.message},
        });
      }
      return;
    }

    await _respond(id, <String, Object?>{
      'ok': false,
      'error': <String, Object?>{
        'code': 'API_UNSUPPORTED',
        'message': '$method is not available in this QChat build.',
      },
    });
  }

  Future<void> _respond(String id, Map<String, Object?> response) {
    return _enqueue(() async {
      if (_closed) return;
      try {
        await _apply(await _command('respond', <String, Object?>{
          'id': id,
          'response': response,
        }));
      } on MiniAppEngineFailure {
        // The page is gone; the call it made is already rejected.
      }
    });
  }

  /// Push one socket event into the engine as a `taskEvent` command.
  ///
  /// Socket events arrive on their own `dart:io` timeline, so they are queued
  /// behind the current command instead of being awaited from inside it; that
  /// keeps the engine single-threaded and never re-enters QuickJS.
  void _pumpTaskEvent(
    String taskId,
    String event,
    Map<String, Object?> data,
  ) {
    unawaited(_enqueue(() => _run('taskEvent', <String, Object?>{
      'taskId': taskId,
      'event': event,
      'data': data,
    })));
  }

  /// Push one mDNS event into the engine as a `localServiceEvent` command.
  ///
  /// Discovery events arrive on the resolver's own timeline, so they are queued
  /// like socket events instead of re-entering QuickJS from inside a lookup.
  void _pumpLocalService(String event, Map<String, Object?> data) {
    if (event == 'stop') _mdnsActive = false;
    unawaited(_enqueue(() => _run('localServiceEvent', <String, Object?>{
      'event': event,
      'data': data,
    })));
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
