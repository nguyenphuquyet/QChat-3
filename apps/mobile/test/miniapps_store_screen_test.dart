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

Dio _dio(_FakeAdapter adapter) {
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
  ValueChanged<StoreApp>? onOpen,
  MiniAppLibrary? library,
  ValueChanged<MiniAppLibraryEntry>? onOpenInstalled,
  VoidCallback? onLibrary,
}) => ProviderScope(
  child: qchatHarness(
    MiniAppsStoreScreen(
      api: api,
      library: library,
      onOpen: onOpen,
      onOpenInstalled: onOpenInstalled,
      onLibrary: onLibrary,
    ),
  ),
);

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
    expect(find.text('Hello'), findsOneWidget);
    expect(find.text('Puzzle'), findsOneWidget);
    expect(find.text('v1.2.0'), findsNWidgets(2));
    expect(find.text('By QChat'), findsNWidgets(2));

    expect(adapter.requests, hasLength(1));
    expect(adapter.requests.single.uri.path, '/api/v1/store/apps');
    for (final request in adapter.requests) {
      expect(request.uri.path, startsWith('/api/v1/store/'));
      expect(request.uri.toString().toLowerCase(), isNot(contains('miniapps')));
    }
  });

  testWidgets('search filters locally without another request', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    await tester.pumpWidget(_harness(StoreApi(_dio(adapter))));
    await _load(tester);

    await tester.enterText(find.byType(QChatTextInput), 'puz');
    await tester.pumpAndSettle();

    expect(find.text('Puzzle'), findsOneWidget);
    expect(find.text('Hello'), findsNothing);
    expect(adapter.requests, hasLength(1));

    await tester.enterText(find.byType(QChatTextInput), 'nothing matches');
    await tester.pumpAndSettle();

    expect(find.text('No matching mini programs'), findsOneWidget);
    expect(find.text('Puzzle'), findsNothing);
    expect(adapter.requests, hasLength(1));
  });

  testWidgets('a category chip narrows the list and clears', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    await tester.pumpWidget(_harness(StoreApi(_dio(adapter))));
    await _load(tester);

    await tester.tap(find.text('Games').first);
    await tester.pumpAndSettle();

    expect(find.text('Puzzle'), findsOneWidget);
    expect(find.text('Hello'), findsNothing);

    await tester.tap(find.text('Games').first);
    await tester.pumpAndSettle();

    expect(find.text('Puzzle'), findsOneWidget);
    expect(find.text('Hello'), findsOneWidget);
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

  testWidgets('tapping an app hands the model to the caller', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    StoreApp? opened;
    await tester.pumpWidget(
      _harness(StoreApi(_dio(adapter)), onOpen: (app) => opened = app),
    );
    await _load(tester);

    await tester.tap(find.text('Puzzle'));
    await tester.pumpAndSettle();

    expect(opened?.appId, 'qchat.puzzle');
  });

  testWidgets('an empty store shows the empty state', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(const []));
    await tester.pumpWidget(_harness(StoreApi(_dio(adapter))));
    await _load(tester);

    expect(find.text('No mini programs yet'), findsOneWidget);
  });

  testWidgets('the Installed segment lists the local library', (tester) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    final library = FakeMiniAppLibrary(
      entries: [
        fakeLibraryEntry(appId: 'qchat.hello', name: 'Hello'),
        fakeLibraryEntry(appId: 'qchat.puzzle', name: 'Puzzle'),
      ],
    );

    await tester.pumpWidget(
      _harness(StoreApi(_dio(adapter)), library: library),
    );
    await _load(tester);

    expect(find.text('Store'), findsOneWidget);
    expect(find.text('Updates'), findsOneWidget);

    await tester.tap(find.text('Installed'));
    await tester.pumpAndSettle();

    expect(find.text('Hello'), findsOneWidget);
    expect(find.text('Puzzle'), findsOneWidget);
    expect(find.textContaining('v1.0.0'), findsNWidgets(2));
  });

  testWidgets('the Updates segment shows the old and new version', (
    tester,
  ) async {
    final adapter = _FakeAdapter((_, _) => _list(_apps));
    final library = FakeMiniAppLibrary(
      entries: [
        fakeLibraryEntry(
          appId: 'qchat.hello',
          name: 'Hello',
          latestVersion: '1.1.0',
        ),
      ],
    );
    MiniAppLibraryEntry? opened;

    await tester.pumpWidget(
      _harness(
        StoreApi(_dio(adapter)),
        library: library,
        onOpenInstalled: (entry) => opened = entry,
      ),
    );
    await _load(tester);

    await tester.tap(find.text('Updates'));
    await tester.pumpAndSettle();

    expect(find.textContaining('v1.0.0 → v1.1.0'), findsOneWidget);

    await tester.tap(find.text('Hello'));
    await tester.pumpAndSettle();

    expect(opened?.appId, 'qchat.hello');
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
        (widget) => widget is QChatIconButton && widget.icon == 'download',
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
        (widget) => widget is QChatIconButton && widget.icon == 'download',
      ),
    );
    expect(opened, isTrue);
  });
}
