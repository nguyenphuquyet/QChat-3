import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/features/miniapps_host/miniapp_js_engine.dart';
import 'package:qchat/features/miniapps_host/miniapp_service_host.dart';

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

class _RecordingStorage implements MiniAppStorageSink {
  final Map<String, Object?> values = <String, Object?>{};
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

class _RecordingFiles implements MiniAppFileSink {
  final Map<String, Object?> entries = <String, Object?>{};
  final List<String> operations = <String>[];

  @override
  Future<void> apply(List<MiniAppFileOp> ops) async {
    for (final op in ops) {
      if (op.removed) {
        entries.remove(op.path);
        operations.add('remove:${op.path}');
      } else {
        entries[op.path] = op.entry;
        operations.add('set:${op.path}');
      }
    }
  }
}

class _Harness {
  _Harness({
    Map<String, Object?> Function(String, Map<String, Object?>)? responder,
    this.onPageMeta,
    this.actions,
    Future<String?> Function()? readUserAgent,
    MiniAppHostConfig config = _defaultConfig,
  }) : fake = _FakeHost(responder: responder),
       _config = config {
    host = MiniAppServiceHost(
      engine: fake,
      bundle: '/* fake device host bundle */',
      config: _config,
      storage: storage,
      files: files,
      actions: actions,
      onPageMeta: onPageMeta,
    );
    bridge = MiniAppHostBridge(
      send: (message) async => sent.add(message),
      reportError: (code, message) => errors.add('$code: $message'),
      toast: toasts.add,
      showLoading: (title, mask) => loading.add('$title|$mask'),
      hideLoading: () => loading.add('hide'),
      readUserAgent: readUserAgent,
    );
  }

  final _FakeHost fake;
  final MiniAppHostConfig _config;
  final void Function(MiniAppPageMeta? meta)? onPageMeta;
  final MiniAppHostActions? actions;
  final List<String> loading = <String>[];
  final _RecordingStorage storage = _RecordingStorage();
  final _RecordingFiles files = _RecordingFiles();
  final List<String> sent = <String>[];
  final List<String> errors = <String>[];
  final List<String> toasts = <String>[];
  late final MiniAppServiceHost host;
  late final MiniAppHostBridge bridge;

