import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/core/design_system/components.dart';
import 'package:qchat/features/miniapps_host/miniapp_host_screen.dart';
import 'package:qchat/features/miniapps_host/miniapp_service_host.dart';
import 'package:qchat/features/miniapps_store/store_app_icon.dart';

import 'test_app.dart';

/// The platform view is a native surface; the test only needs it to exist so
/// the chrome above it (the capsule, the starting screen) can be pumped.
void _mockPlatformViews(WidgetTester tester) {
  final messenger = tester.binding.defaultBinaryMessenger;
  messenger.setMockMethodCallHandler(
    SystemChannels.platform_views,
    (call) async => call.method == 'create' ? 0 : null,
  );
  addTearDown(
    () => messenger.setMockMethodCallHandler(
      SystemChannels.platform_views,
      null,
    ),
  );
}

Future<void> _pumpHost(
  WidgetTester tester, {
  VoidCallback? onAbout,
  MiniAppPageMeta? pageMeta,
}) async {
  // MiniAppWebView picks its platform view from the target platform; the test
  // host is Windows, which has no view at all.
  debugDefaultTargetPlatformOverride = TargetPlatform.android;
  _mockPlatformViews(tester);
  await tester.pumpWidget(
    qchatHarness(
      MiniAppHostScreen(
        appId: 'qchat.hello',
        version: '1.2.0',
        route: 'pages/index/index',
        sessionId: 'session_test',
        pageId: 'p1',
        title: 'Hello',
        icon: const StoreAppIcon(
          appId: 'qchat.hello',
          name: 'Hello',
          iconUrl: '',
          size: 68,
        ),
        onAbout: onAbout,
        pageMeta: pageMeta,
      ),
    ),
  );
  // Not pumpAndSettle: the starting screen's dot breathes forever while the
  // page has not announced view.ready.
  await tester.pump();
  debugDefaultTargetPlatformOverride = null;
}

void main() {
  testWidgets('a starting Mini App is full screen with the icon and its name', (
    tester,
  ) async {
    await _pumpHost(tester);

    final media = tester.view.physicalSize / tester.view.devicePixelRatio;
    final host = tester.getRect(find.byType(MiniAppHostScreen));
    expect(host.size, media);
    expect(find.text('Hello'), findsOneWidget);
    expect(find.byType(StoreAppIcon), findsOneWidget);
    expect(find.byType(QChatCapsule), findsOneWidget);

    // No title bar: the capsule is the only host control on the screen.
    expect(find.byType(QChatAppBar), findsNothing);
  });

  testWidgets('the starting dot travels around the icon ring', (tester) async {
    await _pumpHost(tester);

    final dot = find.byKey(const Key('miniAppsStartingDot'));
    expect(dot, findsOneWidget);

    final first = tester.getCenter(dot);
    await tester.pump(const Duration(milliseconds: 375));
    final second = tester.getCenter(dot);

    // It orbits instead of pulsing: after a quarter turn it is somewhere else.
    expect(second, isNot(first));
    // And it stays in the padding between the icon and the ring border.
    final centre = tester.getCenter(find.byType(StoreAppIcon));
    expect((second - centre).distance, inInclusiveRange(26, 32));
  });

  testWidgets('the capsule menu reaches the about page and closes', (
    tester,
  ) async {
    var about = 0;
    await _pumpHost(tester, onAbout: () => about += 1);

    final capsule = tester.getCenter(find.byType(QChatCapsule));
    await tester.tapAt(capsule - const Offset(20, 0));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 260));

    expect(find.text('About this mini program'), findsOneWidget);
    expect(find.text('Close mini program'), findsOneWidget);

    await tester.tap(find.text('About this mini program'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 260));

    expect(about, 1);
  });

  testWidgets('page-meta paints the surface behind the WebView', (tester) async {
    await _pumpHost(
      tester,
      pageMeta: const MiniAppPageMeta(backgroundColor: '#101010'),
    );

    final box = tester.widget<ColoredBox>(find.byType(ColoredBox).first);
    expect(box.color, const Color(0xFF101010));
  });

  testWidgets('page-meta text style names the status bar glyph colour', (
    tester,
  ) async {
    await _pumpHost(
      tester,
      pageMeta: const MiniAppPageMeta(
        navigationBarBackgroundColor: '#ffffff',
        navigationBarTextStyle: 'white',
      ),
    );

    final region = tester.widget<AnnotatedRegion<SystemUiOverlayStyle>>(
      find.byType(AnnotatedRegion<SystemUiOverlayStyle>),
    );
    // WeChat names the text, not the bar: white text means light glyphs.
    expect(region.value.statusBarIconBrightness, Brightness.light);
  });

  testWidgets('a dark page-meta surface derives light status bar glyphs', (
    tester,
  ) async {
    await _pumpHost(
      tester,
      pageMeta: const MiniAppPageMeta(backgroundColor: '#101010'),
    );

    final region = tester.widget<AnnotatedRegion<SystemUiOverlayStyle>>(
      find.byType(AnnotatedRegion<SystemUiOverlayStyle>),
    );
    expect(region.value.statusBarBrightness, Brightness.dark);
    expect(region.value.statusBarIconBrightness, Brightness.light);
  });

  testWidgets('a malformed page-meta colour falls back to the QChat surface', (
    tester,
  ) async {
    await _pumpHost(tester);
    final fallback = tester.widget<ColoredBox>(find.byType(ColoredBox).first);

    await _pumpHost(
      tester,
      pageMeta: const MiniAppPageMeta(backgroundColor: 'not-a-colour'),
    );
    final box = tester.widget<ColoredBox>(find.byType(ColoredBox).first);
    expect(box.color, fallback.color);
  });
}
