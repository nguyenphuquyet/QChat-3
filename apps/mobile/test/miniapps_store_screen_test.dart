import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/core/design_system/components.dart';
import 'package:qchat/features/miniapps_store/miniapp_library.dart';
import 'package:qchat/features/miniapps_store/miniapps_store_screen.dart';
import 'package:qchat/features/miniapps_store/store_api.dart';
import 'package:qchat/features/miniapps_store/store_cache.dart';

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

/// A request the test answers by hand, to observe the panel mid-flight.
class _DelayedAdapter implements HttpClientAdapter {
  final completer = Completer<ResponseBody>();

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) => completer.future;

  @override
  void close({bool force = false}) {}
}

/// The on-disk cache is a file; the screen only needs the read/write shape.
class _FakeCache extends StoreCatalogCache {
  _FakeCache([this.stored]);

  List<StoreApp>? stored;
  int writes = 0;

  @override
  Future<List<StoreApp>?> read() async => stored;

  @override
  Future<void> write(List<StoreApp> apps) async {
    writes++;
    stored = apps;
  }
}

Dio _dio(HttpClientAdapter adapter) {
  final dio = Dio(BaseOptions(baseUrl: 'https://chat.example/api'));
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

ResponseBody _list(List<Map<String, dynamic>> items) => _json({
  'data': {'items': items},
  'requestId': 'req-list',
});

Map<String, dynamic> _app({
  required String appId,
  required String name,
  required String category,
  String developer = 'QChat',
  String version = '1.2.0',
}) => {
  'appId': appId,
  'name': name,
  'description': '$name description',
  'iconUrl': '',
  'category': category,
  'developerName': developer,
  'version': version,
  'minRuntimeVersion': '1.0.0',
  'permissions': <String>[],
  'updatedAt': '2026-11-30T00:00:00.000Z',
};

final _apps = <Map<String, dynamic>>[
  _app(appId: 'qchat.hello', name: 'Hello', category: 'tools'),
  _app(appId: 'qchat.puzzle', name: 'Puzzle', category: 'games'),
];

Widget _harness(
  StoreApi api, {
  MiniAppOpenApp? onOpen,
  MiniAppLibrary? library,
  StoreCatalogCache? cache,
  MiniAppOpenLibraryEntry? onOpenInstalled,
  ValueChanged<StoreApp>? onMore,
  VoidCallback? onLibrary,
  String? category,
  ValueChanged<String>? onCategory,
}) => ProviderScope(
  child: qchatHarness(
    MiniAppsStoreScreen(
      api: api,
      library: library,
      cache: cache,
      onOpen: onOpen,
      onOpenInstalled: onOpenInstalled,
      onMore: onMore,
      onLibrary: onLibrary,
      category: category,
      onCategory: onCategory,
    ),
  ),
);

StoreApp _storeApp(Map<String, dynamic> json) =>
    StoreApp.fromJson(Map<String, dynamic>.from(json));

Future<void> _load(WidgetTester tester) async {
  await tester.pump();
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('lists the stable store through /api/v1', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    await tester.pumpWidget(_harness(StoreApi(_dio(adapter))));
    await _load(tester);

    expect(find.text('Mini programs'), findsOneWidget);
    expect(find.text('Discover mini programs'), findsOneWidget);
    expect(find.text('Hello'), findsOneWidget);
    expect(find.text('Puzzle'), findsOneWidget);
    expect(find.text('Hello description'), findsOneWidget);
    expect(find.text('Puzzle description'), findsOneWidget);

    // The discover panel groups the listing by category, one card each.
    expect(find.text('Tools'), findsOneWidget);
    expect(find.text('Games'), findsOneWidget);

    expect(adapter.requests, hasLength(1));
    expect(adapter.requests.single.uri.path, '/api/v1/store/apps');
    for (final request in adapter.requests) {
      expect(request.uri.path, startsWith('/api/v1/store/'));
      expect(request.uri.toString().toLowerCase(), isNot(contains('miniapps')));
    }
  });

  testWidgets('a category card lists up to six apps', (tester) async {
    final apps = <Map<String, dynamic>>[
      for (var i = 1; i <= 7; i++)
        _app(appId: 'qchat.tool$i', name: 'Tool $i', category: 'tools'),
    ];
    final adapter = _FakeAdapter((_, _) => _list(apps));
    await tester.pumpWidget(_harness(StoreApi(_dio(adapter))));
    await _load(tester);

    // Six full-width rows per card; the seventh stays on the category page.
    for (var i = 1; i <= 6; i++) {
      expect(find.text('Tool $i'), findsOneWidget);
    }
    expect(find.text('Tool 7'), findsNothing);
  });

  testWidgets('the chevron hands the category to the route', (tester) async {
    final apps = <Map<String, dynamic>>[
      _app(appId: 'qchat.hello', name: 'Hello', category: 'tools'),
      _app(appId: 'qchat.puzzle', name: 'Puzzle', category: 'games'),
    ];
    final adapter = _FakeAdapter((_, _) => _list(apps));
    String? category;
    await tester.pumpWidget(
      _harness(
        StoreApi(_dio(adapter)),
        onCategory: (key) => category = key,
      ),
    );
    await _load(tester);

    // The title row is the link to the dedicated page, never a modal list.
    await tester.tap(find.text('Tools'));
    await tester.pumpAndSettle();

    expect(category, 'tools');
  });

  testWidgets('category mode lists one category without the hub sections', (
    tester,
  ) async {
    final apps = <Map<String, dynamic>>[
      _app(appId: 'qchat.hello', name: 'Hello', category: 'tools'),
      _app(appId: 'qchat.puzzle', name: 'Puzzle', category: 'games'),
      _app(appId: 'qchat.notes', name: 'Notes', category: 'tools'),
    ];
    final adapter = _FakeAdapter((_, _) => _list(apps));
    final library = FakeMiniAppLibrary(
      entries: [
        fakeLibraryEntry(
          appId: 'qchat.hello',
          name: 'Hello',
          lastOpenedAt: DateTime.utc(2026, 11, 30, 12),
        ),
      ],
    );
    StoreApp? opened;
    await tester.pumpWidget(
      _harness(
        StoreApi(_dio(adapter)),
        library: library,
        category: 'tools',
        onOpen: (app) async => opened = app,
      ),
    );
    await _load(tester);

    // The page title is the category; every app in it is listed.
    expect(find.text('Tools'), findsOneWidget);
    expect(find.text('Hello'), findsOneWidget);
    expect(find.text('Notes'), findsOneWidget);
    expect(find.text('Puzzle'), findsNothing);

    // The hub's local and discover sections do not appear on a category page.
    expect(find.text('Discover mini programs'), findsNothing);
    expect(find.text('My mini programs'), findsNothing);

    await tester.tap(find.text('Notes'));
    await tester.pumpAndSettle();
    expect(opened?.appId, 'qchat.notes');
  });

  testWidgets('search filters locally without another request', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    await tester.pumpWidget(_harness(StoreApi(_dio(adapter))));
    await _load(tester);

    await tester.enterText(
      find.byKey(const Key('miniAppsSearchField')),
      'puz',
    );
    await tester.pumpAndSettle();

    expect(find.text('Puzzle'), findsOneWidget);
    expect(find.text('Hello'), findsNothing);
    expect(find.text('Discover mini programs'), findsNothing);
    expect(adapter.requests, hasLength(1));

    await tester.enterText(
      find.byKey(const Key('miniAppsSearchField')),
      'nothing matches',
    );
    await tester.pumpAndSettle();

    expect(find.text('No matching mini programs'), findsOneWidget);
    expect(find.text('Puzzle'), findsNothing);
    expect(adapter.requests, hasLength(1));
  });

  testWidgets('a failure shows the code and Retry re-requests', (tester) async {
    final adapter = _FakeAdapter(
      (_, call) => call == 1
          ? _json({
              'error': {'code': 'UNAVAILABLE'},
              'requestId': 'req-fail',
            }, status: 503)
          : _list(_apps),
    );
    await tester.pumpWidget(_harness(StoreApi(_dio(adapter))));
    await _load(tester);

    expect(find.text('Could not load mini programs'), findsOneWidget);
    expect(find.text('UNAVAILABLE'), findsOneWidget);
    expect(find.text('Retry'), findsOneWidget);

    await tester.tap(find.text('Retry'));
    await tester.pump();
    await tester.pumpAndSettle();

    expect(find.text('Hello'), findsOneWidget);
    expect(find.text('Puzzle'), findsOneWidget);
    expect(adapter.requests, hasLength(2));
  });

  testWidgets('tapping an app opens it immediately', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    StoreApp? opened;
    await tester.pumpWidget(
      _harness(StoreApi(_dio(adapter)), onOpen: (app) async => opened = app),
    );
    await _load(tester);

    await tester.tap(find.text('Puzzle'));
    await tester.pumpAndSettle();

    expect(opened?.appId, 'qchat.puzzle');
  });

  testWidgets('a long press opens the detail screen instead', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    StoreApp? more;
    StoreApp? opened;
    await tester.pumpWidget(
      _harness(
        StoreApi(_dio(adapter)),
        onOpen: (app) async => opened = app,
        onMore: (app) => more = app,
      ),
    );
    await _load(tester);

    await tester.longPress(find.text('Puzzle'));
    await tester.pumpAndSettle();

    expect(more?.appId, 'qchat.puzzle');
    expect(opened, isNull);
  });

  testWidgets('an empty store shows the empty state', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(const []));
    await tester.pumpWidget(_harness(StoreApi(_dio(adapter))));
    await _load(tester);

    expect(find.text('No mini programs yet'), findsOneWidget);
  });

  testWidgets('recently used apps get a tile that opens them', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    final library = FakeMiniAppLibrary(
      entries: [
        fakeLibraryEntry(
          appId: 'qchat.notes',
          name: 'Notes',
          lastOpenedAt: DateTime.utc(2026, 11, 30, 12),
        ),
      ],
    );
    MiniAppLibraryEntry? opened;

    await tester.pumpWidget(
      _harness(
        StoreApi(_dio(adapter)),
        library: library,
        onOpenInstalled: (entry) async => opened = entry,
      ),
    );
    await _load(tester);

    expect(find.text('Recent'), findsOneWidget);
    // The app is installed, so it has a tile in recents and one in my apps.
    expect(find.text('Notes'), findsNWidgets(2));

    await tester.tap(find.text('Notes').first);
    await tester.pumpAndSettle();

    expect(opened?.appId, 'qchat.notes');
  });

  testWidgets('my apps lists favorites and opens the library', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    final library = FakeMiniAppLibrary(
      entries: [
        fakeLibraryEntry(
          appId: 'qchat.saved',
          name: 'Saved',
          installedVersion: '2.0.0',
          favorite: true,
        ),
      ],
    );
    MiniAppLibraryEntry? opened;
    var libraryOpened = false;

    await tester.pumpWidget(
      _harness(
        StoreApi(_dio(adapter)),
        library: library,
        onOpenInstalled: (entry) async => opened = entry,
        onLibrary: () => libraryOpened = true,
      ),
    );
    await _load(tester);

    expect(find.text('My mini programs'), findsOneWidget);
    expect(find.text('Saved'), findsOneWidget);

    await tester.tap(find.text('Saved'));
    await tester.pumpAndSettle();
    expect(opened?.appId, 'qchat.saved');

    await tester.tap(find.text('My mini programs'));
    await tester.pumpAndSettle();
    expect(libraryOpened, isTrue);
  });

  testWidgets('the library button is only offered with a library', (
    tester,
  ) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    var opened = false;

    await tester.pumpWidget(_harness(StoreApi(_dio(adapter))));
    await _load(tester);
    expect(
      find.byWidgetPredicate(
        (widget) => widget is QChatIconButton && widget.icon == 'me',
      ),
      findsNothing,
    );

    await tester.pumpWidget(
      _harness(
        StoreApi(_dio(adapter)),
        library: FakeMiniAppLibrary(),
        onLibrary: () => opened = true,
      ),
    );
    await _load(tester);

    await tester.tap(
      find.byWidgetPredicate(
        (widget) => widget is QChatIconButton && widget.icon == 'me',
      ),
    );
    expect(opened, isTrue);
  });

  testWidgets('a dropped connection is retried without the user', (tester) async {
    final adapter = _FakeAdapter(
      (options, call) => call == 1
          ? throw DioException.connectionError(
              requestOptions: options,
              reason: 'offline',
            )
          : _list(_apps),
    );
    await tester.pumpWidget(
      _harness(StoreApi(_dio(adapter), retryDelays: const [Duration.zero])),
    );
    await _load(tester);

    expect(find.text('Hello'), findsOneWidget);
    expect(find.text('Puzzle'), findsOneWidget);
    expect(find.text('Could not load mini programs'), findsNothing);
    expect(adapter.requests, hasLength(2));
  });

  testWidgets('a failed listing keeps the local cards and reports inline', (
    tester,
  ) async {
    final adapter = _FakeAdapter(
      (_, _) => _json({
        'error': {'code': 'UNAVAILABLE'},
        'requestId': 'req-fail',
      }, status: 503),
    );
    final library = FakeMiniAppLibrary(
      entries: [
        fakeLibraryEntry(
          appId: 'qchat.notes',
          name: 'Notes',
          lastOpenedAt: DateTime.utc(2026, 11, 30, 12),
        ),
      ],
    );

    await tester.pumpWidget(
      _harness(StoreApi(_dio(adapter)), library: library),
    );
    await _load(tester);

    // The panel is not replaced by an error screen: the local sections stay.
    expect(find.text('Recent'), findsOneWidget);
    expect(find.text('Notes'), findsNWidgets(2));
    expect(find.text('Could not load mini programs'), findsOneWidget);
    expect(find.text('UNAVAILABLE'), findsOneWidget);
    expect(find.text('Retry'), findsOneWidget);
  });

  testWidgets('cached rows paint before the store answers', (tester) async {
    final cache = _FakeCache([
      _storeApp(_app(appId: 'qchat.stored', name: 'Stored', category: 'tools')),
    ]);
    final adapter = _DelayedAdapter();

    await tester.pumpWidget(_harness(StoreApi(_dio(adapter)), cache: cache));
    await tester.pump();
    await tester.pump();

    // The saved listing is on screen while the request is still open, with a
    // bare spinner nowhere in sight.
    expect(find.text('Stored'), findsOneWidget);
    expect(find.byType(QChatLoading), findsNothing);
    expect(find.text('Could not load mini programs'), findsNothing);

    adapter.completer.complete(
      _json({
        'error': {'code': 'UNAVAILABLE'},
        'requestId': 'req-fail',
      }, status: 503),
    );
    await tester.pumpAndSettle();

    // The rows survive the failure; the panel says it is showing saved data and
    // the code is still visible.
    expect(find.text('Stored'), findsOneWidget);
    expect(find.textContaining('UNAVAILABLE'), findsOneWidget);
    expect(
      find.textContaining('Showing saved results. Could not refresh.'),
      findsOneWidget,
    );
  });

  testWidgets('a successful listing is written to the cache', (tester) async {
    final cache = _FakeCache();
    final adapter = _FakeAdapter((_, _) => _list(_apps));

    await tester.pumpWidget(_harness(StoreApi(_dio(adapter)), cache: cache));
    await _load(tester);

    expect(cache.writes, 1);
    expect(cache.stored?.map((app) => app.appId), [
      'qchat.hello',
      'qchat.puzzle',
    ]);
  });
}
