import 'package:flutter/cupertino.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat_desktop/core/localization/strings.dart';
import 'package:qchat_desktop/core/theme/qchat_theme.dart';
import 'package:qchat_desktop/data/qchat_models.dart';
import 'package:qchat_desktop/features/chats/call_record.dart';

Widget _host(String language, Widget child) => QChatTheme(
  dark: false,
  language: language,
  child: Directionality(textDirection: TextDirection.ltr, child: child),
);

void main() {
  test('a CALL payload becomes a typed record', () {
    final record = QChatCallRecord.parse(
      '{"callId":"abc","kind":"VIDEO","status":"CANCELED","duration":0}',
    );
    expect(record, isNotNull);
    expect(record!.video, isTrue);
    expect(record.status, 'CANCELED');
    expect(record.duration, Duration.zero);
    expect(record.missed, isFalse);

    final ended = QChatCallRecord.parse(
      '{"kind":"AUDIO","status":"ENDED","duration":95}',
    );
    expect(ended!.video, isFalse);
    expect(ended.duration, const Duration(minutes: 1, seconds: 35));
    expect(
      QChatCallRecord.parse('plain text'),
      isNull,
      reason: 'text messages must not be mistaken for call payloads',
    );
  });

  testWidgets('call bubbles never render the raw JSON payload', (tester) async {
    late String vietnamese;
    late String chinese;
    final record = QChatCallRecord.parse(
      '{"callId":"abc","kind":"VIDEO","status":"CANCELED","duration":0}',
    )!;

    Widget capture(String language, void Function(String) sink) => _host(
      language,
      Builder(
        builder: (context) {
          sink(callRecordPreview(context, record));
          return const SizedBox.shrink();
        },
      ),
    );

    await tester.pumpWidget(capture('vi', (value) => vietnamese = value));
    await tester.pumpWidget(capture('zh', (value) => chinese = value));

    expect(vietnamese, 'Gọi video · Đã huỷ');
    expect(chinese, '视频通话 · 已取消');
    expect(vietnamese, isNot(contains('callId')));
  });

  testWidgets('weekdays and preview labels follow the window language', (
    tester,
  ) async {
    late String weekday;
    late String preview;
    late BuildContext captured;
    await tester.pumpWidget(
      _host(
        'vi',
        Builder(
          builder: (context) {
            captured = context;
            weekday = trDate(context, 'Thu');
            preview = trPreview(context, '[Photo]');
            return const SizedBox.shrink();
          },
        ),
      ),
    );
    expect(weekday, 'T5');
    expect(preview, '[Ảnh]');

    // Real message text is never treated as a translation key.
    expect(trPreview(captured, 'hello'), 'hello');
    expect(trDate(captured, '14:05'), '14:05');
  });
}
