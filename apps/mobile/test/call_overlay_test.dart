import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:livekit_client/livekit_client.dart';
import 'package:qchat/core/network/client.dart';
import 'package:qchat/features/calls/call_controller.dart';
import 'package:qchat/features/calls/call_screen.dart';
import 'package:qchat/features/chats/call_message.dart';

import 'test_app.dart';

Future<CallController> pumpCall(
  WidgetTester tester,
  void Function(CallController) setup, {
  Locale locale = const Locale('en'),
}) async {
  final controller = CallController.forTest();
  setup(controller);
  addTearDown(controller.dispose);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [callControllerProvider.overrideWithValue(controller)],
      child: qchatHarness(
        CallHost(child: const ColoredBox(color: Color(0xff123456))),
        locale: locale,
      ),
    ),
  );
  await tester.pump();
  return controller;
}

void main() {
  test('an incoming offer starts the ringing phase', () async {
    final client = QChatClient();
    final controller = CallController(client);
    addTearDown(() {
      controller.dispose();
      client.dispose();
    });

    client.callOffers.add({
      'callId': '2f5c1a3e-0000-4000-8000-000000000001',
      'callerId': '2f5c1a3e-0000-4000-8000-000000000002',
      'kind': 'VIDEO',
      'data': '{}',
    });
    await Future<void>.delayed(Duration.zero);

    expect(controller.phase, CallPhase.incoming);
    expect(controller.video, isTrue);
    expect(controller.peerId, '2f5c1a3e-0000-4000-8000-000000000002');
    expect(controller.callId, '2f5c1a3e-0000-4000-8000-000000000001');
  });

  testWidgets('no call leaves the app untouched', (tester) async {
    await pumpCall(tester, (_) {});
    expect(find.byType(CallHost), findsOneWidget);
    expect(find.text('Decline'), findsNothing);
    expect(find.text('Answer'), findsNothing);
  });

  testWidgets('incoming video call matches the screenshot layout', (
    tester,
  ) async {
    await pumpCall(tester, (controller) {
      controller.phase = CallPhase.incoming;
      controller.video = true;
      controller.peerName = 'Yumi';
    });

    expect(find.text('Yumi'), findsOneWidget);
    expect(find.text('invites you to a video call'), findsOneWidget);
    expect(find.text('Decline'), findsOneWidget);
    expect(find.text('Answer'), findsOneWidget);
    expect(find.text('Accept with voice'), findsOneWidget);
  });

  testWidgets('incoming call is translated to Vietnamese', (tester) async {
    await pumpCall(tester, (controller) {
      controller.phase = CallPhase.incoming;
      controller.video = true;
      controller.peerName = 'Yumi';
    }, locale: const Locale('vi'));

    expect(find.text('mời bạn vào cuộc gọi video'), findsOneWidget);
    expect(find.text('Từ chối'), findsOneWidget);
    expect(find.text('Chấp nhận'), findsOneWidget);
    expect(find.text('Chấp nhận giọng nói'), findsOneWidget);
  });

  testWidgets('outgoing voice call shows mic, cancel and speaker', (
    tester,
  ) async {
    await pumpCall(tester, (controller) {
      controller.phase = CallPhase.outgoing;
      controller.peerName = 'Lê Thị Mỹ Linh';
    });

    expect(find.text('Lê Thị Mỹ Linh'), findsOneWidget);
    expect(find.text('Waiting for an answer…'), findsOneWidget);
    expect(find.text('Microphone on'), findsOneWidget);
    expect(find.text('Cancel'), findsOneWidget);
    expect(find.text('Speaker off'), findsOneWidget);
  });

  testWidgets('active video call shows the timer and video controls', (
    tester,
  ) async {
    await pumpCall(tester, (controller) {
      controller.phase = CallPhase.active;
      controller.video = true;
      controller.videoVisible = true;
      controller.elapsed = const Duration(minutes: 2, seconds: 37);
      controller.peerName = 'AI Agent';
    });

    expect(find.text('02:37'), findsOneWidget);
    expect(find.text('Switch to voice call'), findsOneWidget);
    expect(find.text('Hang up'), findsOneWidget);
    expect(find.text('Switch camera'), findsOneWidget);
  });

  testWidgets('minimised call keeps only the floating window', (tester) async {
    await pumpCall(tester, (controller) {
      controller.phase = CallPhase.active;
      controller.video = true;
      controller.elapsed = const Duration(minutes: 2, seconds: 37);
      controller.peerName = 'Yumi';
      controller.minimized = true;
    });

    expect(find.text('Yumi'), findsOneWidget);
    expect(find.text('02:37'), findsOneWidget);
    expect(find.text('Switch camera'), findsNothing);
    expect(find.text('Hang up'), findsNothing);
  });

  testWidgets('a rejected call shows the reason', (tester) async {
    await pumpCall(tester, (controller) {
      controller.phase = CallPhase.outgoing;
      controller.notice = 'callRejected';
      controller.peerName = 'Yumi';
    });

    expect(find.text('Call declined'), findsOneWidget);
  });

  test('the self view mirrors the front camera and not the rear one', () {
    final controller = CallController.forTest();
    addTearDown(controller.dispose);

    // A front-camera preview is mirrored like every phone's selfie preview.
    expect(controller.frontCamera, isTrue);
    expect(controller.selfPreviewMirrorMode, VideoViewMirrorMode.mirror);

    // The rear camera shows the world: mirroring it would flip the frame.
    controller.frontCamera = false;
    expect(controller.selfPreviewMirrorMode, VideoViewMirrorMode.off);
  });

  test('call log payload parses into a record', () {
    final ended = CallRecord.parse(
      '{"kind":"VIDEO","status":"ENDED","duration":11}',
    )!;
    expect(ended.video, isTrue);
    expect(ended.duration, const Duration(seconds: 11));
    expect(ended.missed, isFalse);

    final missed = CallRecord.parse(
      '{"kind":"AUDIO","status":"MISSED","duration":0}',
    )!;
    expect(missed.video, isFalse);
    expect(missed.missed, isTrue);
    expect(CallRecord.parse('not json'), isNull);
  });

  testWidgets('a call log shows its title and duration in the chat', (
    tester,
  ) async {
    final controller = CallController.forTest();
    addTearDown(controller.dispose);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [callControllerProvider.overrideWithValue(controller)],
        child: qchatHarness(
          const CallMessageCard(
            record: CallRecord(
              video: true,
              status: 'ENDED',
              duration: Duration(minutes: 1, seconds: 11),
            ),
            conversationId: '2f5c1a3e-0000-4000-8000-000000000001',
          ),
        ),
      ),
    );

    expect(find.text('Video call'), findsOneWidget);
    expect(find.text('01:11'), findsOneWidget);
  });
}
