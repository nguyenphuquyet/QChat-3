import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/features/miniapps_host/miniapp_exit_state.dart';
import 'package:qchat/features/miniapps_host/miniapp_file_system.dart';
import 'package:qchat/features/miniapps_host/miniapp_js_engine.dart';
import 'package:qchat/features/miniapps_host/miniapp_mdns.dart';
import 'package:qchat/features/miniapps_host/miniapp_network.dart';
import 'package:qchat/features/miniapps_host/miniapp_service_host.dart';
import 'package:qchat/features/miniapps_host/miniapp_socket.dart';
import 'package:qchat/features/miniapps_host/miniapp_tcp.dart';
import 'package:qchat/features/miniapps_host/miniapp_udp.dart';

/// One command the Dart host sent to the fake bundle.
class _Command {
  const _Command(this.name, this.payload);

  final String name;
  final Map<String, Object?> payload;
}

/// A fake `__qchatDeviceHost` that speaks the Dart host's command protocol.
///
/// It records every command and answers through [responder], so the tests never
/// need QuickJS, a platform channel or the real bundle.
class _FakeHost implements MiniAppJsEngine {
  _FakeHost({this.responder, this.protocol = 1});

  final Map<String, Object?> Function(String name, Map<String, Object?> payload)?
  responder;
  final int protocol;

  final List<_Command> commands = <_Command>[];
  final List<String> sources = <String>[];
  bool bundleEvaluated = false;
  bool closed = false;

  @override
  Future<Object?> evaluate(
    String source, {
    String filename = '<eval>',
    Duration timeout = const Duration(milliseconds: 2000),
  }) async {
    sources.add(source);
    if (source.endsWith('__qchatDeviceHost.version')) {
      bundleEvaluated = true;
      return protocol;
    }
    final match = RegExp(
      r'^__qchatDeviceHost\.command\((.*)\)$',
      dotAll: true,
    ).firstMatch(source);
    if (match == null) {
      throw StateError('Unexpected engine source: $source');
    }
    final commandJson = jsonDecode(match.group(1)!);
    if (commandJson is! String) {
      throw StateError('The command source is not a JSON string.');
    }
    final decoded = jsonDecode(commandJson);
    final map = decoded as Map<String, Object?>;
    final name = map['name']! as String;
    final rawPayload = map['payload'];
    final payload = rawPayload is Map<String, Object?>
        ? rawPayload
        : <String, Object?>{};
    commands.add(_Command(name, payload));
    final answer = responder?.call(name, payload);
    return answer ??
        <String, Object?>{
          'ok': true,
          'messages': <Object?>[],
          'nextTimer': null,
        };
  }

  @override
  Future<void> close() async {
    closed = true;
  }

  List<String> get names => commands.map((command) => command.name).toList();
}

/// A fake mDNS resolver: records start/stop and lets a test emit events.
class _FakeMdns implements MiniAppMdns {
  final List<String> starts = <String>[];
  int stops = 0;
  MiniAppMdnsSink? sink;
  MiniAppMdnsFailure? startFailure;

  @override
  Future<void> start(String serviceType, MiniAppMdnsSink sink) async {
    final failure = startFailure;
    if (failure != null) throw failure;
    starts.add(serviceType);
    this.sink = sink;
  }

  @override
  Future<void> stop() async {
    stops += 1;
    sink = null;
  }
}

class _RecordingStorage implements MiniAppStorageSink {  final Map<String, Object?> values = <String, Object?>{};
  final List<String> operations = <String>[];

  @override
  Future<void> set(String key, Object? value) async {
    values[key] = value;
    operations.add('set:$key');
  }

  @override
  Future<void> remove(String key) async {
    values.remove(key);
    operations.add('remove:$key');
  }

  @override
  Future<void> clear() async {
    values.clear();
    operations.add('clear');
  }
}

const MiniAppHostConfig _testConfig = MiniAppHostConfig(
  appId: 'com.example.hello',
  appVersion: '1.0.0',
  runtimeVersion: '1.0.0',
  baseLibraryVersion: '1.0.0',
  sessionId: 'session_1',
  route: 'pages/index/index',
  pageId: 'p1',
  theme: 'light',
  files: <String, String>{'app.json': '{}'},
  systemInfo: <String, Object?>{'platform': 'ios'},
);

class _Harness {
  _Harness({
    Map<String, Object?> Function(String, Map<String, Object?>)? responder,
    this.onPageMeta,
    this.onExitState,
    this.onLog,
    bool canClose = true,
    Map<String, Object?>? exitState,
    MiniAppNetworkClient? network,
    MiniAppSocketClient? socket,
    MiniAppTcpClient? tcp,
    MiniAppUdpClient? udp,
    MiniAppMdns? mdns,
    MiniAppFileSystem? fileSystem,
  }) : fake = _FakeHost(responder: responder) {
    config = MiniAppHostConfig(
      appId: 'com.example.hello',
      appVersion: '1.0.0',
      runtimeVersion: '1.0.0',
      baseLibraryVersion: '1.0.0',
      sessionId: 'session_1',
      route: 'pages/index/index',
      pageId: 'p1',
      theme: 'light',
      files: const <String, String>{'app.json': '{}'},
      systemInfo: const <String, Object?>{'platform': 'ios'},
      exitState: exitState,
    );
    host = MiniAppServiceHost(
      engine: fake,
      bundle: '/* fake device host bundle */',
      config: config,
      storage: storage,
      onPageMeta: onPageMeta,
      onExitState: onExitState,
      onLog: onLog,
      network: network,
      socket: socket,
      tcp: tcp,
      udp: udp,
      mdns: mdns,
      fileSystem: fileSystem,
    );
    bridge = MiniAppHostBridge(
      send: (message) async => sent.add(message),
      reportError: (code, message) => errors.add('$code: $message'),
      toast: toasts.add,
      close: canClose ? () => closes += 1 : null,
    );
  }

