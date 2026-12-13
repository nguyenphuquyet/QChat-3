import 'package:flutter/cupertino.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat_desktop/core/localization/strings.dart';
import 'package:qchat_desktop/core/theme/qchat_theme.dart';
import 'package:qchat_desktop/data/qchat_models.dart';

Widget _host(String language, Widget child) => QChatTheme(
  dark: false,
  language: language,
  child: Directionality(textDirection: TextDirection.ltr, child: child),
);

void main() {
  testWidgets('tr falls back to English and follows the window language', (
    tester,
  ) async {
    late String english;
    late String vietnamese;
    late String chinese;

    Widget label(void Function(String) capture) => Builder(
      builder: (context) {
        capture(tr(context, 'Chats'));
        return const SizedBox.shrink();
      },
    );

    await tester.pumpWidget(_host('en', label((value) => english = value)));
    await tester.pumpWidget(_host('vi', label((value) => vietnamese = value)));
    await tester.pumpWidget(_host('zh', label((value) => chinese = value)));

    expect(english, 'Chats');
    expect(vietnamese, 'Trò chuyện');
    expect(chinese, '聊天');
  });

  testWidgets('trf fills placeholders after translating the template', (
    tester,
  ) async {
    late String value;
    await tester.pumpWidget(
      _host(
        'vi',
        Builder(
          builder: (context) {
            value = trf(context, 'Group · {count} members', {'count': 3});
            return const SizedBox.shrink();
          },
        ),
      ),
    );
    expect(value, 'Nhóm · 3 thành viên');
  });

  test('every UI language resolves to a supported code', () {
    expect(QChatLanguage.vietnamese.code, 'vi');
    expect(QChatLanguage.chinese.code, 'zh');
    expect(QChatLanguage.english.code, 'en');
  });
}
