import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/core/design_system/components.dart';
import 'package:qchat/features/miniapps_host/miniapp_host_screen.dart';
import 'package:qchat/features/miniapps_store/store_app_icon.dart';

import 'test_app.dart';

Future<void> _pumpHost(
  WidgetTester tester, {
  VoidCallback? onAbout,
  bool started = false,
  bool busy = false,
  String? errorCode,
  String? errorMessage,
}) async {
  await tester.pumpWidget(
    qchatHarness(
      MiniAppHostScreen(
        title: 'Hello',
        icon: const StoreAppIcon(
          appId: 'qchat.hello',
          name: 'Hello',
          iconUrl: '',
          size: 50,
        ),
        onAbout: onAbout,
        started: started,
        busy: busy,
        errorCode: errorCode,
        errorMessage: errorMessage,
        child: const SizedBox.expand(key: Key('miniAppNativeView')),
      ),
    ),
  );
  // Not pumpAndSettle: the starting screen's dot orbits forever while the page
  // has not announced ready.
  await tester.pump();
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

  testWidgets('a started page drops the starting card', (tester) async {
    await _pumpHost(tester, started: true);

    expect(find.text('Hello'), findsNothing);
    expect(find.byKey(const Key('miniAppsStartingDot')), findsNothing);
    expect(find.byType(QChatCapsule), findsOneWidget);
  });

  testWidgets('a page opening after launch shows the host loading', (
    tester,
  ) async {
    await _pumpHost(tester, started: true, busy: true);

    // WeChat's HUD: the host's standard loading in a dark tile with its label,
    // floating over the page that is still on screen, not the starting card's
    // orbit dot and not a bespoke animation.
    expect(find.byType(QChatLoading), findsOneWidget);
    expect(find.text('Loading'), findsOneWidget);
    expect(find.byKey(const Key('miniAppNativeView')), findsOneWidget);
    expect(find.byKey(const Key('miniAppsStartingDot')), findsNothing);
    expect(find.text('Hello'), findsNothing);
    expect(find.byType(QChatCapsule), findsOneWidget);
  });

  testWidgets('the loading gives way to the painted page', (tester) async {
    await _pumpHost(tester, started: true);

    expect(find.byType(QChatLoading), findsNothing);
  });

  testWidgets('the capsule menu reaches the about page', (tester) async {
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

  testWidgets('a native failure shows the code instead of a blank page', (
    tester,
  ) async {
    await _pumpHost(
      tester,
      errorCode: 'LAUNCH_PACKAGE_UNREADABLE',
      errorMessage: 'The installed bundle has no manifest.json.',
    );

    expect(find.text('LAUNCH_PACKAGE_UNREADABLE'), findsOneWidget);
    expect(
      find.text('The installed bundle has no manifest.json.'),
      findsOneWidget,
    );
    expect(find.byType(QChatButton), findsOneWidget);
    expect(find.byKey(const Key('miniAppsStartingDot')), findsNothing);
  });
}
