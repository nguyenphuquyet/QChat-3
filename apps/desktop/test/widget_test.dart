import 'package:flutter/cupertino.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat_desktop/core/design/qchat_widgets.dart';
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
