import 'dart:typed_data';

import 'package:flutter/cupertino.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat_desktop/core/design/qchat_widgets.dart';
import 'package:qchat_desktop/core/media/qchat_media.dart';
import 'package:qchat_desktop/data/demo_data.dart';
import 'package:qchat_desktop/core/theme/qchat_colors.dart';
import 'package:qchat_desktop/core/theme/qchat_theme.dart';
import 'package:qchat_desktop/core/window/qchat_window_service.dart';
import 'package:qchat_desktop/data/app_model.dart';
import 'package:qchat_desktop/data/qchat_api.dart';
import 'package:qchat_desktop/data/qchat_models.dart';
import 'package:qchat_desktop/features/shell/main_shell.dart';
import 'package:qchat_desktop/features/settings/settings_window.dart';
import 'package:qchat_desktop/features/login/login_window.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:qchat_desktop/app/qchat_app.dart';

Widget _host(Widget child) => QChatTheme(
  dark: false,
  child: Directionality(
    textDirection: TextDirection.ltr,
    child: Overlay(initialEntries: [OverlayEntry(builder: (_) => child)]),
  ),
);

void main() {
  testWidgets('QChatButton reports taps without Material', (tester) async {
    var taps = 0;
    await tester.pumpWidget(
      _host(
        Center(
          child: QChatButton(text: 'Send', primary: true, onTap: () => taps++),
        ),
      ),
    );

    expect(find.text('Send'), findsOneWidget);
    await tester.tap(find.text('Send'));
    await tester.pump();
    expect(taps, 1);
  });

  testWidgets('hover tints keep their hue at zero alpha', (tester) async {
    await tester.pumpWidget(
      _host(
        Center(
          child: QChatPressable(
            onTap: () {},
            hoverColor: QChatColors.hover,
            child: const SizedBox(width: 80, height: 40),
          ),
        ),
      ),
    );

    BoxDecoration decoration() =>
        tester
                .widget<AnimatedContainer>(find.byType(AnimatedContainer))
                .decoration!
            as BoxDecoration;

    // Idle: fully transparent, but still the hover hue. Fading from
    // `Colors.transparent` (black at alpha 0) would flash dark mid-way.
    final idle = decoration().color!;
    expect(idle.a, 0);
    expect(idle.r, QChatColors.hover.r);
    expect(idle.g, QChatColors.hover.g);
    expect(idle.b, QChatColors.hover.b);

    final gesture = await tester.createGesture(kind: PointerDeviceKind.mouse);
    await gesture.addPointer(location: Offset.zero);
    await tester.pump();
    await gesture.moveTo(tester.getCenter(find.byType(QChatPressable)));
    await tester.pump(const Duration(milliseconds: 250));
    expect(decoration().color, QChatColors.hover);
    await gesture.removePointer();
  });

  testWidgets('a pressable without an action ignores hover', (tester) async {
    await tester.pumpWidget(
      _host(
        Center(
          child: QChatPressable(
            hoverColor: QChatColors.hover,
            child: const SizedBox(width: 80, height: 40),
          ),
        ),
      ),
    );

    final region = tester.widget<MouseRegion>(find.byType(MouseRegion).first);
    expect(region.cursor, SystemMouseCursors.basic);
    expect(region.onEnter, isNull);
    final box = tester.widget<AnimatedContainer>(
      find.byType(AnimatedContainer),
    );
    expect((box.decoration! as BoxDecoration).color!.a, 0);
  });

  testWidgets('QChatSwitch reflects and reports its value', (tester) async {
    var value = false;
    await tester.pumpWidget(
      _host(
        StatefulBuilder(
          builder: (context, setState) => Center(
            child: QChatSwitch(
              value: value,
              onChanged: (next) => setState(() => value = next),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.byType(QChatSwitch));
    await tester.pump();
    expect(value, isTrue);
  });

  testWidgets('the main shell lays out at desktop size', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final model = AppModel(
      settings: const QChatSettings(),
      preferences: await SharedPreferences.getInstance(),
    );
    tester.view.physicalSize = const Size(1200, 760);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      QChatAppScope(
        model: model,
        child: QChatTheme(
          dark: false,
          child: Directionality(
            textDirection: TextDirection.ltr,
            child: MainShell(onLogout: () {}, onOpenSettings: (_) {}),
          ),
        ),
      ),
    );
    await tester.pump();

    expect(find.text('Search'), findsOneWidget);
    expect(find.byType(QChatTitleBar), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the chat pane draws the wallpaper media from the server', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    final model = AppModel(
      settings: const QChatSettings(),
      preferences: await SharedPreferences.getInstance(),
    );
    final chat = model.selectedConversation!;
    chat.wallpaperColor = '';
    chat.wallpaperMediaId = 'media-wallpaper';
    model.selectChat(chat.id);
    tester.view.physicalSize = const Size(1200, 760);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      QChatAppScope(
        model: model,
        child: QChatTheme(
          dark: false,
          child: Directionality(
            textDirection: TextDirection.ltr,
            child: QChatMediaScope(
              // Empty bytes keep the test offline; the point is that the pane
              // asks for the conversation's media id at all.
              load: (_) async => Uint8List(0),
              child: MainShell(onLogout: () {}, onOpenSettings: (_) {}),
            ),
          ),
        ),
      ),
    );
    await tester.pump();

    expect(
      find.byWidgetPredicate(
        (widget) => widget is QChatMediaImage && widget.id == 'media-wallpaper',
      ),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('the composer input is pinned to the top of its box', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    final model = AppModel(
      settings: const QChatSettings(),
      preferences: await SharedPreferences.getInstance(),
    );
    tester.view.physicalSize = const Size(1200, 760);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      QChatAppScope(
        model: model,
        child: QChatTheme(
          dark: false,
          child: Directionality(
            textDirection: TextDirection.ltr,
            child: MainShell(onLogout: () {}, onOpenSettings: (_) {}),
          ),
        ),
      ),
    );
    await tester.pump();

    final field = tester.widget<CupertinoTextField>(
      find.byWidgetPredicate(
        (widget) => widget is CupertinoTextField && widget.maxLines == null,
      ),
    );
    expect(field.textAlignVertical, TextAlignVertical.top);
    expect(field.placeholder, isNull);
  });

  testWidgets('outgoing bubbles use the account avatar, not the contact one', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    final model = AppModel(
      settings: const QChatSettings(),
      preferences: await SharedPreferences.getInstance(),
    );
    tester.view.physicalSize = const Size(1200, 760);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      QChatAppScope(
        model: model,
        child: QChatTheme(
          dark: false,
          child: Directionality(
            textDirection: TextDirection.ltr,
            child: MainShell(onLogout: () {}, onOpenSettings: (_) {}),
          ),
        ),
      ),
    );
    await tester.pump();

    final outgoing = tester.widget<QChatAvatar>(
      find.byKey(const ValueKey('message-avatar-m1')),
    );
    expect(outgoing.asset, qchatSelfAvatar);
    expect(outgoing.asset, isNot(model.selectedConversation!.avatar));
  });

  testWidgets('every section builds without layout errors', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final model = AppModel(
      settings: const QChatSettings(),
      preferences: await SharedPreferences.getInstance(),
    );
    tester.view.physicalSize = const Size(1200, 760);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      QChatAppScope(
        model: model,
        child: QChatTheme(
          dark: false,
          child: Directionality(
            textDirection: TextDirection.ltr,
            child: MainShell(onLogout: () {}, onOpenSettings: (_) {}),
          ),
        ),
      ),
    );
    await tester.pump();

    for (final section in AppSection.values) {
      model.setSection(section);
      await tester.pump();
      expect(tester.takeException(), isNull, reason: section.name);
    }
  });

  testWidgets('the settings window builds every panel', (tester) async {
    tester.view.physicalSize = const Size(900, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      _host(
        SettingsWindow(
          settings: const QChatSettings(),
          userName: 'Me',
          initialPanel: 'account',
        ),
      ),
    );
    await tester.pump();
    expect(find.byType(SettingsWindow), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the login window builds', (tester) async {
    tester.view.physicalSize = const Size(400, 560);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      _host(
        LoginWindow(
          initiallyDark: false,
          onAuthenticated: ({transferOnly = false}) async {},
        ),
      ),
    );
    await tester.pump();
    expect(find.byType(LoginWindow), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the account form submits the credentials', (tester) async {
    tester.view.physicalSize = const Size(400, 560);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    String? submittedId;
    String? submittedPassword;
    var authenticated = 0;
    await tester.pumpWidget(
      _host(
        LoginWindow(
          onSignIn: (identifier, password) async {
            submittedId = identifier;
            submittedPassword = password;
            return null;
          },
          onAuthenticated: ({transferOnly = false}) async {
            authenticated++;
          },
        ),
      ),
    );
    await tester.pump();

    final fields = find.byType(CupertinoTextField);
    expect(fields, findsNWidgets(2));
    await tester.enterText(fields.at(0), 'quyet');
    await tester.enterText(fields.at(1), 'secret');
    await tester.tap(find.text('Sign In'));
    await tester.pump();
    await tester.pump();

    expect(submittedId, 'quyet');
    expect(submittedPassword, 'secret');
    expect(authenticated, 1);
    expect(tester.takeException(), isNull);
  });

  testWidgets('a rejected sign-in stays on the form', (tester) async {
    tester.view.physicalSize = const Size(400, 560);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    var authenticated = 0;
    await tester.pumpWidget(
      _host(
        LoginWindow(
          onSignIn: (identifier, password) async =>
              'Incorrect account or password.',
          onAuthenticated: ({transferOnly = false}) async {
            authenticated++;
          },
        ),
      ),
    );
    await tester.pump();

    final fields = find.byType(CupertinoTextField);
    await tester.enterText(fields.at(0), 'quyet');
    await tester.enterText(fields.at(1), 'wrong');
    await tester.tap(find.text('Sign In'));
    await tester.pump();
    await tester.pump();

    expect(authenticated, 0);
    expect(find.text('Incorrect account or password.'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the native window root paints every window kind', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1000, 760);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    for (final kind in QChatWindowKind.values) {
      SharedPreferences.setMockInitialValues({});
      final model = AppModel(
        settings: const QChatSettings(),
        preferences: await SharedPreferences.getInstance(),
      );
      await tester.pumpWidget(
        QChatWindowApp(kind: kind, model: model, initiallyLoggedIn: true),
      );
      await tester.pump(const Duration(milliseconds: 200));
      expect(tester.takeException(), isNull, reason: kind.name);
      expect(find.byType(QChatWindowApp), findsOneWidget);
      // The window root must produce a real route, otherwise the native window
      // stays blank; a missing pageRouteBuilder used to blank the app.
      expect(
        find.byType(MainShell),
        kind == QChatWindowKind.main ? findsOne : findsNothing,
      );
    }
  });

  test('clearing one conversation leaves the rest intact', () async {
    SharedPreferences.setMockInitialValues({});
    final model = AppModel(
      settings: const QChatSettings(),
      preferences: await SharedPreferences.getInstance(),
    );
    final target = model.conversations.firstWhere((c) => c.id == 'love');
    final other = model.conversations.firstWhere(
      (c) => c.id == 'service-accounts',
    );

    model.clearChat(target.id);

    expect(target.messages, isEmpty);
    expect(target.preview, isEmpty);
    expect(other.messages, isNotEmpty);
  });

  test('a server-backed model does not show the demo inbox', () async {
    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();
    final model = AppModel(
      settings: const QChatSettings(),
      preferences: preferences,
      api: QChatApi(preferences: preferences),
    );

    expect(model.isRemote, isTrue);
    expect(model.conversations, isEmpty);
    expect(model.contacts, isEmpty);
    expect(model.selectedConversation, isNull);
    expect(model.selectedContact, isNull);
  });
}