  final _FakeHost fake;
  final void Function(MiniAppPageMeta? meta)? onPageMeta;
  final Future<void> Function(MiniAppExitState? state)? onExitState;
  final void Function(String level, String message)? onLog;
  final _RecordingStorage storage = _RecordingStorage();
  final List<String> sent = <String>[];
  final List<String> errors = <String>[];
  final List<String> toasts = <String>[];
  int closes = 0;
  late final MiniAppHostConfig config;
  late final MiniAppServiceHost host;
  late final MiniAppHostBridge bridge;

  Map<String, Object?> message(int index) =>
      jsonDecode(sent[index]) as Map<String, Object?>;

  Future<void> dispose() => host.dispose();
}

Map<String, Object?> _envelope({
  List<Object?> messages = const <Object?>[],
  int? nextTimer,
  Map<String, Object?>? error,
}) => <String, Object?>{
  'ok': error == null,
  'messages': messages,
  'nextTimer': nextTimer,
  'error': ?error,
};

Map<String, Object?> _renderMessage({String kind = 'view.render'}) =>
    <String, Object?>{
      'kind': kind,
      'payload': <String, Object?>{
        'pageId': 'p1',
        'seq': 1,
        'update': <String, Object?>{
          'kind': 'tree',
          'tree': <String, Object?>{'type': 'element', 'tag': 'view'},
          'theme': 'light',
        },
      },
    };

Map<String, Object?> _pageMetaMessage(Object? meta) => <String, Object?>{
  'kind': 'host.pageMeta',
  'payload': <String, Object?>{'pageId': 'p1', 'meta': meta},
};

/// One `host.request` the fake bundle emits while handling `open`.
Map<String, Object?> _hostRequest(
  String id,
  String method,
  Map<String, Object?> params,
) => <String, Object?>{
  'kind': 'host.request',
  'payload': <String, Object?>{'id': id, 'method': method, 'params': params},
};

/// The decoded `respond` the Dart host sent for [id].
Map<String, Object?> _responseFor(_Harness h, String id) {
  for (final command in h.fake.commands.reversed) {
    if (command.name != 'respond') continue;
    if (command.payload['id'] != id) continue;
    return command.payload['response']! as Map<String, Object?>;
  }
  throw StateError('no respond recorded for $id');
}

/// The last `taskEvent` command for [event], or null.
Map<String, Object?>? _taskEvent(_Harness h, String event) {
  for (final command in h.fake.commands.reversed) {
    if (command.name == 'taskEvent' && command.payload['event'] == event) {
      return command.payload;
    }
  }
  return null;
}

/// The last `localServiceEvent` command for [event], or null.
Map<String, Object?>? _localServiceEvent(_Harness h, String event) {
  for (final command in h.fake.commands.reversed) {
    if (command.name == 'localServiceEvent' &&
        command.payload['event'] == event) {
      return command.payload['data'] as Map<String, Object?>?;
    }
  }
  return null;
}

/// A loopback server that answers every request with [handler].
Future<HttpServer> _serveLoopback(
  Future<void> Function(HttpRequest request) handler,
) async {
  final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
  server.listen((request) {
    handler(request).catchError((Object _) {});
  });
  return server;
}

/// Wait for queued socket events to reach the fake engine.
Future<void> _settle() =>
    Future<void>.delayed(const Duration(milliseconds: 50));

/// Wait until the host answered [id], or fail after a bounded number of ticks.
Future<Map<String, Object?>> _waitForResponse(_Harness h, String id) async {
  for (var attempt = 0; attempt < 60; attempt += 1) {
    await _settle();
    if (h.fake.commands.any(
      (command) => command.name == 'respond' && command.payload['id'] == id,
    )) {
      return _responseFor(h, id);
    }
  }
  throw StateError('no respond recorded for $id');
}

