import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat_desktop/app/qchat_app.dart';
import 'package:qchat_desktop/core/design/qchat_widgets.dart';
import 'package:qchat_desktop/core/theme/qchat_theme.dart';
import 'package:qchat_desktop/data/app_model.dart';
import 'package:qchat_desktop/data/qchat_models.dart';
import 'package:qchat_desktop/features/chats/emoji_text.dart';
import 'package:qchat_desktop/features/chats/wechat_emoji.dart';
import 'package:qchat_desktop/features/shell/main_shell.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('every WeChat emoji picture is bundled with the app', () async {
    // The panel and the message bubbles read these paths directly, so a file
    // that is missing from the bundle shows a broken picture, not an error.
    final manifest = await AssetManifest.loadFromAssetBundle(rootBundle);
    final bundled = manifest.listAssets().toSet();

    expect(wechatEmojiSet, hasLength(109));
    for (final emoji in wechatEmojiSet) {
      expect(bundled, contains(emoji.asset), reason: emoji.code);
    }
  });

  test('a WeChat code becomes a picture and an unknown code stays text', () {
    final spans = emojiSpans('hi [微笑] [not-an-emoji]');
    expect(spans.whereType<WidgetSpan>(), hasLength(1));

    expect(emojiPlainText('hi [微笑] [not-an-emoji]'), 'hi 微笑 [not-an-emoji]');
  });

  testWidgets('the smiley opens the bundled panel and inserts the code', (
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

    final smile = find.byWidgetPredicate(
      (widget) => widget is QChatIconButton && widget.icon == 'smile',
    );
    expect(smile, findsOneWidget);
    await tester.tap(smile);
    await tester.pump();

    final panelPictures = find.byWidgetPredicate(
      (widget) =>
          widget is Image &&
          widget.image is AssetImage &&
          (widget.image as AssetImage).assetName.startsWith('assets/emoji/'),
    );
    expect(panelPictures, findsWidgets);

    final firstEmoji = find.byWidgetPredicate(
      (widget) =>
          widget is Image &&
          widget.image is AssetImage &&
          (widget.image as AssetImage).assetName == wechatEmojiSet.first.asset,
    );
    expect(firstEmoji, findsOneWidget);
    await tester.tap(firstEmoji);
    await tester.pump();

    final field = tester.widget<CupertinoTextField>(
      find.byWidgetPredicate(
        (widget) => widget is CupertinoTextField && widget.maxLines == null,
      ),
    );
    expect(field.controller!.text, wechatEmojiSet.first.token);
    expect(tester.takeException(), isNull);
  });
}
