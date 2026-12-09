import 'package:dio/dio.dart';
import 'package:flutter/cupertino.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:qchat/core/design_system/components.dart';
import 'package:qchat/features/miniapps_store/miniapps_routes.dart';
import 'package:qchat/features/miniapps_store/store_api.dart';
import 'package:qchat/features/miniapps_store/store_providers.dart';

import 'fake_miniapp_library.dart';
import 'test_app.dart';

const _hello = StoreApp(
  appId: 'qchat.hello',
  name: 'Hello',
  description: 'Says hello.',
  iconUrl: '',
  category: 'tools',
  developerName: 'QChat',
  version: '1.1.0',
  minRuntimeVersion: '1.0.0',
  permissions: [],
  updatedAt: '2026-11-30T00:00:00.000Z',
);

const _helloDetail = StoreAppDetail(
  appId: 'qchat.hello',
  name: 'Hello',
  description: 'Says hello.',
  iconUrl: '',
  category: 'tools',
  developerName: 'QChat',
  minRuntimeVersion: '1.0.0',
  permissions: [],
  updatedAt: '2026-11-30T00:00:00.000Z',
  supportUrl: '',
  privacyUrl: '',
  release: StoreRelease(
    channel: 'stable',
    version: '1.1.0',
    previousVersion: null,
    rolloutPercent: 100,
    updatedAt: '2026-11-30T00:00:00.000Z',
  ),
  version: '1.1.0',
  cohort: 'stable',
  package: StorePackage(
    minRuntimeVersion: '1.0.0',
    entry: 'pages/index/index',
    pages: ['pages/index/index'],
    permissions: [],
  ),
  downloadPath: '/api/v1/store/apps/qchat.hello/download',
);

class _RouteStore extends StoreApi {
  _RouteStore() : super(Dio());

  @override
  Future<List<StoreApp>> list() async => const [_hello];

  @override
  Future<StoreAppDetail> detail(String appId) async => _helloDetail;
}

GoRoute _route(
  String path,
  Widget Function(GoRouterState state) build,
) => GoRoute(
  path: path,
  pageBuilder: (_, state) =>
      CupertinoPage<void>(key: state.pageKey, child: build(state)),
);

GoRouter _router(String initial) => GoRouter(
  initialLocation: initial,
  routes: [
    _route('/miniApps', (_) => const MiniAppsStoreRoute()),
    _route('/miniApps/spike', (_) => const Text('spike')),
    _route('/miniApps/library', (_) => const MiniAppsLibraryRoute()),
    _route('/miniApps/category', (_) => const MiniAppsCategoryRoute()),
    _route(
      '/miniApps/:appId',
      (state) => MiniAppsDetailRoute(appId: state.pathParameters['appId']!),
    ),
  ],
);

Future<void> _pump(
  WidgetTester tester, {
  String initial = '/miniApps',
  FakeMiniAppLibrary? library,
}) async {
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        storeApiProvider.overrideWithValue(_RouteStore()),
        miniAppLibraryProvider.overrideWithValue(
          library ?? FakeMiniAppLibrary(),
        ),
      ],
      child: qchatRouterHarness(routerConfig: _router(initial)),
    ),
  );
  await tester.pump();
  await tester.pumpAndSettle();
}

Future<void> _tapBack(WidgetTester tester) async {
  await tester.tap(
    find.byWidgetPredicate(
      (widget) => widget is QChatIconButton && widget.icon == 'back',
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('cold start on /miniApps shows the store', (tester) async {
    await _pump(tester);

    expect(find.text('Mini programs'), findsOneWidget);
    expect(find.text('Hello'), findsOneWidget);
    expect(find.textContaining('/api/v1'), findsNothing);
  });

  testWidgets('a long press on an app opens the detail and back returns', (
    tester,
  ) async {
    await _pump(tester);

    await tester.longPress(find.text('Hello'));
    await tester.pumpAndSettle();

    expect(find.text('Says hello.'), findsOneWidget);
    expect(find.text('Install'), findsOneWidget);

    await _tapBack(tester);

    expect(find.text('Install'), findsNothing);
    expect(find.text('Mini programs'), findsOneWidget);
  });

  testWidgets('cold start on /miniApps/:appId shows the detail', (tester) async {
    await _pump(tester, initial: '/miniApps/qchat.hello');

    expect(find.text('Says hello.'), findsOneWidget);
    expect(find.text('Mini programs'), findsNothing);
  });

  testWidgets('the library route is not read as an app id', (tester) async {
    await _pump(tester, initial: '/miniApps/library');

    expect(find.text('Library'), findsOneWidget);
    expect(find.text('Says hello.'), findsNothing);
  });

  testWidgets('the category route is not read as an app id', (tester) async {
    await _pump(tester, initial: '/miniApps/category?category=tools');

    expect(find.text('Tools'), findsOneWidget);
    expect(find.text('Hello'), findsOneWidget);
    expect(find.text('Discover mini programs'), findsNothing);
  });

  testWidgets('the chevron opens the category page and back returns', (
    tester,
  ) async {
    await _pump(tester);

    // The chevron targets the dedicated page, not a modal list.
    await tester.tap(find.text('Tools'));
    await tester.pumpAndSettle();

    expect(find.text('Tools'), findsOneWidget);
    expect(find.text('Hello'), findsOneWidget);
    expect(find.text('Discover mini programs'), findsNothing);

    await _tapBack(tester);

    expect(find.text('Mini programs'), findsOneWidget);
    expect(find.text('Discover mini programs'), findsOneWidget);
  });

  testWidgets('the store opens the library and the library returns', (
    tester,
  ) async {
    await _pump(tester);

    await tester.tap(
      find.byWidgetPredicate(
        (widget) => widget is QChatIconButton && widget.icon == 'me',
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Library'), findsOneWidget);
    expect(find.text('Install a mini program to see it here.'), findsOneWidget);

    await tester.tap(find.text('Browse the store'));
    await tester.pumpAndSettle();

    expect(find.text('Mini programs'), findsOneWidget);
  });

  testWidgets('an installed app gets a tile and a long press opens the detail', (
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
    );
    await _pump(tester, library: library);

    expect(find.text('My mini programs'), findsOneWidget);
    // The tile in my apps comes before the discover row.
    expect(find.text('Hello'), findsNWidgets(2));

    await tester.longPress(find.text('Hello').first);
    await tester.pumpAndSettle();

    expect(find.text('Says hello.'), findsOneWidget);
  });
}
