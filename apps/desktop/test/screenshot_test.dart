// Renders the desktop windows to PNG files so the layout can be inspected
// without a Visual Studio toolchain:
//
//   flutter test test/screenshot_test.dart --update-goldens
//
// The images are written to test/goldens/. They are a development aid, not an
// assertion: the build workflow uploads them for review.
import 'dart:io';

import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat_desktop/app/qchat_app.dart';
import 'package:qchat_desktop/core/theme/qchat_theme.dart';
import 'package:qchat_desktop/data/app_model.dart';
import 'package:qchat_desktop/data/qchat_models.dart';
import 'package:qchat_desktop/features/login/login_window.dart';
import 'package:qchat_desktop/features/settings/settings_window.dart';
import 'package:qchat_desktop/features/shell/main_shell.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _segoeFiles = [
  'C:/Windows/Fonts/segoeui.ttf',
  'C:/Windows/Fonts/segoeuib.ttf',
  'C:/Windows/Fonts/segoeuisl.ttf',
  'C:/Windows/Fonts/segoeuil.ttf',
];

Future<void> _loadFonts() async {
  final segoe = FontLoader('Segoe UI');
  var loadedSegoe = false;
  for (final path in _segoeFiles) {
    final file = File(path);
    if (!file.existsSync()) continue;
    final bytes = await file.readAsBytes();
    segoe.addFont(Future.value(ByteData.sublistView(bytes)));
    loadedSegoe = true;
  }
  if (loadedSegoe) await segoe.load();

  // Chinese demo names need a CJK face; QChatTheme lists it as a fallback.
  for (final path in [
    'C:/Windows/Fonts/msyh.ttc',
    'C:/Windows/Fonts/msyh.ttf',
  ]) {
    final file = File(path);
    if (!file.existsSync()) continue;
    final bytes = await file.readAsBytes();
    await (FontLoader(
      'Microsoft YaHei',
    )..addFont(Future.value(ByteData.sublistView(bytes)))).load();
    break;
  }

  // Line icons come from the Lucide package font, which a test does not load
  // on its own. Package fonts are keyed by their package-qualified family.
  const lucideAsset = 'packages/lucide_icons_flutter/assets/lucide.ttf';
  for (final family in const [
    'Lucide',
    'packages/lucide_icons_flutter/Lucide',
  ]) {
    try {
      final lucide = FontLoader(family)..addFont(rootBundle.load(lucideAsset));
      await lucide.load();
    } catch (_) {
      // Only the screenshots lose their icons if the asset path changes.
    }
  }
}

/// Renders [finder] into `test/goldens/<name>.png` when the suite runs with
/// `--update-goldens`, and otherwise only checks that the frame built cleanly.
///
/// Golden pixels depend on fonts and rasteriser versions, so a plain
/// `flutter test` must never fail on them. The CI job regenerates the images
/// and uploads them for review instead of comparing pixels.
Future<void> _capture(WidgetTester tester, Finder finder, String name) async {
  expect(tester.takeException(), isNull, reason: name);
  if (!autoUpdateGoldenFiles) return;
  await expectLater(finder, matchesGoldenFile('goldens/$name.png'));
}

void _sizeTo(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

Future<void> _pumpShell(
  WidgetTester tester, {
  Size size = const Size(960, 700),
  bool dark = false,
}) async {
  SharedPreferences.setMockInitialValues({});
  final model = AppModel(
    settings: QChatSettings(
      appearance: dark ? QChatAppearance.dark : QChatAppearance.light,
    ),
    preferences: await SharedPreferences.getInstance(),
  );
  _sizeTo(tester, size);
  await tester.pumpWidget(
    QChatAppScope(
      model: model,
      child: QChatTheme(
        dark: dark,
        child: Directionality(
          textDirection: TextDirection.ltr,
          child: MainShell(onLogout: () {}, onOpenSettings: (_) {}),
        ),
      ),
    ),
  );
  await tester.pump(const Duration(milliseconds: 400));
  await tester.runAsync(() async {
    for (final asset in const [
      'assets/avatars/me.png',
      'assets/avatars/love.png',
      'assets/avatars/zhang.png',
      'assets/avatars/contact.png',
    ]) {
      await precacheImage(
        AssetImage(asset),
        tester.element(find.byType(MainShell)),
      );
    }
  });
  await tester.pump(const Duration(milliseconds: 400));
}

void main() {
  setUpAll(_loadFonts);

  testWidgets('shell light', (tester) async {
    await _pumpShell(tester);
    await _capture(tester, find.byType(MainShell), 'shell_light');
  });

  testWidgets('shell dark', (tester) async {
    await _pumpShell(tester, dark: true);
    await _capture(tester, find.byType(MainShell), 'shell_dark');
  });

  testWidgets('settings window', (tester) async {
    _sizeTo(tester, const Size(728, 688));
    await tester.pumpWidget(
      QChatTheme(
        dark: false,
        child: Directionality(
          textDirection: TextDirection.ltr,
          child: SettingsWindow(
            settings: const QChatSettings(),
            userName: '爱你',
            initialPanel: 'account',
          ),
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 400));
    await _capture(tester, find.byType(SettingsWindow), 'settings_light');
  });

  testWidgets('login window', (tester) async {
    _sizeTo(tester, const Size(400, 560));
    await tester.pumpWidget(
      QChatTheme(
        dark: false,
        child: Directionality(
          textDirection: TextDirection.ltr,
          child: LoginWindow(
            initiallyDark: false,
            onAuthenticated: ({bool transferOnly = false}) async {},
          ),
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 400));
    await tester.runAsync(() async {
      await precacheImage(
        const AssetImage('assets/branding.png'),
        tester.element(find.byType(LoginWindow)),
      );
    });
    await tester.pump(const Duration(milliseconds: 200));
    await _capture(tester, find.byType(LoginWindow), 'login_light');
  });
}
