import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/features/miniapps_host/miniapp_installer.dart';
import 'package:qchat/features/miniapps_host/miniapp_package.dart';
import 'package:qchat/features/miniapps_store/miniapp_install_service.dart';
import 'package:qchat/features/miniapps_store/miniapps_detail_screen.dart';
import 'package:qchat/features/miniapps_store/store_api.dart';

import 'test_app.dart';

class _FakeAdapter implements HttpClientAdapter {
  _FakeAdapter(this.respond);

  final ResponseBody Function(RequestOptions options) respond;
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    return respond(options);
  }

  @override
  void close({bool force = false}) {}
}

Dio _dio(_FakeAdapter adapter) {
  final dio = Dio(BaseOptions(baseUrl: 'https://chat.example'));
  dio.httpClientAdapter = adapter;
  return dio;
}

ResponseBody _json(Object body, {int status = 200}) => ResponseBody.fromString(
  jsonEncode(body),
  status,
  headers: {
    Headers.contentTypeHeader: [Headers.jsonContentType],
  },
);

Map<String, dynamic> _detail({
  String version = '1.0.0',
  String minRuntimeVersion = '1.0.0',
  List<String> permissions = const ['user.profile', 'unknown.scope'],
}) => {
  'appId': 'qchat.fixture',
  'name': 'Fixture App',
  'description': 'A signed fixture for the detail screen.',
  'iconUrl': '',
  'category': 'tools',
  'developerName': 'QChat',
  'minRuntimeVersion': minRuntimeVersion,
  'permissions': permissions,
  'updatedAt': '2026-11-30T00:00:00.000Z',
  'supportUrl': 'https://qchat.example/help',
  'privacyUrl': 'https://qchat.example/privacy',
  'release': {
    'channel': 'stable',
    'version': version,
    'previousVersion': null,
    'rolloutPercent': 100,
    'updatedAt': '2026-11-30T00:00:00.000Z',
  },
  'version': version,
  'cohort': 'current',
  'package': {
    'minRuntimeVersion': minRuntimeVersion,
    'entry': 'pages/index/index',
    'pages': ['pages/index/index'],
    'permissions': permissions,
  },
  'downloadPath': '/api/v1/store/apps/qchat.fixture/download',
};

MiniAppInstallResult _result() => MiniAppInstallResult(
  appId: 'qchat.fixture',
  version: '1.0.0',
  versionDir: '/install/qchat.fixture/1.0.0',
  manifest: MiniAppManifest(
    appId: 'qchat.fixture',
    version: '1.0.0',
    name: 'Fixture App',
    minRuntimeVersion: '1.0.0',
    entry: 'pages/index/index',
    pages: const ['pages/index/index'],
    permissions: const [],
    qxColorScheme: 'light',
    files: const [],
    keyId: 'fixture',
  ),
  installed: true,
);

/// The screen's install state machine only needs a flow, not the filesystem:
/// the real download/verify/install pipeline has its own test.
class _FakeFlow implements MiniAppInstallerFlow {
  _FakeFlow({this.error});

  final MiniAppInstallFailure? error;
  final List<MiniAppInstallStage> stages = [];

  @override
  Future<MiniAppInstallResult> install(
    String appId, {
    void Function(MiniAppInstallStage stage)? onStage,
    bool update = false,
  }) async {
    onStage?.call(MiniAppInstallStage.downloading);
    stages.add(MiniAppInstallStage.downloading);
    onStage?.call(MiniAppInstallStage.verifying);
    stages.add(MiniAppInstallStage.verifying);
    final failure = error;
    if (failure != null) throw failure;
    onStage?.call(MiniAppInstallStage.installing);
    stages.add(MiniAppInstallStage.installing);
    return _result();
  }
}

StoreApi _store(Map<String, dynamic> detail) => StoreApi(
  _dio(_FakeAdapter((_) => _json({'data': detail, 'requestId': 'req-detail'}))),
);

Widget _harness(
  StoreApi api, {
  MiniAppInstallerFlow? service,
  String? installedVersion,
  VoidCallback? onOpen,
  ValueChanged<MiniAppInstallResult>? onInstalled,
}) => ProviderScope(
  child: qchatHarness(
    MiniAppsDetailScreen(
      appId: 'qchat.fixture',
      api: api,
      installService: service,
      installedVersion: installedVersion,
      onOpen: onOpen,
      onInstalled: onInstalled,
    ),
  ),
);

Future<void> _load(WidgetTester tester) async {
  await tester.pump();
  await tester.pumpAndSettle();
}

