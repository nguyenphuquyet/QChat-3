import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/core/design_system/components.dart';
import 'package:qchat/features/miniapps_host/miniapp_installer.dart';
import 'package:qchat/features/miniapps_host/miniapp_package.dart';
import 'package:qchat/features/miniapps_store/miniapp_install_service.dart';
import 'package:qchat/features/miniapps_store/miniapp_library.dart';
import 'package:qchat/features/miniapps_store/miniapps_library_screen.dart';
import 'package:qchat/features/miniapps_store/store_api.dart';

import 'fake_miniapp_library.dart';
import 'test_app.dart';

class _FakeAdapter implements HttpClientAdapter {
  _FakeAdapter(this.respond);

  final ResponseBody Function(RequestOptions options, int call) respond;
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    return respond(options, requests.length);
  }

  @override
  void close({bool force = false}) {}
}

StoreApi _storeFor(Iterable<String> listed) {
  final ids = listed.toSet();
  final adapter = _FakeAdapter((options, _) {
    final prefix = '${StoreApi.prefix}/store/apps';
    final path = options.path;
    if (path.startsWith('$prefix/')) {
      final appId = Uri.decodeComponent(path.substring(prefix.length + 1));
      if (!ids.contains(appId)) {
        return ResponseBody.fromString(
          jsonEncode({
            'error': {'code': 'APP_NOT_FOUND'},
          }),
          404,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      }
      return _json({'data': _detailJson(appId)});
    }
    return _json({
      'data': {
        'items': [for (final appId in ids) _appJson(appId)],
      },
    });
  });
  final dio = Dio(BaseOptions(baseUrl: 'https://chat.example'));
  dio.httpClientAdapter = adapter;
  return StoreApi(dio);
}

ResponseBody _json(Map<String, Object?> body) => ResponseBody.fromString(
  jsonEncode(body),
  200,
  headers: {
    Headers.contentTypeHeader: [Headers.jsonContentType],
  },
);

const String _publishedAt = '2026-11-30T00:00:00.000Z';

Map<String, Object?> _appJson(String appId) => {
  'appId': appId,
  'name': appId,
  'description': '',
  'iconUrl': '',
  'category': 'tools',
  'developerName': 'QChat',
  'version': '1.0.0',
  'minRuntimeVersion': '1.0.0',
  'permissions': <String>[],
  'updatedAt': _publishedAt,
};

Map<String, Object?> _detailJson(String appId) => {
  ..._appJson(appId),
  'supportUrl': '',
  'privacyUrl': '',
  'release': {
    'channel': 'stable',
    'version': '1.0.0',
    'previousVersion': null,
    'rolloutPercent': 100,
    'updatedAt': _publishedAt,
  },
  'version': '1.0.0',
  'cohort': 'current',
  'package': {
    'minRuntimeVersion': '1.0.0',
    'entry': 'pages/index/index',
    'pages': <String>['pages/index/index'],
    'permissions': <String>[],
  },
  'downloadPath': '/api/v1/store/apps/$appId/download',
};

MiniAppInstallResult _result(String appId, String version, {String? name}) =>
    MiniAppInstallResult(
      appId: appId,
      version: version,
      versionDir: '/fake/apps/$appId/versions/$version',
      manifest: MiniAppManifest(
        appId: appId,
        version: version,
        name: name ?? appId,
        minRuntimeVersion: '1.0.0',
        entry: 'pages/index/index',
        pages: const ['pages/index/index'],
        permissions: const [],
        qxColorScheme: 'light',
        files: [
          MiniAppManifestFile(path: 'app.json', sha256: 'f' * 64, bytes: 12),
        ],
      ),
      installed: true,
    );

Widget _harness(
  MiniAppLibrary library, {
  MiniAppInstallerFlow? installer,
  void Function(MiniAppLibraryEntry entry)? onOpen,
  VoidCallback? onBrowseStore,
  Iterable<String>? listed,
}) => ProviderScope(
  child: qchatHarness(
    MiniAppsLibraryScreen(
      library: library,
      api: _storeFor(listed ?? library.entries.map((entry) => entry.appId)),
      installer: installer,
      onOpen: onOpen,
      onBrowseStore: onBrowseStore,
    ),
  ),
);

Future<void> _settle(WidgetTester tester) async {
  await tester.pump();
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('shows installed, favorite and recent rows', (tester) async {
    final library = FakeMiniAppLibrary(
      entries: [
        fakeLibraryEntry(
          appId: 'qchat.hello',
          name: 'Hello',
          favorite: true,
          lastOpenedAt: DateTime.utc(2026, 11, 30, 11),
        ),
        fakeLibraryEntry(appId: 'qchat.puzzle', name: 'Puzzle'),
      ],
    );

    await tester.pumpWidget(_harness(library));
    await _settle(tester);

    expect(find.text('Installed'), findsOneWidget);
    expect(find.text('Favorites'), findsOneWidget);
    expect(find.text('Recent'), findsOneWidget);
    expect(find.text('Hello'), findsWidgets);
    expect(find.text('Puzzle'), findsOneWidget);
    expect(find.textContaining('v1.0.0'), findsWidgets);
    expect(find.text('Saved on this device only'), findsWidgets);
  });

  testWidgets('opening a row records recent and calls the opener', (
    tester,
  ) async {
    final library = FakeMiniAppLibrary(
      entries: [fakeLibraryEntry(appId: 'qchat.hello', name: 'Hello')],
    );
    MiniAppLibraryEntry? opened;

    await tester.pumpWidget(
      _harness(library, onOpen: (entry) => opened = entry),
    );
    await _settle(tester);

    expect(find.text('Recent'), findsNothing);
    await tester.tap(find.text('Hello').first);
    await _settle(tester);

    expect(opened?.appId, 'qchat.hello');
    expect(library.recent.single.appId, 'qchat.hello');
    expect(find.text('Recent'), findsOneWidget);
  });

  testWidgets('uninstall confirms, removes the entry and the row', (
    tester,
  ) async {
    final library = FakeMiniAppLibrary(
      entries: [fakeLibraryEntry(appId: 'qchat.hello', name: 'Hello')],
    );

    await tester.pumpWidget(_harness(library));
    await _settle(tester);

    await tester.tap(
      find.byWidgetPredicate(
        (widget) => widget is QChatIconButton && widget.icon == 'more',
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Uninstall'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirm'));
    await tester.pumpAndSettle();

    expect(library.entry('qchat.hello'), isNull);
    expect(find.text('Hello'), findsNothing);
    expect(find.text('Install a mini program to see it here.'), findsOneWidget);
    await tester.pump(const Duration(seconds: 2));
  });

  testWidgets('clear cache keeps the current version and reports the size', (
    tester,
  ) async {
    final library = FakeMiniAppLibrary(
      entries: [
        fakeLibraryEntry(
          appId: 'qchat.hello',
          name: 'Hello',
          installedVersion: '1.1.0',
          versions: {
            '1.0.0': fakeLibraryVersion('1.0.0', size: 1024),
            '1.1.0': fakeLibraryVersion('1.1.0', size: 2048),
          },
        ),
      ],
    );
    final before = library.cacheBytes;

    await tester.pumpWidget(_harness(library));
    await _settle(tester);

    expect(find.textContaining(formatMiniAppBytes(before)), findsWidgets);
    await tester.scrollUntilVisible(find.text('Clear stored packages'), 200);
    await tester.tap(find.text('Clear stored packages'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirm'));
    await tester.pumpAndSettle();

    expect(library.cacheBytes, lessThan(before));
    expect(library.entry('qchat.hello')!.installedVersion, '1.1.0');
    expect(library.entry('qchat.hello')!.versions, hasLength(1));
    await tester.pump(const Duration(seconds: 2));
  });

  testWidgets('auto-update runs on every refresh without a toggle', (
    tester,
  ) async {
    final library = FakeMiniAppLibrary(
      entries: [
        fakeLibraryEntry(
          appId: 'qchat.hello',
          name: 'Hello',
          latestVersion: '1.1.0',
        ),
      ],
      onAutoUpdate: (appId) async => _result(appId, '1.1.0'),
    );

    await tester.pumpWidget(_harness(library));
    await _settle(tester);

    expect(library.entry('qchat.hello')!.installedVersion, '1.1.0');
    expect(find.textContaining('Updated 1'), findsOneWidget);
    // Updating is implicit, so the settings section has no switch.
    expect(find.byType(QChatSwitch), findsNothing);
  });

  testWidgets('an app the store removed is uninstalled on refresh', (
    tester,
  ) async {
    final library = FakeMiniAppLibrary(
      entries: [
        fakeLibraryEntry(appId: 'qchat.hello', name: 'Hello'),
        fakeLibraryEntry(appId: 'qchat.gone', name: 'Gone'),
      ],
    );

    await tester.pumpWidget(_harness(library, listed: ['qchat.hello']));
    await _settle(tester);

    expect(library.entry('qchat.gone'), isNull);
    expect(library.entry('qchat.hello'), isNotNull);
    expect(find.text('Gone'), findsNothing);
    expect(find.text('Hello'), findsWidgets);
    expect(find.textContaining('removed by the store'), findsOneWidget);
    await tester.pump(const Duration(seconds: 4));
  });

  testWidgets('an empty library offers the store', (tester) async {
    final library = FakeMiniAppLibrary();
    var browsed = false;

    await tester.pumpWidget(
      _harness(library, onBrowseStore: () => browsed = true),
    );
    await _settle(tester);

    expect(find.text('Install a mini program to see it here.'), findsOneWidget);
    await tester.tap(find.text('Browse the store'));
    expect(browsed, isTrue);
  });
}