void main() {
  test('boots with the config and opens the entry page once', () async {
    final h = _Harness();
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(h.fake.bundleEvaluated, isTrue);
    expect(h.fake.names, <String>['boot', 'open']);
    final boot = h.fake.commands.first.payload;
    expect(boot['appId'], 'com.example.hello');
    expect(boot['appVersion'], '1.0.0');
    expect(boot['sessionId'], 'session_1');
    expect(boot['theme'], 'light');
    final open = h.fake.commands[1].payload;
    expect(open['route'], 'pages/index/index');
    expect(open['pageId'], 'p1');
  });

  test('start is idempotent', () async {
    final h = _Harness();
    await h.host.start(h.bridge);
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(h.fake.names, <String>['boot', 'open']);
  });

  test('forwards view.render with the host binding', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(messages: <Object?>[_renderMessage()])
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(h.sent, hasLength(1));
    final message = h.message(0);
    expect(message['v'], 1);
    expect(message['kind'], 'event');
    expect(message['appId'], 'com.example.hello');
    expect(message['sessionId'], 'session_1');
    expect(message['pageId'], 'p1');
    expect(message['event'], 'view.render');
    expect(
      (message['payload']! as Map<String, Object?>)['pageId'],
      'p1',
    );
  });

  test('forwards view.command with the host binding and payload', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'view.command',
                  'payload': <String, Object?>{
                    'commandId': 'c1',
                    'tag': 'canvas',
                    'target': 'cv',
                    'command': 'draw',
                    'params': <String, Object?>{
                      'actions': <Object?>[
                        <String, Object?>{'op': 'clear'},
                      ],
                    },
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(h.sent, hasLength(1));
    final message = h.message(0);
    expect(message['event'], 'view.command');
    final payload = message['payload']! as Map<String, Object?>;
    expect(payload['commandId'], 'c1');
    expect(payload['tag'], 'canvas');
    expect(payload['target'], 'cv');
  });

  test('routes a page event into the engine', () async {
    final h = _Harness();
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    await h.host.event(<String, Object?>{
      'handler': 'onTap',
      'type': 'tap',
      'detail': <String, Object?>{'x': 1},
      'dataset': <String, Object?>{'id': 'a'},
      'catch': true,
      'timeStamp': 1234,
    });

    final event = h.fake.commands.last;
    expect(event.name, 'event');
    expect(event.payload['handler'], 'onTap');
    expect(event.payload['type'], 'tap');
    expect(event.payload['catch'], isTrue);
    expect(event.payload['timeStamp'], 1234);
  });

  test('answers a storage write behind the page', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _renderMessage(),
                <String, Object?>{
                  'kind': 'storage.write',
                  'payload': <String, Object?>{'op': 'set', 'key': 'k', 'value': 'v'},
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(h.storage.values['k'], 'v');
    expect(h.storage.operations, <String>['set:k']);
  });

  test('shows a toast requested by wx.showToast and answers the call', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 's1',
                    'method': 'wx.showToast',
                    'params': <String, Object?>{'title': 'Saved'},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(h.toasts, <String>['Saved']);
    final respond = h.fake.commands.last;
    expect(respond.name, 'respond');
    expect(respond.payload['id'], 's1');
    expect(
      (respond.payload['response']! as Map<String, Object?>)['ok'],
      isTrue,
    );
  });

  test('rejects an unsupported host API with API_UNSUPPORTED', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 's2',
                    'method': 'wx.scanCode',
                    'params': <String, Object?>{},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final respond = h.fake.commands.last;
    expect(respond.name, 'respond');
    final response = respond.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'API_UNSUPPORTED',
    );
    expect(h.errors, isEmpty);
  });

  test('pumps a due timer back into the engine', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(nextTimer: 0)
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    await Future<void>.delayed(const Duration(milliseconds: 10));
    expect(h.fake.names, contains('timers'));
  });

  test('reports an error envelope with its real code', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              error: <String, Object?>{
                'code': 'NAVIGATION_INVALID_ROUTE',
                'message': 'pages/missing/missing is not declared.',
              },
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);

    expect(
      h.errors,
      <String>['NAVIGATION_INVALID_ROUTE: pages/missing/missing is not declared.'],
    );
    await h.dispose();
  });

  test('reports the failure code once to the launcher hook', () async {
    final failures = <String>[];
    final fake = _FakeHost(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              error: <String, Object?>{
                'code': 'RUNTIME_CRASH',
                'message': 'the page handler threw',
              },
            )
          : _envelope(),
    );
    final host = MiniAppServiceHost(
      engine: fake,
      bundle: '/* fake device host bundle */',
      config: _testConfig,
      storage: _RecordingStorage(),
      onFailure: (code, message) => failures.add(code),
    );
    final bridge = MiniAppHostBridge(
      send: (message) async {},
      reportError: (code, message) {},
      toast: (message) {},
    );

    await host.start(bridge);

    expect(failures, <String>['RUNTIME_CRASH']);
    expect(host.failed, isTrue);
    expect(host.failureCode, 'RUNTIME_CRASH');
    await host.dispose();
    // Teardown is not a failure and must not notify the hook a second time.
    expect(failures, hasLength(1));
  });

  test('rejects a bundle with another protocol', () async {
    final h = _Harness();
    final fake = _FakeHost(protocol: 2);
    final host = MiniAppServiceHost(
      engine: fake,
      bundle: '/* fake device host bundle */',
      config: _testConfig,
      storage: h.storage,
    );
    final bridge = MiniAppHostBridge(
      send: (message) async => h.sent.add(message),
      reportError: (code, message) => h.errors.add('$code: $message'),
      toast: h.toasts.add,
    );
    await host.start(bridge);

    expect(h.errors.single, startsWith('RUNTIME_CRASH:'));
    expect(fake.commands, isEmpty);
    await host.dispose();
  });

  test('dispose destroys the engine once and closes it', () async {
    final h = _Harness();
    await h.host.start(h.bridge);
    await h.dispose();
    await h.dispose();

    expect(h.fake.names.where((name) => name == 'destroy'), hasLength(1));
    expect(h.fake.closed, isTrue);
    expect(h.sent, isEmpty);
  });

  test('forwards a theme change and ignores an unknown theme', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'theme'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'view.theme',
                  'payload': <String, Object?>{'theme': 'dark'},
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    await h.host.setTheme('dark');
    expect(h.fake.commands.last.name, 'theme');
    expect(h.message(0)['event'], 'view.theme');

    final count = h.fake.commands.length;
    await h.host.setTheme('sepia');
    expect(h.fake.commands, hasLength(count));
  });

  test('forwards the page-meta snapshot the page reported', () async {
    final metas = <MiniAppPageMeta?>[];
    final h = _Harness(
      onPageMeta: metas.add,
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _pageMetaMessage(<String, Object?>{
                  'backgroundColor': '#101010',
                  'navigationBarBackgroundColor': '#202020',
                  'navigationBarTextStyle': 'white',
                  'navigationBarTitleText': 'Hello',
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(metas, hasLength(1));
    final meta = metas.single;
    expect(meta, isNotNull);
    expect(meta!.backgroundColor, '#101010');
    expect(meta.navigationBarBackgroundColor, '#202020');
    expect(meta.navigationBarTextStyle, 'white');
    expect(meta.navigationBarTitleText, 'Hello');
    expect(meta.isEmpty, isFalse);
  });

  test('page-meta drops values the device cannot draw', () async {
    final metas = <MiniAppPageMeta?>[];
    final h = _Harness(
      onPageMeta: metas.add,
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _pageMetaMessage(<String, Object?>{
                  'navigationBarTextStyle': 'grey',
                  'navigationBarTitleText': 'x' * 257,
                  'backgroundColor': '',
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    // Every value was unusable, so the host has no metadata rather than a
    // half-filled object with a guessed colour or style.
    expect(metas, <MiniAppPageMeta?>[null]);
  });

  test('a null page-meta clears the host chrome', () async {
    final metas = <MiniAppPageMeta?>[];
    final h = _Harness(
      onPageMeta: metas.add,
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _pageMetaMessage(<String, Object?>{
                  'backgroundColor': '#101010',
                }),
                _pageMetaMessage(null),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(metas, hasLength(2));
    expect(metas.first?.backgroundColor, '#101010');
    expect(metas.last, isNull);
  });

  test('closes the Mini App screen once for wx.exitMiniProgram', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 's3',
                    'method': 'wx.exitMiniProgram',
                    'params': <String, Object?>{},
                  },
                },
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 's4',
                    'method': 'wx.exitMiniProgram',
                    'params': <String, Object?>{},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();
    await _settle();

    final responses = h.fake.commands
        .where((command) => command.name == 'respond')
        .toList();
    expect(responses, hasLength(2));
    for (final command in responses) {
      final response = command.payload['response']! as Map<String, Object?>;
      expect(response['ok'], isTrue);
    }
    // A page that asks twice in one tap must not pop the route behind the app.
    expect(h.closes, 1);
  });

  test('refuses wx.exitMiniProgram when the host has no screen to close', () async {
    final h = _Harness(
      canClose: false,
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 's5',
                    'method': 'wx.exitMiniProgram',
                    'params': <String, Object?>{},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = h.fake.commands.last.payload['response']!
        as Map<String, Object?>;
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'API_UNSUPPORTED',
    );
    expect(h.closes, 0);
  });

  test('boots with the saved exit state', () async {
    final h = _Harness(
      exitState: <String, Object?>{
        'route': 'pages/index/index',
        'data': <String, Object?>{'draft': 'hello'},
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(h.fake.commands.first.payload['exitState'], <String, Object?>{
      'route': 'pages/index/index',
      'data': <String, Object?>{'draft': 'hello'},
    });
  });

  test('asks for the exit state before destroy and forwards it', () async {
    final states = <MiniAppExitState?>[];
    final h = _Harness(
      onExitState: (state) async => states.add(state),
      responder: (name, payload) => name == 'saveExitState'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.exitState',
                  'payload': <String, Object?>{
                    'route': 'pages/index/index',
                    'state': <String, Object?>{
                      'data': <String, Object?>{'draft': 'hello'},
                      'expireTimeStamp': 1700000000000,
                    },
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    await h.dispose();

    expect(h.fake.names, <String>[
      'boot',
      'open',
      'saveExitState',
      'destroy',
    ]);
    expect(states, hasLength(1));
    expect(states.single!.route, 'pages/index/index');
    expect(states.single!.data, <String, Object?>{'draft': 'hello'});
    expect(states.single!.expireTimeStamp, 1700000000000);
    expect(h.fake.closed, isTrue);
  });

  test('a page that saves nothing clears the stored exit state', () async {
    final states = <MiniAppExitState?>[];
    final h = _Harness(
      onExitState: (state) async => states.add(state),
      responder: (name, payload) => name == 'saveExitState'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.exitState',
                  'payload': <String, Object?>{
                    'route': 'pages/index/index',
                    'state': null,
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    await h.dispose();

    expect(states, <MiniAppExitState?>[null]);
  });

  test('a failed save still destroys the engine', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'saveExitState'
          ? _envelope(
              error: <String, Object?>{
                'code': 'API_INVALID_ARGUMENT',
                'message': 'expireTimeStamp must be a number.',
              },
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    await h.host.dispose();

    expect(h.fake.names, <String>[
      'boot',
      'open',
      'saveExitState',
      'destroy',
    ]);
    expect(h.fake.closed, isTrue);
    expect(h.errors, isEmpty);
  });

  test('forwards realtime log lines with the tag prefix', () async {
    final logs = <String>[];
    final h = _Harness(
      onLog: (level, message) => logs.add('$level:$message'),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'realtimeLog',
                  'payload': <String, Object?>{
                    'level': 'warn',
                    'message': 'status=500',
                    'tag': 'net',
                    'page': 'pages/index/index',
                    'filterMsg': <Object?>['boot'],
                  },
                },
                <String, Object?>{
                  'kind': 'realtimeLog',
                  'payload': <String, Object?>{
                    'level': 'info',
                    'message': 'plain',
                    'tag': null,
                    'page': '',
                    'filterMsg': <Object?>[],
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(logs, <String>['warn:[net] status=500', 'info:plain']);
  });

  test('wx.request returns the real status, headers, JSON body and cookies',
      () async {
    final server = await _serveLoopback((request) async {
      request.response
        ..statusCode = 201
        ..headers.set('content-type', 'application/json')
        ..headers.add('set-cookie', 'sid=abc')
        ..write('{"ok":true}');
      await request.response.close();
    });
    addTearDown(server.close);

    final h = _Harness(
      network: MiniAppNetworkClient(allowInsecureLoopback: true),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('s10', 'wx.request', <String, Object?>{
                  'url': 'http://127.0.0.1:${server.port}/hello',
                  'method': 'POST',
                  'data': <String, Object?>{'a': 1},
                  'timeout': 2000,
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = await _waitForResponse(h, 's10');
    expect(response['ok'], isTrue);
    final result = response['result']! as Map<String, Object?>;
    expect(result['statusCode'], 201);
    expect(result['data'], <String, Object?>{'ok': true});
    expect(
      (result['header']! as Map<String, Object?>)['content-type'],
      'application/json',
    );
    expect(result['cookies'], <String>['sid=abc']);
  });

  test('wx.request refuses plain HTTP without the loopback allowance', () async {
    final server = await _serveLoopback((request) async {
      await request.response.close();
    });
    addTearDown(server.close);

    final h = _Harness(
      // The default client is production policy: HTTPS only.
      network: MiniAppNetworkClient(),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('s11', 'wx.request', <String, Object?>{
                  'url': 'http://127.0.0.1:${server.port}/',
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = _responseFor(h, 's11');
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'NETWORK_HTTPS_REQUIRED',
    );
  });

  test('wx.request reports a timeout instead of an empty success', () async {
    final server = await _serveLoopback((request) async {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      await request.response.close();
    });
    addTearDown(server.close);

    final h = _Harness(
      network: MiniAppNetworkClient(allowInsecureLoopback: true),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('s12', 'wx.request', <String, Object?>{
                  'url': 'http://127.0.0.1:${server.port}/slow',
                  'timeout': 20,
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = _responseFor(h, 's12');
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'NETWORK_TIMEOUT',
    );
  });

  test('wx.request rejects a response over the host byte cap', () async {
    final server = await _serveLoopback((request) async {
      request.response
        ..headers.set('content-type', 'text/plain')
        ..write('x' * 128);
      await request.response.close();
    });
    addTearDown(server.close);

    final h = _Harness(
      network: MiniAppNetworkClient(
        allowInsecureLoopback: true,
        maxResponseBytes: 8,
      ),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('s13', 'wx.request', <String, Object?>{
                  'url': 'http://127.0.0.1:${server.port}/big',
                  'timeout': 2000,
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = _responseFor(h, 's13');
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'NETWORK_RESPONSE_TOO_LARGE',
    );
  });

  test('wx.connectSocket opens, sends, receives and closes through task events',
      () async {
    final received = <String>[];
    final server = await _serveLoopback((request) async {
      final ws = await WebSocketTransformer.upgrade(request);
      ws.listen((data) {
        received.add('$data');
        ws.add('echo:$data');
      });
    });
    addTearDown(server.close);

    final h = _Harness(
      socket: MiniAppSocketClient(allowInsecureLoopback: true),
      responder: (name, payload) {
        if (name == 'open') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('c1', 'wx.connectSocket', <String, Object?>{
                'url': 'ws://127.0.0.1:${server.port}/ws',
                'taskId': 'w1',
                'timeout': 2000,
              }),
            ],
          );
        }
        if (name == 'event') {
          final handler = payload['handler'];
          if (handler == 'send') {
            return _envelope(
              messages: <Object?>[
                _hostRequest('c2', 'qchat.task', <String, Object?>{
                  'taskId': 'w1',
                  'op': 'send',
                  'data': 'ping',
                }),
              ],
            );
          }
          if (handler == 'close') {
            return _envelope(
              messages: <Object?>[
                _hostRequest('c3', 'qchat.task', <String, Object?>{
                  'taskId': 'w1',
                  'op': 'close',
                  'code': 1001,
                  'reason': 'bye',
                }),
              ],
            );
          }
        }
        return _envelope();
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();
    await _settle();

    expect(_responseFor(h, 'c1')['ok'], isTrue);
    final open = _taskEvent(h, 'open');
    expect(open, isNotNull);
    expect(open!['taskId'], 'w1');

    await h.host.event(<String, Object?>{'handler': 'send', 'type': 'tap'});
    await _settle();
    expect(received, <String>['ping']);
    expect(_responseFor(h, 'c2')['ok'], isTrue);
    final message = _taskEvent(h, 'message');
    expect(message, isNotNull);
    final messageData = message!['data']! as Map<String, Object?>;
    expect(messageData['data'], 'echo:ping');
    expect(messageData['isBinary'], isFalse);

    await h.host.event(<String, Object?>{'handler': 'close', 'type': 'tap'});
    await _settle();
    expect(_responseFor(h, 'c3')['ok'], isTrue);
    final close = _taskEvent(h, 'close');
    expect(close, isNotNull);
    final closeData = close!['data']! as Map<String, Object?>;
    expect(closeData['code'], 1001);
  });

  test('wx.connectSocket refuses a non-WSS URL', () async {
    final h = _Harness(
      socket: MiniAppSocketClient(),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('c10', 'wx.connectSocket', <String, Object?>{
                  'url': 'ws://example.test/ws',
                  'taskId': 'w2',
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = _responseFor(h, 'c10');
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'NETWORK_HTTPS_REQUIRED',
    );
    expect(_taskEvent(h, 'open'), isNull);
  });

  test('wx.connectSocket reports a refused handshake instead of a fake open',
      () async {
    // A plain HTTP server that never upgrades: the WebSocket handshake fails.
    final server = await _serveLoopback((request) async {
      request.response
        ..statusCode = 200
        ..write('not a websocket');
      await request.response.close();
    });
    addTearDown(server.close);

    final h = _Harness(
      socket: MiniAppSocketClient(allowInsecureLoopback: true),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('c11', 'wx.connectSocket', <String, Object?>{
                  'url': 'ws://127.0.0.1:${server.port}/ws',
                  'taskId': 'w3',
                  'timeout': 1000,
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = _responseFor(h, 'c11');
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'API_FAILED',
    );
    expect(_taskEvent(h, 'open'), isNull);
  });

  test('qchat.task refuses an operation when the task is not running', () async {
    final h = _Harness(
      socket: MiniAppSocketClient(allowInsecureLoopback: true),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('c12', 'qchat.task', <String, Object?>{
                  'taskId': 'w9',
                  'op': 'send',
                  'data': 'x',
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = _responseFor(h, 'c12');
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'API_INVALID_ARGUMENT',
    );
  });

  test('wx.request forwards headers and chunked body events to the task',
      () async {
    final server = await _serveLoopback((request) async {
      request.response
        ..statusCode = 200
        ..headers.set('content-type', 'text/plain')
        ..headers.set('x-trace', 't');
      request.response.add(utf8.encode('hel'));
      await request.response.flush();
      await Future<void>.delayed(const Duration(milliseconds: 10));
      request.response.add(utf8.encode('lo'));
      await request.response.close();
    });
    addTearDown(server.close);

    final h = _Harness(
      network: MiniAppNetworkClient(allowInsecureLoopback: true),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('r1', 'wx.request', <String, Object?>{
                  'url': 'http://127.0.0.1:${server.port}/stream',
                  'taskId': 'r1',
                  'enableChunked': true,
                  'timeout': 2000,
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = await _waitForResponse(h, 'r1');
    expect(response['ok'], isTrue);
    expect((response['result']! as Map<String, Object?>)['data'], 'hello');

    final headers = _taskEvent(h, 'headersReceived');
    expect(headers, isNotNull);
    expect(
      ((headers!['data']! as Map<String, Object?>)['header']!
          as Map<String, Object?>)['x-trace'],
      't',
    );

    final chunks = <String>[];
    for (final command in h.fake.commands) {
      if (command.name != 'taskEvent') continue;
      if (command.payload['event'] != 'chunkReceived') continue;
      final data = command.payload['data']! as Map<String, Object?>;
      chunks.add(utf8.decode(base64Decode(data['data']! as String)));
    }
    expect(chunks.join(), 'hello');
  });

  test('qchat.task abort cancels an in-flight request and answers API_CANCELLED',
      () async {
    final server = await _serveLoopback((request) async {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      await request.response.close();
    });
    addTearDown(server.close);

    final h = _Harness(
      network: MiniAppNetworkClient(allowInsecureLoopback: true),
      responder: (name, payload) {
        if (name == 'open') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('r2', 'wx.request', <String, Object?>{
                'url': 'http://127.0.0.1:${server.port}/slow',
                'taskId': 'r2',
                'timeout': 5000,
              }),
            ],
          );
        }
        if (name == 'event' && payload['handler'] == 'abort') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('c2', 'qchat.task', <String, Object?>{
                'taskId': 'r2',
                'op': 'abort',
              }),
            ],
          );
        }
        return _envelope();
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    await h.host.event(<String, Object?>{'handler': 'abort', 'type': 'tap'});
    await _settle();

    expect(_responseFor(h, 'c2')['ok'], isTrue);
    final cancelled = _responseFor(h, 'r2');
    expect(cancelled['ok'], isFalse);
    expect(
      (cancelled['error']! as Map<String, Object?>)['code'],
      'API_CANCELLED',
    );
  });

  test('qchat.tcp connects, receives, writes and closes through task events',
      () async {
    final received = <List<int>>[];
    final server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(server.close);
    server.listen((client) {
      client.listen((data) {
        received.add(data);
        client.add(<int>[121, 111]);
      });
    });

    final h = _Harness(
      tcp: MiniAppTcpClient(),
      responder: (name, payload) {
        if (name == 'open') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('t1', 'qchat.tcp', <String, Object?>{
                'socketId': 't1',
                'op': 'connect',
                'address': '127.0.0.1',
                'port': server.port,
                'timeout': 2000,
              }),
            ],
          );
        }
        if (name == 'event') {
          if (payload['handler'] == 'write') {
            return _envelope(
              messages: <Object?>[
                _hostRequest('t2', 'qchat.tcp', <String, Object?>{
                  'socketId': 't1',
                  'op': 'write',
                  'data': base64Encode(utf8.encode('ping')),
                }),
              ],
            );
          }
          if (payload['handler'] == 'close') {
            return _envelope(
              messages: <Object?>[
                _hostRequest('t3', 'qchat.tcp', <String, Object?>{
                  'socketId': 't1',
                  'op': 'close',
                }),
              ],
            );
          }
        }
        return _envelope();
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(_responseFor(h, 't1')['ok'], isTrue);
    final connect = _taskEvent(h, 'connect');
    expect(connect, isNotNull);
    expect(connect!['taskId'], 't1');

    await h.host.event(<String, Object?>{'handler': 'write', 'type': 'tap'});
    await _settle();
    expect(received, <List<int>>[utf8.encode('ping')]);
    expect(_responseFor(h, 't2')['ok'], isTrue);
    final message = _taskEvent(h, 'message');
    expect(message, isNotNull);
    final messageData = message!['data']! as Map<String, Object?>;
    expect(base64Decode(messageData['message']! as String), utf8.encode('yo'));

    await h.host.event(<String, Object?>{'handler': 'close', 'type': 'tap'});
    await _settle();
    expect(_responseFor(h, 't3')['ok'], isTrue);
  });

  test('qchat.tcp bindWifi refuses without a native network bridge', () async {
    final server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(server.close);
    server.listen((client) => client.listen((_) {}));

    final h = _Harness(
      tcp: MiniAppTcpClient(),
      responder: (name, payload) {
        if (name == 'open') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('t1', 'qchat.tcp', <String, Object?>{
                'socketId': 't1',
                'op': 'connect',
                'address': '127.0.0.1',
                'port': server.port,
                'timeout': 2000,
              }),
            ],
          );
        }
        if (name == 'event' && payload['handler'] == 'bind') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('t2', 'qchat.tcp', <String, Object?>{
                'socketId': 't1',
                'op': 'bindWifi',
              }),
            ],
          );
        }
        return _envelope();
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();
    expect(_responseFor(h, 't1')['ok'], isTrue);

    await h.host.event(<String, Object?>{'handler': 'bind', 'type': 'tap'});
    await _settle();
    final response = _responseFor(h, 't2');
    expect(response['ok'], isFalse);
    final error = response['error']! as Map<String, Object?>;
    expect(error['code'], 'API_UNSUPPORTED');
    expect(_taskEvent(h, 'bindWifi'), isNull);
  });

  test('qchat.tcp reports a refused connection instead of a fake connect',
      () async {
    final server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
    final port = server.port;
    await server.close();

    final h = _Harness(
      tcp: MiniAppTcpClient(),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('t10', 'qchat.tcp', <String, Object?>{
                  'socketId': 't9',
                  'op': 'connect',
                  'address': '127.0.0.1',
                  'port': port,
                  'timeout': 2000,
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = await _waitForResponse(h, 't10');
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'API_FAILED',
    );
    expect(_taskEvent(h, 'connect'), isNull);
  });

  test('qchat.tcp rejects an invalid port and address', () async {
    final h = _Harness(
      tcp: MiniAppTcpClient(),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('t11', 'qchat.tcp', <String, Object?>{
                  'socketId': 't8',
                  'op': 'connect',
                  'address': '127.0.0.1',
                  'port': 70000,
                }),
                _hostRequest('t12', 'qchat.tcp', <String, Object?>{
                  'socketId': 't8',
                  'op': 'connect',
                  'address': 'http://example.test',
                  'port': 80,
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    for (final id in <String>['t11', 't12']) {
      final response = _responseFor(h, id);
      expect(response['ok'], isFalse);
      expect(
        (response['error']! as Map<String, Object?>)['code'],
        'API_INVALID_ARGUMENT',
      );
    }
  });

  test('qchat.udp binds, sends and receives datagrams on loopback', () async {
    final peer = await RawDatagramSocket.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(peer.close);
    final peerDatagrams = <String>[];
    peer.listen((event) {
      if (event != RawSocketEvent.read) return;
      Datagram? datagram;
      while ((datagram = peer.receive()) != null) {
        peerDatagrams.add(utf8.decode(datagram!.data));
        peer.send(utf8.encode('yo'), datagram.address, datagram.port);
      }
    });

    Map<String, Object?>? boundPort;
    final h = _Harness(
      udp: MiniAppUdpClient(),
      responder: (name, payload) {
        if (name == 'open') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('u1', 'qchat.udp', <String, Object?>{
                'socketId': 'p1',
                'op': 'bind',
                'address': '127.0.0.1',
                'port': 0,
              }),
            ],
          );
        }
        if (name == 'event') {
          if (payload['handler'] == 'send') {
            return _envelope(
              messages: <Object?>[
                _hostRequest('u2', 'qchat.udp', <String, Object?>{
                  'socketId': 'p1',
                  'op': 'send',
                  'message': base64Encode(utf8.encode('hi')),
                  'address': '127.0.0.1',
                  'port': peer.port,
                }),
              ],
            );
          }
          if (payload['handler'] == 'close') {
            return _envelope(
              messages: <Object?>[
                _hostRequest('u3', 'qchat.udp', <String, Object?>{
                  'socketId': 'p1',
                  'op': 'close',
                }),
              ],
            );
          }
        }
        return _envelope();
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final bind = _responseFor(h, 'u1');
    expect(bind['ok'], isTrue);
    boundPort = bind['result']! as Map<String, Object?>;
    final localPort = boundPort['port']! as int;
    expect(localPort, greaterThan(0));

    final listening = _taskEvent(h, 'listening');
    expect(listening, isNotNull);
    final listeningData = listening!['data']! as Map<String, Object?>;
    expect(listeningData['port'], localPort);

    await h.host.event(<String, Object?>{'handler': 'send', 'type': 'tap'});
    await _settle();
    expect(peerDatagrams, <String>['hi']);
    expect(_responseFor(h, 'u2')['ok'], isTrue);
    final message = _taskEvent(h, 'message');
    expect(message, isNotNull);
    final messageData = message!['data']! as Map<String, Object?>;
    expect(base64Decode(messageData['message']! as String), utf8.encode('yo'));
    final remote = messageData['remoteInfo']! as Map<String, Object?>;
    expect(remote['port'], peer.port);

    await h.host.event(<String, Object?>{'handler': 'close', 'type': 'tap'});
    await _settle();
    expect(_responseFor(h, 'u3')['ok'], isTrue);
  });

  test('qchat.udp rejects an invalid family and TTL', () async {
    final h = _Harness(
      udp: MiniAppUdpClient(),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                _hostRequest('u10', 'qchat.udp', <String, Object?>{
                  'socketId': 'p9',
                  'op': 'bind',
                  'family': 'IPv5',
                }),
                _hostRequest('u11', 'qchat.udp', <String, Object?>{
                  'socketId': 'p9',
                  'op': 'setTTL',
                  'ttl': 0,
                }),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    for (final id in <String>['u10', 'u11']) {
      final response = _responseFor(h, id);
      expect(response['ok'], isFalse);
      expect(
        (response['error']! as Map<String, Object?>)['code'],
        'API_INVALID_ARGUMENT',
      );
    }
  });

  test('local service discovery starts once, forwards events and stops',
      () async {
    final mdns = _FakeMdns();
    final h = _Harness(
      mdns: mdns,
      responder: (name, payload) {
        if (name == 'open') {
          return _envelope(
            messages: <Object?>[
              _hostRequest(
                'm1',
                'wx.startLocalServiceDiscovery',
                <String, Object?>{'serviceType': '_http._tcp'},
              ),
              _hostRequest(
                'm2',
                'wx.startLocalServiceDiscovery',
                <String, Object?>{'serviceType': '_ipp._tcp'},
              ),
            ],
          );
        }
        if (name == 'event' && payload['handler'] == 'stop') {
          return _envelope(
            messages: <Object?>[
              _hostRequest(
                'm3',
                'wx.stopLocalServiceDiscovery',
                const <String, Object?>{},
              ),
            ],
          );
        }
        return _envelope();
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(_responseFor(h, 'm1')['ok'], isTrue);
    expect(mdns.starts, <String>['_http._tcp']);

    // The second start is refused while the first search runs; the documented
    // message is the page's `fail` reason.
    final duplicate = _responseFor(h, 'm2');
    expect(duplicate['ok'], isFalse);
    final duplicateError = duplicate['error']! as Map<String, Object?>;
    expect(duplicateError['code'], 'API_INVALID_ARGUMENT');
    expect(duplicateError['message'], 'scan task already exist.');

    final sink = mdns.sink!;
    sink('found', <String, Object?>{
      'serviceType': '_http._tcp',
      'serviceName': 'Printer',
      'ip': '192.168.1.8',
      'port': 631,
    });
    sink('lost', <String, Object?>{
      'serviceType': '_http._tcp',
      'serviceName': 'Printer',
    });
    sink('resolveFail', <String, Object?>{
      'serviceType': '_http._tcp',
      'serviceName': 'Broken',
    });
    await _settle();

    expect(_localServiceEvent(h, 'found'), <String, Object?>{
      'serviceType': '_http._tcp',
      'serviceName': 'Printer',
      'ip': '192.168.1.8',
      'port': 631,
    });
    expect(_localServiceEvent(h, 'lost'), <String, Object?>{
      'serviceType': '_http._tcp',
      'serviceName': 'Printer',
    });
    expect(_localServiceEvent(h, 'resolveFail'), <String, Object?>{
      'serviceType': '_http._tcp',
      'serviceName': 'Broken',
    });

    // WeChat stops a search after 30 seconds; the stop event ends it here.
    sink('stop', const <String, Object?>{});
    await _settle();
    expect(_localServiceEvent(h, 'stop'), isEmpty);

    await h.host.event(<String, Object?>{'handler': 'stop', 'type': 'tap'});
    await _settle();
    final afterStop = _responseFor(h, 'm3');
    expect(afterStop['ok'], isFalse);
    expect(
      (afterStop['error']! as Map<String, Object?>)['message'],
      'task not found.',
    );
    expect(mdns.stops, 0);
  });

  test('local service discovery reports a refused adapter and invalid type',
      () async {
    final mdns = _FakeMdns()
      ..startFailure = const MiniAppMdnsFailure(
        'API_FAILED',
        'mDNS could not start: no multicast.',
      );
    final h = _Harness(
      mdns: mdns,
      responder: (name, payload) {
        if (name == 'open') {
          return _envelope(
            messages: <Object?>[
              _hostRequest(
                'm10',
                'wx.startLocalServiceDiscovery',
                <String, Object?>{'serviceType': '_http._tcp'},
              ),
            ],
          );
        }
        if (name == 'event' && payload['handler'] == 'invalid') {
          return _envelope(
            messages: <Object?>[
              _hostRequest(
                'm11',
                'wx.startLocalServiceDiscovery',
                const <String, Object?>{},
              ),
            ],
          );
        }
        return _envelope();
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final refused = _responseFor(h, 'm10');
    expect(refused['ok'], isFalse);
    expect(
      (refused['error']! as Map<String, Object?>)['code'],
      'API_FAILED',
    );

    // The failed start released the slot, so the invalid type is judged by the
    // host next, never by a stuck search.
    await h.host.event(<String, Object?>{'handler': 'invalid', 'type': 'tap'});
    await _settle();
    final invalid = _responseFor(h, 'm11');
    expect(invalid['ok'], isFalse);
    final invalidError = invalid['error']! as Map<String, Object?>;
    expect(invalidError['code'], 'API_INVALID_ARGUMENT');
    expect(invalidError['message'], 'serviceType is invalid.');
    expect(mdns.starts, isEmpty);
  });

  test('qchat.fs writes and reads inside the app sandbox', () async {
    final root = await Directory.systemTemp.createTemp('qchat-fs-host');
    addTearDown(() => root.delete(recursive: true));
    final files = MiniAppFileSystem(root: root.path);
    final h = _Harness(
      fileSystem: files,
      responder: (name, payload) {
        if (name == 'open') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('m1', 'qchat.fs', <String, Object?>{
                'op': 'mkdir',
                'dirPath': 'usr/docs',
                'recursive': true,
              }),
            ],
          );
        }
        if (name == 'event' && payload['handler'] == 'write') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('m2', 'qchat.fs', <String, Object?>{
                'op': 'writeFile',
                'filePath': 'usr/docs/a.txt',
                'dataBase64': base64Encode(utf8.encode('hello')),
              }),
            ],
          );
        }
        if (name == 'event' && payload['handler'] == 'read') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('m3', 'qchat.fs', <String, Object?>{
                'op': 'readFile',
                'filePath': 'usr/docs/a.txt',
              }),
              _hostRequest('m4', 'qchat.fs', <String, Object?>{
                'op': 'readFile',
                'filePath': 'usr/missing.txt',
              }),
            ],
          );
        }
        if (name == 'event' && payload['handler'] == 'escape') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('m5', 'qchat.fs', <String, Object?>{
                'op': 'readFile',
                'filePath': '../outside.txt',
              }),
              _hostRequest('m6', 'qchat.fs', <String, Object?>{
                'op': 'openDocument',
                'filePath': 'usr/docs/a.txt',
              }),
            ],
          );
        }
        return _envelope();
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    expect(_responseFor(h, 'm1')['ok'], isTrue);
    expect(Directory('${root.path}/usr/docs').existsSync(), isTrue);

    await h.host.event(<String, Object?>{'handler': 'write', 'type': 'tap'});
    await _settle();
    expect(_responseFor(h, 'm2')['ok'], isTrue);
    expect(File('${root.path}/usr/docs/a.txt').readAsStringSync(), 'hello');

    await h.host.event(<String, Object?>{'handler': 'read', 'type': 'tap'});
    await _settle();
    final read = _responseFor(h, 'm3');
    expect(read['ok'], isTrue);
    expect(
      (read['result']! as Map<String, Object?>)['dataBase64'],
      base64Encode(utf8.encode('hello')),
    );
    final missing = _responseFor(h, 'm4');
    expect(missing['ok'], isFalse);
    expect(
      (missing['error']! as Map<String, Object?>)['code'],
      'API_FAILED',
    );

    await h.host.event(<String, Object?>{'handler': 'escape', 'type': 'tap'});
    await _settle();
    final escape = _responseFor(h, 'm5');
    expect(escape['ok'], isFalse);
    expect(
      (escape['error']! as Map<String, Object?>)['code'],
      'API_INVALID_ARGUMENT',
    );
    final viewer = _responseFor(h, 'm6');
    expect(viewer['ok'], isFalse);
    expect(
      (viewer['error']! as Map<String, Object?>)['code'],
      'API_UNSUPPORTED',
    );

    // The session teardown closes the descriptors the manager left open.
    final opened = await files.handle(<String, Object?>{
      'op': 'open',
      'filePath': 'usr/docs/a.txt',
      'flag': 'r',
    });
    expect(opened['fd'], isA<int>());
    await h.dispose();
  });

  test('qchat.fs is unsupported when the host has no sandbox', () async {
    final h = _Harness(
      responder: (name, payload) {
        if (name == 'open') {
          return _envelope(
            messages: <Object?>[
              _hostRequest('m1', 'qchat.fs', <String, Object?>{
                'op': 'readFile',
                'filePath': 'usr/a.txt',
              }),
            ],
          );
        }
        return _envelope();
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);
    await _settle();

    final response = _responseFor(h, 'm1');
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'API_UNSUPPORTED',
    );
  });
}