void _tallViewport(WidgetTester tester) {
  tester.view.physicalSize = const Size(900, 2000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
}

void main() {
  testWidgets('shows the description, facts and the permission labels', (
    tester,
  ) async {
    _tallViewport(tester);
    final api = _store(_detail());

    await tester.pumpWidget(_harness(api));
    await _load(tester);

    expect(find.text('Fixture App'), findsNWidgets(2));
    expect(
      find.text('A signed fixture for the detail screen.'),
      findsOneWidget,
    );
    expect(find.text('v1.0.0'), findsOneWidget);
    expect(find.text('1.0.0'), findsOneWidget);
    expect(
      find.text('Read your nickname, QChat ID and avatar'),
      findsOneWidget,
    );
    expect(find.text('unknown.scope'), findsOneWidget);
    expect(find.text('Install'), findsOneWidget);
  });

  testWidgets('Install moves through the stages and ends installed', (
    tester,
  ) async {
    _tallViewport(tester);
    final flow = _FakeFlow();
    MiniAppInstallResult? installed;

    await tester.pumpWidget(
      _harness(
        _store(_detail()),
        service: flow,
        onInstalled: (result) => installed = result,
      ),
    );
    await _load(tester);

    await tester.tap(find.text('Install'));
    await tester.pump();
    await tester.pumpAndSettle();

    expect(find.text('Installed'), findsOneWidget);
    expect(find.text('Install'), findsNothing);
    expect(installed?.version, '1.0.0');
    expect(flow.stages, [
      MiniAppInstallStage.downloading,
      MiniAppInstallStage.verifying,
      MiniAppInstallStage.installing,
    ]);
  });

  testWidgets('an older installed version offers Update', (tester) async {
    _tallViewport(tester);

    await tester.pumpWidget(
      _harness(
        _store(_detail()),
        service: _FakeFlow(),
        installedVersion: '0.9.0',
      ),
    );
    await _load(tester);

    expect(find.text('Update'), findsOneWidget);
    expect(find.text('Install'), findsNothing);
  });

  testWidgets('the current version is installed and can be opened', (
    tester,
  ) async {
    _tallViewport(tester);
    var opened = 0;

    await tester.pumpWidget(
      _harness(
        _store(_detail()),
        service: _FakeFlow(),
        installedVersion: '1.0.0',
        onOpen: () => opened += 1,
      ),
    );
    await _load(tester);

    expect(find.text('Installed'), findsOneWidget);
    expect(find.text('Open'), findsOneWidget);

    await tester.tap(find.text('Open'));
    await tester.pump();

    expect(opened, 1);
  });

  testWidgets('a newer minimum runtime shows Unavailable, not Install', (
    tester,
  ) async {
    _tallViewport(tester);

    await tester.pumpWidget(
      _harness(
        _store(_detail(minRuntimeVersion: '9.0.0')),
        service: _FakeFlow(),
      ),
    );
    await _load(tester);

    expect(find.text('This mini program is unavailable'), findsOneWidget);
    expect(
      find.text('This Mini App needs a newer QChat runtime.'),
      findsOneWidget,
    );
    expect(find.text('Install'), findsNothing);
  });

  testWidgets('a package failure shows its code and keeps the action', (
    tester,
  ) async {
    _tallViewport(tester);
    final flow = _FakeFlow(
      error: const MiniAppInstallFailure('PACKAGE_NOT_FOUND'),
    );

    await tester.pumpWidget(_harness(_store(_detail()), service: flow));
    await _load(tester);

    await tester.tap(find.text('Install'));
    await tester.pump();
    await tester.pumpAndSettle();

    expect(find.text('The package could not be installed.'), findsOneWidget);
    expect(find.text('PACKAGE_NOT_FOUND'), findsOneWidget);
    expect(find.text('Install'), findsOneWidget);
  });

  testWidgets('a download failure is labelled as a download', (tester) async {
    _tallViewport(tester);
    final flow = _FakeFlow(
      error: const MiniAppInstallFailure('DOWNLOAD_HASH_MISMATCH'),
    );

    await tester.pumpWidget(_harness(_store(_detail()), service: flow));
    await _load(tester);

    await tester.tap(find.text('Install'));
    await tester.pump();
    await tester.pumpAndSettle();

    expect(find.text('The package could not be downloaded.'), findsOneWidget);
    expect(find.text('DOWNLOAD_HASH_MISMATCH'), findsOneWidget);
  });
}
