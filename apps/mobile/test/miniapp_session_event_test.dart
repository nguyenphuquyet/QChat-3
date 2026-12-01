import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/features/miniapps_host/miniapp_js_engine.dart';
import 'package:qchat/features/miniapps_host/miniapp_launcher.dart';
import 'package:qchat/features/miniapps_host/miniapp_service_host.dart';

/// One command the Dart host sent to the fake bundle.
class _Command {
  const _Command(this.name, this.payload);

  final String name;
  final Map<String, Object?> payload;
}

/// A fake `__qchatDeviceHost` that speaks the Dart host's command protocol.
///
/// The session screen is the only caller of [routeSessionEvent] in the app, and
/// it cannot be built in a test (the engine is a native plugin and the page is a
/// platform view). This fake lets the test prove the event routing without
/// either.
class _FakeHost implements MiniAppJsEngine {
  final List<_Command> commands = <_Command>[];
  bool closed = false;

  @override
  Future<Object?> evaluate(
    String source, {
    String filename = '<eval>',
    Duration timeout = const Duration(milliseconds: 2000),
  }) async {
    if (source.endsWith('__qchatDeviceHost.version')) return 1;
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
    final decoded = jsonDecode(commandJson) as Map<String, Object?>;
    final name = decoded['name']! as String;
    final raw = decoded['payload'];
    commands.add(
      _Command(name, raw is Map<String, Object?> ? raw : <String, Object?>{}),
    );
    return <String, Object?>{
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

  Map<String, Object?> lastPayload(String name) =>
      commands.lastWhere((command) => command.name == name).payload;
}

class _RecordingStorage implements MiniAppStorageSink {
  @override
  Future<void> set(String key, Object? value) async {}

  @override
  Future<void> remove(String key) async {}

  @override
  Future<void> clear() async {}
}

class _Harness {
  _Harness() {
    host = MiniAppServiceHost(
      engine: fake,
      bundle: '/* fake device host bundle */',
      config: const MiniAppHostConfig(
        appId: 'qchat.demo',
        appVersion: '0.0.0',
        runtimeVersion: '1.0.0',
        baseLibraryVersion: '1.0.0',
        sessionId: 'session_1',
        route: 'pages/home/home',
        pageId: 'p1',
        theme: 'light',
        files: <String, String>{'app.json': '{}'},
        systemInfo: <String, Object?>{'platform': 'android'},
      ),
      storage: _RecordingStorage(),
    );
    bridge = MiniAppHostBridge(
      send: (message) async {},
      reportError: (code, message) => errors.add('$code: $message'),
      toast: (_) {},
    );
  }

  final _FakeHost fake = _FakeHost();
  final List<String> errors = <String>[];
  late final MiniAppServiceHost host;
  late final MiniAppHostBridge bridge;
}

void main() {
  test('a page tap reaches the page handler', () async {
    final harness = _Harness();
    await harness.host.start(harness.bridge);
    expect(harness.fake.names, <String>['boot', 'open']);

    final failures = <String>[];
    await routeSessionEvent(
      harness.host,
      'view.event',
      <String, Object?>{
        'handler': 'onAddTask',
        'type': 'tap',
        'detail': <String, Object?>{'x': 12},
        'dataset': <String, Object?>{'key': 'home'},
        'catch': false,
        'timeStamp': 1234,
      },
      failures.add,
    );

    expect(harness.fake.names.last, 'event');
    final payload = harness.fake.lastPayload('event');
    expect(payload['handler'], 'onAddTask');
    expect(payload['type'], 'tap');
    expect(payload['dataset'], <String, Object?>{'key': 'home'});
    expect(failures, isEmpty);
    await harness.host.dispose();
  });

  test('an event before the page opened is dropped instead of throwing', () async {
    final failures = <String>[];
    await routeSessionEvent(
      null,
      'view.event',
      <String, Object?>{'handler': 'onAddTask', 'type': 'tap'},
      failures.add,
    );
    expect(failures, isEmpty);
  });

  test('a page rejection reports its code and never runs a handler', () async {
    final harness = _Harness();
    await harness.host.start(harness.bridge);

    final failures = <String>[];
    await routeSessionEvent(
      harness.host,
      'view.error',
      <String, Object?>{'code': 'BRIDGE_INVALID_MESSAGE', 'message': 'bad'},
      failures.add,
    );
    expect(failures, <String>['BRIDGE_INVALID_MESSAGE']);
    expect(harness.fake.names, isNot(contains('event')));

    failures.clear();
    await routeSessionEvent(
      harness.host,
      'view.error',
      <String, Object?>{'code': '', 'message': 'bad'},
      failures.add,
    );
    expect(failures, <String>['RUNTIME_CRASH']);
    await harness.host.dispose();
  });
}