  static const MiniAppHostConfig _defaultConfig = MiniAppHostConfig(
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

void main() {
  test('boots with the config and opens the entry page once', () async {
    final h = _Harness();
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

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

  test('boot carries the authorization state measured by the platform', () async {
    const setting = <String, Object?>{
      'albumAuthorized': 'authorized',
      'bluetoothAuthorized': 'denied',
      'cameraAuthorized': 'not determined',
      'locationAuthorized': 'authorized',
      'microphoneAuthorized': 'denied',
      'notificationAuthorized': 'authorized',
      'locationReducedAccuracy': true,
      'locationAccuracy': 'reduced',
    };
    final h = _Harness(
      config: const MiniAppHostConfig(
        appId: 'com.example.hello',
        appVersion: '1.0.0',
        runtimeVersion: '1.0.0',
        baseLibraryVersion: '1.0.0',
        sessionId: 'session_1',
        route: 'pages/index/index',
        pageId: 'p1',
        theme: 'light',
        files: <String, String>{'app.json': '{}'},
        appAuthorizeSetting: setting,
      ),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final boot = h.fake.commands.first.payload;
    expect(boot['appAuthorizeSetting'], setting);

    final plain = _Harness();
    await plain.host.start(plain.bridge);
    addTearDown(plain.dispose);
    expect(plain.fake.commands.first.payload.containsKey('appAuthorizeSetting'), isFalse);
  });

  test('boot carries the device switches measured by the platform', () async {
    const setting = <String, Object?>{
      'bluetoothEnabled': false,
      'locationEnabled': true,
      'wifiEnabled': true,
      'deviceOrientation': 'landscape',
    };
    final h = _Harness(
      config: const MiniAppHostConfig(
        appId: 'com.example.hello',
        appVersion: '1.0.0',
        runtimeVersion: '1.0.0',
        baseLibraryVersion: '1.0.0',
        sessionId: 'session_1',
        route: 'pages/index/index',
        pageId: 'p1',
        theme: 'light',
        files: <String, String>{'app.json': '{}'},
        systemSetting: setting,
      ),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    expect(h.fake.commands.first.payload['systemSetting'], setting);
  });

  test('start is idempotent', () async {
    final h = _Harness();
    await h.host.start(h.bridge);
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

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

    expect(h.storage.values['k'], 'v');
    expect(h.storage.operations, <String>['set:k']);
  });

  test('boot carries the persisted file tree to the engine', () async {
    final h = _Harness(
      config: const MiniAppHostConfig(
        appId: 'com.example.hello',
        appVersion: '1.0.0',
        runtimeVersion: '1.0.0',
        baseLibraryVersion: '1.0.0',
        sessionId: 'session_1',
        route: 'pages/index/index',
        pageId: 'p1',
        theme: 'light',
        files: <String, String>{'app.json': '{}'},
        fileSystem: <String, Object?>{
          '/': <String, Object?>{'type': 'dir', 'mtime': 1, 'atime': 1},
        },
      ),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final boot = h.fake.commands.first.payload;
    expect(boot['fileSystem'], <String, Object?>{
      '/': <String, Object?>{'type': 'dir', 'mtime': 1, 'atime': 1},
    });
  });

  test('answers a file write behind the page', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'fs.write',
                  'payload': <String, Object?>{
                    'ops': <Object?>[
                      <String, Object?>{
                        'op': 'set',
                        'path': '/notes.txt',
                        'entry': <String, Object?>{
                          'type': 'file',
                          'data': 'aGk=',
                          'size': 2,
                        },
                      },
                      <String, Object?>{'op': 'remove', 'path': '/old.txt'},
                    ],
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    expect(h.files.operations, <String>['set:/notes.txt', 'remove:/old.txt']);
    expect(h.files.entries['/notes.txt'], <String, Object?>{
      'type': 'file',
      'data': 'aGk=',
      'size': 2,
    });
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
                    'method': 'wx.request',
                    'params': <String, Object?>{'url': 'https://example.test'},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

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

  test('wx.showLoading and hideLoading drive the host HUD', () async {
    Map<String, Object?> request(String id, String method, Map<String, Object?> params) =>
        <String, Object?>{
          'kind': 'host.request',
          'payload': <String, Object?>{
            'id': id,
            'method': method,
            'params': params,
          },
        };

    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                request('l1', 'wx.showLoading', <String, Object?>{
                  'title': 'Loading',
                  'mask': true,
                }),
                request('l2', 'wx.showLoading', <String, Object?>{'title': '  '}),
                request('l3', 'wx.hideLoading', <String, Object?>{}),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    expect(h.loading, <String>['Loading|true', 'hide']);

    final responses = h.fake.commands
        .where((command) => command.name == 'respond')
        .map((command) => command.payload['response']! as Map<String, Object?>)
        .toList();
    expect(responses, hasLength(3));
    expect(responses[0]['ok'], isTrue);
    expect(responses[1]['ok'], isFalse);
    expect(
      (responses[1]['error']! as Map<String, Object?>)['code'],
      'API_INVALID_ARGUMENT',
    );
    expect(responses[2]['ok'], isTrue);
  });

  test('navigation-bar and background chrome fail honestly on the device host', () async {
    final methods = <String>[
      'wx.setNavigationBarColor',
      'wx.setNavigationBarTitle',
      'wx.showNavigationBarLoading',
      'wx.hideNavigationBarLoading',
      'wx.setBackgroundColor',
      'wx.setBackgroundTextStyle',
    ];
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                for (var i = 0; i < methods.length; i += 1)
                  <String, Object?>{
                    'kind': 'host.request',
                    'payload': <String, Object?>{
                      'id': 'n$i',
                      'method': methods[i],
                      'params': <String, Object?>{},
                    },
                  },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final responses = h.fake.commands
        .where((command) => command.name == 'respond')
        .map((command) => command.payload['response']! as Map<String, Object?>)
        .toList();
    expect(responses, hasLength(methods.length));
    for (final response in responses) {
      expect(response['ok'], isFalse);
      final error = response['error']! as Map<String, Object?>;
      expect(error['code'], 'API_UNSUPPORTED');
      expect(error['message'], contains('without a navigation bar'));
    }
  });

  test('wx.getRendererUserAgent answers the real WebView user agent', () async {
    Map<String, Object?> envelopeFor(String id) => _envelope(
      messages: <Object?>[
        <String, Object?>{
          'kind': 'host.request',
          'payload': <String, Object?>{
            'id': id,
            'method': 'wx.getRendererUserAgent',
            'params': <String, Object?>{},
          },
        },
      ],
    );

    var opened = 0;
    final h = _Harness(
      readUserAgent: () async => 'Mozilla/5.0 (Linux; Android 14) QChat',
      responder: (name, payload) {
        if (name != 'open') return _envelope();
        opened += 1;
        expect(opened, 1);
        return envelopeFor('u1');
      },
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isTrue);
    expect(response['result'], <String, Object?>{
      'userAgent': 'Mozilla/5.0 (Linux; Android 14) QChat',
    });
  });

  test('wx.getRendererUserAgent fails when the platform cannot read a UA', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'u2',
                    'method': 'wx.getRendererUserAgent',
                    'params': <String, Object?>{},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isFalse);
    expect((response['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');
  });

  test('wx.openAppAuthorizeSetting opens the platform settings page', () async {
    var calls = 0;
    final h = _Harness(
      actions: MiniAppHostActions(
        openAppAuthorizeSetting: () async {
          calls += 1;
          return true;
        },
      ),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'a1',
                    'method': 'wx.openAppAuthorizeSetting',
                    'params': <String, Object?>{},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    expect(calls, 1);
    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isTrue);
  });

  test('wx.openSystemBluetoothSetting fails when the platform has no page', () async {
    final h = _Harness(
      actions: MiniAppHostActions(openSystemBluetoothSetting: () async => false),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'b1',
                    'method': 'wx.openSystemBluetoothSetting',
                    'params': <String, Object?>{},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isFalse);
    expect((response['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');
  });

  test('wx.openAppAuthorizeSetting without a host action is API_UNSUPPORTED', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'a2',
                    'method': 'wx.openAppAuthorizeSetting',
                    'params': <String, Object?>{},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isFalse);
    expect((response['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');
  });

  test('wx.makePhoneCall opens the dialer with the requested number', () async {
    final dialled = <String>[];
    Map<String, Object?> request(String id, String method, Map<String, Object?> params) =>
        <String, Object?>{
          'kind': 'host.request',
          'payload': <String, Object?>{'id': id, 'method': method, 'params': params},
        };
    final h = _Harness(
      actions: MiniAppHostActions(
        makePhoneCall: (phoneNumber) async {
          dialled.add(phoneNumber);
          return true;
        },
        sendSms: (phoneNumber, content) async {
          dialled.add('$phoneNumber|${content ?? ''}');
          return true;
        },
      ),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                request('p1', 'wx.makePhoneCall', <String, Object?>{
                  'phoneNumber': '  +84 912 345 678  ',
                }),
                request('s1', 'wx.sendSms', <String, Object?>{
                  'phoneNumber': '1000',
                  'content': 'Hello',
                }),
                request('s2', 'wx.sendSms', <String, Object?>{'phoneNumber': '1000'}),
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    expect(dialled, <String>['+84 912 345 678', '1000|Hello', '1000|']);
    final answers = h.fake.commands
        .where((command) => command.payload.containsKey('response'))
        .map((command) => command.payload['response']! as Map<String, Object?>)
        .toList();
    expect(answers, hasLength(3));
    expect(answers.every((answer) => answer['ok'] == true), isTrue);
  });

  test('wx.makePhoneCall and wx.sendSms fail when the platform cannot open them', () async {
    Map<String, Object?> request(String id, String method) => <String, Object?>{
      'kind': 'host.request',
      'payload': <String, Object?>{
        'id': id,
        'method': method,
        'params': <String, Object?>{'phoneNumber': '1000'},
      },
    };

    final unsupported = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                request('p2', 'wx.makePhoneCall'),
                request('s3', 'wx.sendSms'),
              ],
            )
          : _envelope(),
    );
    await unsupported.host.start(unsupported.bridge);
    addTearDown(unsupported.dispose);

    final rejected = unsupported.fake.commands
        .where((command) => command.payload.containsKey('response'))
        .map((command) => command.payload['response']! as Map<String, Object?>)
        .toList();
    expect(rejected, hasLength(2));
    for (final answer in rejected) {
      expect(answer['ok'], isFalse);
      expect((answer['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');
    }

    final refused = _Harness(
      actions: MiniAppHostActions(
        makePhoneCall: (_) async => false,
        sendSms: (_, _) async => false,
      ),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                request('p3', 'wx.makePhoneCall'),
                request('s4', 'wx.sendSms'),
              ],
            )
          : _envelope(),
    );
    await refused.host.start(refused.bridge);
    addTearDown(refused.dispose);

    final answers = refused.fake.commands
        .where((command) => command.payload.containsKey('response'))
        .map((command) => command.payload['response']! as Map<String, Object?>)
        .toList();
    expect(answers, hasLength(2));
    for (final answer in answers) {
      expect(answer['ok'], isFalse);
      expect((answer['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');
    }
  });

  test('wx.makePhoneCall rejects a missing phone number', () async {
    final h = _Harness(
      actions: MiniAppHostActions(makePhoneCall: (_) async => true),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'p4',
                    'method': 'wx.makePhoneCall',
                    'params': <String, Object?>{'phoneNumber': '  '},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isFalse);
    expect((response['error']! as Map<String, Object?>)['code'], 'API_INVALID_ARGUMENT');
  });

  test('wx.getNetworkType answers the platform connection type', () async {
    final h = _Harness(
      actions: MiniAppHostActions(networkType: () async => 'wifi'),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'n1',
                    'method': 'wx.getNetworkType',
                    'params': <String, Object?>{},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isTrue);
    expect(response['result'], <String, Object?>{'networkType': 'wifi'});
  });

  test('wx.getNetworkType fails when the host cannot measure the connection', () async {
    for (final action in <Future<String?> Function()?>[
      null,
      () async => null,
      () async => '  ',
    ]) {
      final h = _Harness(
        actions: MiniAppHostActions(networkType: action),
        responder: (name, payload) => name == 'open'
            ? _envelope(
                messages: <Object?>[
                  <String, Object?>{
                    'kind': 'host.request',
                    'payload': <String, Object?>{
                      'id': 'n2',
                      'method': 'wx.getNetworkType',
                      'params': <String, Object?>{},
                    },
                  },
                ],
              )
            : _envelope(),
      );
      await h.host.start(h.bridge);
      addTearDown(h.dispose);

      final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
      expect(response['ok'], isFalse);
      expect((response['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');
    }
  });

  test('wx.setKeepScreenOn forwards the flag and fails when refused', () async {
    Future<_Harness> run(Future<bool> Function(bool) action) async {
      final h = _Harness(
        actions: MiniAppHostActions(setKeepScreenOn: action),
        responder: (name, payload) => name == 'open'
            ? _envelope(
                messages: <Object?>[
                  <String, Object?>{
                    'kind': 'host.request',
                    'payload': <String, Object?>{
                      'id': 'k1',
                      'method': 'wx.setKeepScreenOn',
                      'params': <String, Object?>{'keepScreenOn': true},
                    },
                  },
                ],
              )
            : _envelope(),
      );
      await h.host.start(h.bridge);
      addTearDown(h.dispose);
      return h;
    }

    final requested = <bool>[];
    final ok = await run((value) async {
      requested.add(value);
      return true;
    });
    expect(requested, <bool>[true]);
    final okResponse = ok.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(okResponse['ok'], isTrue);

    final refused = await run((_) async => false);
    final refusedResponse =
        refused.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(refusedResponse['ok'], isFalse);
    expect((refusedResponse['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');
  });

  test('wx.getScreenBrightness answers the window value or fails', () async {
    Future<_Harness> run(Future<double?> Function() action) async {
      final h = _Harness(
        actions: MiniAppHostActions(getScreenBrightness: action),
        responder: (name, payload) => name == 'open'
            ? _envelope(
                messages: <Object?>[
                  <String, Object?>{
                    'kind': 'host.request',
                    'payload': <String, Object?>{
                      'id': 'b1',
                      'method': 'wx.getScreenBrightness',
                      'params': <String, Object?>{},
                    },
                  },
                ],
              )
            : _envelope(),
      );
      await h.host.start(h.bridge);
      addTearDown(h.dispose);
      return h;
    }

    final ok = await run(() async => 0.42);
    final okResponse = ok.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(okResponse['ok'], isTrue);
    expect(okResponse['result'], <String, Object?>{'value': 0.42});

    for (final action in <Future<double?> Function()?>[
      null,
      () async => null,
      () async => -0.1,
      () async => 1.5,
    ]) {
      final refused = await run(action ?? () async => null);
      final response = refused.fake.commands.last.payload['response']! as Map<String, Object?>;
      expect(response['ok'], isFalse);
      expect((response['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');
    }
  });

  test('wx.setScreenBrightness forwards the value and rejects an invalid one', () async {
    Future<_Harness> run(Object? value, Future<bool> Function(double) action) async {
      final h = _Harness(
        actions: MiniAppHostActions(setScreenBrightness: action),
        responder: (name, payload) => name == 'open'
            ? _envelope(
                messages: <Object?>[
                  <String, Object?>{
                    'kind': 'host.request',
                    'payload': <String, Object?>{
                      'id': 'b2',
                      'method': 'wx.setScreenBrightness',
                      'params': <String, Object?>{'value': value},
                    },
                  },
                ],
              )
            : _envelope(),
      );
      await h.host.start(h.bridge);
      addTearDown(h.dispose);
      return h;
    }

    final values = <double>[];
    final ok = await run(0.3, (value) async {
      values.add(value);
      return true;
    });
    expect(values, <double>[0.3]);
    final okResponse = ok.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(okResponse['ok'], isTrue);

    final refused = await run(0.8, (_) async => false);
    final refusedResponse =
        refused.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(refusedResponse['ok'], isFalse);
    expect((refusedResponse['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');

    final invalid = await run(1.5, (_) async => true);
    final invalidResponse =
        invalid.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(invalidResponse['ok'], isFalse);
    expect((invalidResponse['error']! as Map<String, Object?>)['code'], 'API_INVALID_ARGUMENT');
  });

  test('wx.exitMiniProgram answers the call before closing the session', () async {
    var exited = 0;
    final h = _Harness(
      actions: MiniAppHostActions(exitMiniProgram: () => exited += 1),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'x1',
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

    expect(exited, 1);
    final respond = h.fake.commands.last;
    expect(respond.name, 'respond');
    final response = respond.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isTrue);
  });

  test('wx.exitMiniProgram without a host action is API_UNSUPPORTED', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'x2',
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

    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isFalse);
    expect((response['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');
  });

  test('wx.restartMiniProgram restarts at the requested path', () async {
    final paths = <String>[];
    final h = _Harness(
      actions: MiniAppHostActions(
        restartMiniProgram: (path) {
          paths.add(path);
          return true;
        },
      ),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'r1',
                    'method': 'wx.restartMiniProgram',
                    'params': <String, Object?>{'path': '/pages/about/about?x=1'},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    expect(paths, <String>['/pages/about/about?x=1']);
    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isTrue);
  });

  test('wx.restartMiniProgram refuses an undeclared path', () async {
    final h = _Harness(
      actions: MiniAppHostActions(restartMiniProgram: (_) => false),
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'r2',
                    'method': 'wx.restartMiniProgram',
                    'params': <String, Object?>{'path': '/pages/missing/missing'},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isFalse);
    expect(
      (response['error']! as Map<String, Object?>)['code'],
      'API_INVALID_ARGUMENT',
    );
  });

  test('wx.restartMiniProgram without a host action is API_UNSUPPORTED', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(
              messages: <Object?>[
                <String, Object?>{
                  'kind': 'host.request',
                  'payload': <String, Object?>{
                    'id': 'r3',
                    'method': 'wx.restartMiniProgram',
                    'params': <String, Object?>{'path': '/pages/about/about'},
                  },
                },
              ],
            )
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

    final response = h.fake.commands.last.payload['response']! as Map<String, Object?>;
    expect(response['ok'], isFalse);
    expect((response['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');
  });

  test('wx.showModal opens the host dialog and answers confirm/cancel', () async {
    final requests = <MiniAppModalRequest>[];
    final answers = <MiniAppModalResult?>[
      const MiniAppModalResult(confirm: true, cancel: false, content: 'typed'),
      const MiniAppModalResult(confirm: false, cancel: true),
      null,
    ];
    var index = 0;

    var opened = 0;
    final h = _Harness(
      actions: MiniAppHostActions(
        showModal: (request) async {
          requests.add(request);
          return answers[index++];
        },
      ),
      responder: (name, payload) {
        if (name != 'open') return _envelope();
        opened += 1;
        expect(opened, 1);
        return _envelope(
          messages: <Object?>[
            <String, Object?>{
              'kind': 'host.request',
              'payload': <String, Object?>{
                'id': 'm1',
                'method': 'wx.showModal',
                'params': <String, Object?>{
                  'title': 'Rename',
                  'content': 'Old',
                  'confirmText': 'Save',
                  'cancelText': 'Back',
                  'editable': true,
                  'placeholderText': 'New name',
                },
              },
            },
            <String, Object?>{
              'kind': 'host.request',
              'payload': <String, Object?>{
                'id': 'm2',
                'method': 'wx.showModal',
                'params': <String, Object?>{'content': 'Delete?'},
              },
            },
            <String, Object?>{
              'kind': 'host.request',
              'payload': <String, Object?>{
                'id': 'm3',
                'method': 'wx.showModal',
                'params': <String, Object?>{'title': 'Unavailable'},
              },
            },
          ],
        );
      },
    );
    await h.host.start(h.bridge);

    expect(requests, hasLength(3));
    final first = requests[0];
    expect(first.title, 'Rename');
    expect(first.content, 'Old');
    expect(first.confirmText, 'Save');
    expect(first.cancelText, 'Back');
    expect(first.showCancel, isTrue);
    expect(first.editable, isTrue);
    expect(first.placeholderText, 'New name');

    final responses = h.fake.commands
        .where((command) => command.name == 'respond')
        .map((command) => command.payload['response']! as Map<String, Object?>)
        .toList();
    expect(responses, hasLength(3));
    expect(responses[0]['ok'], isTrue);
    expect(responses[0]['result'], <String, Object?>{
      'confirm': true,
      'cancel': false,
      'content': 'typed',
    });

    expect(requests[1].title, '');
    expect(requests[1].content, 'Delete?');
    expect(responses[1]['result'], <String, Object?>{'confirm': false, 'cancel': true});

    expect(responses[2]['ok'], isFalse);
    expect((responses[2]['error']! as Map<String, Object?>)['code'], 'API_UNSUPPORTED');

    addTearDown(h.dispose);
  });

  test('wx.showActionSheet answers tapIndex and rejects a cancelled sheet', () async {
    final asked = <MiniAppActionSheetRequest>[];
    final answers = <int?>[2, null];
    var index = 0;

    Map<String, Object?> request(String id) => <String, Object?>{
      'kind': 'host.request',
      'payload': <String, Object?>{
        'id': id,
        'method': 'wx.showActionSheet',
        'params': <String, Object?>{
          'itemList': <String>['Copy', 'Share', 'Delete'],
          'alertText': 'Choose one',
        },
      },
    };

    final h = _Harness(
      actions: MiniAppHostActions(
        showActionSheet: (sheet) async {
          asked.add(sheet);
          return answers[index++];
        },
      ),
      responder: (name, payload) => name == 'open'
          ? _envelope(messages: <Object?>[request('a1'), request('a2')])
          : _envelope(),
    );
    await h.host.start(h.bridge);

    expect(asked, hasLength(2));
    expect(asked[0].itemList, <String>['Copy', 'Share', 'Delete']);
    expect(asked[0].alertText, 'Choose one');

    final responses = h.fake.commands
        .where((command) => command.name == 'respond')
        .map((command) => command.payload['response']! as Map<String, Object?>)
        .toList();
    expect(responses, hasLength(2));
    expect(responses[0]['ok'], isTrue);
    expect(responses[0]['result'], <String, Object?>{'tapIndex': 2});
    expect(responses[1]['ok'], isFalse);
    expect((responses[1]['error']! as Map<String, Object?>)['code'], 'API_CANCELLED');

    addTearDown(h.dispose);
  });

  test('clipboard, vibration and performance reach the host actions', () async {
    final written = <String>[];
    final vibrations = <bool>[];
    final metrics = <String>[];
    var clipboard = 'copied';
    final calls = <String>['setClipboardData', 'getClipboardData', 'vibrateShort', 'vibrateLong', 'reportPerformance'];

    Map<String, Object?> envelope() => _envelope(
      messages: <Object?>[
        for (var i = 0; i < calls.length; i += 1)
          <String, Object?>{
            'kind': 'host.request',
            'payload': <String, Object?>{
              'id': 'c$i',
              'method': 'wx.${calls[i]}',
              'params': switch (calls[i]) {
                'setClipboardData' => <String, Object?>{'data': 'hello'},
                'vibrateShort' => <String, Object?>{'type': 'light'},
                'reportPerformance' => <String, Object?>{
                  'id': 'fcp',
                  'value': 120,
                  'dimensions': <String, Object?>{'page': 'index'},
                },
                _ => <String, Object?>{},
              },
            },
          },
      ],
    );

    final h = _Harness(
      actions: MiniAppHostActions(
        setClipboard: (data) async {
          written.add(data);
          clipboard = data;
        },
        getClipboard: () async => clipboard,
        vibrate: vibrations.add,
        reportPerformance: (id, value, dimensions) {
          metrics.add('$id:$value:${dimensions?['page']}');
        },
      ),
      responder: (name, payload) => name == 'open' ? envelope() : _envelope(),
    );
    await h.host.start(h.bridge);

    expect(written, <String>['hello']);
    expect(vibrations, <bool>[false, true]);
    expect(metrics, <String>['fcp:120.0:index']);

    final responses = h.fake.commands
        .where((command) => command.name == 'respond')
        .map((command) => command.payload['response']! as Map<String, Object?>)
        .toList();
    expect(responses.every((response) => response['ok'] == true), isTrue);
    expect(
      responses[1]['result'],
      <String, Object?>{'data': 'hello'},
    );

    addTearDown(h.dispose);
  });

  test('pumps a due timer back into the engine', () async {
    final h = _Harness(
      responder: (name, payload) => name == 'open'
          ? _envelope(nextTimer: 0)
          : _envelope(),
    );
    await h.host.start(h.bridge);
    addTearDown(h.dispose);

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
      config: _Harness._defaultConfig,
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
      config: _Harness._defaultConfig,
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

    await h.host.setTheme('dark');
    expect(h.fake.commands.last.name, 'theme');
    expect(h.message(0)['event'], 'view.theme');

    final count = h.fake.commands.length;
    await h.host.setTheme('sepia');
    expect(h.fake.commands, hasLength(count));
  });

  test('forwards a connectivity change and ignores an empty or closed session', () async {
    final h = _Harness();
    await h.host.start(h.bridge);

    await h.host.networkStatusChanged(true, 'wifi');
    expect(h.fake.commands.last.name, 'networkStatus');
    expect(h.fake.commands.last.payload, <String, Object?>{
      'isConnected': true,
      'networkType': 'wifi',
    });

    final count = h.fake.commands.length;
    await h.host.networkStatusChanged(false, '   ');
    expect(h.fake.commands, hasLength(count), reason: 'an empty type is never forwarded');

    await h.dispose();
    final closedCount = h.fake.commands.length;
    await h.host.networkStatusChanged(false, 'none');
    expect(h.fake.commands, hasLength(closedCount), reason: 'a closed session drops the event');
  });

  test('forwards the keyboard height and ignores invalid or closed sessions', () async {
    final h = _Harness();
    await h.host.start(h.bridge);

    await h.host.keyboardHeightChanged(312.5);
    expect(h.fake.commands.last.name, 'keyboardHeight');
    expect(h.fake.commands.last.payload, <String, Object?>{'height': 312.5});

    final count = h.fake.commands.length;
    await h.host.keyboardHeightChanged(-1);
    await h.host.keyboardHeightChanged(double.nan);
    await h.host.keyboardHeightChanged(double.infinity);
    expect(h.fake.commands, hasLength(count), reason: 'an invalid height is never forwarded');

    await h.dispose();
    final closedCount = h.fake.commands.length;
    await h.host.keyboardHeightChanged(0);
    expect(h.fake.commands, hasLength(closedCount), reason: 'a closed session drops the event');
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

    expect(metas, hasLength(2));
    expect(metas.first?.backgroundColor, '#101010');
    expect(metas.last, isNull);
  });
}
