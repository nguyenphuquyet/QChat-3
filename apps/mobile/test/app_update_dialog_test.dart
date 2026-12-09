import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/core/updates/app_update.dart';

import 'test_app.dart';

Widget _host(AppUpdate update) => qchatHarness(
  Builder(
    builder: (context) => Center(
      child: GestureDetector(
        onTap: () => showAppUpdateDialog(context, update),
        child: const Text('open'),
      ),
    ),
  ),
);

const _optional = AppUpdate(
  version: '1.1.1',
  build: 7,
  force: false,
  url: 'https://example.com/qchat.apk',
  notes: '',
);

const _forced = AppUpdate(
  version: '1.2.0',
  build: 8,
  force: true,
  url: 'https://example.com/qchat.apk',
  notes: 'Important fixes.',
);

void main() {
  testWidgets('an optional update can be postponed', (tester) async {
    await tester.pumpWidget(_host(_optional));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    expect(find.text('Update available'), findsOneWidget);
    expect(find.text('Later'), findsOneWidget);
    expect(find.text('Update now'), findsOneWidget);
  });

  testWidgets('a forced update has no postpone action', (tester) async {
    await tester.pumpWidget(_host(_forced));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    expect(find.text('Update available'), findsOneWidget);
    expect(find.textContaining('Important fixes.'), findsOneWidget);
    expect(find.text('Later'), findsNothing);
    expect(find.text('Update now'), findsOneWidget);
  });

  testWidgets('back does not close a forced update', (tester) async {
    await tester.pumpWidget(_host(_forced));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();

    expect(find.text('Update available'), findsOneWidget);
  });
}
