import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/design_system/components.dart';
import '../../core/localization/strings.dart';
import '../calls/call_controller.dart';

/// The payload a finished call leaves in the conversation.
///
/// The realtime worker writes it as a normal `CALL` message, so it reaches
/// every device through the outbox exactly like a chat message and shows up in
/// the conversation list preview.
class CallRecord {
  const CallRecord({
    required this.video,
    required this.status,
    required this.duration,
  });

  final bool video;

  /// `ENDED`, `MISSED`, `REJECTED`, `CANCELED`, `BUSY` or `FAILED`.
  final String status;
  final Duration duration;

  bool get missed => switch (status) {
    'MISSED' || 'REJECTED' || 'BUSY' || 'FAILED' => true,
    _ => false,
  };

  static CallRecord? parse(Object? text) {
    if (text is! String || text.isEmpty) return null;
    try {
      final raw = jsonDecode(text);
      if (raw is! Map) return null;
      return CallRecord(
        video: raw['kind']?.toString() == 'VIDEO',
        status: (raw['status']?.toString() ?? 'ENDED').toUpperCase(),
        duration: Duration(
          seconds: ((raw['duration'] as num?)?.toInt() ?? 0)
              .clamp(0, 86400)
              .toInt(),
        ),
      );
    } on Object {
      return null;
    }
  }
}

String callRecordTitle(BuildContext context, CallRecord record) =>
    tr(context, record.video ? 'callRecordVideo' : 'callRecordAudio');

String callRecordStatus(BuildContext context, CallRecord record) {
  return switch (record.status) {
    'MISSED' => tr(context, 'callRecordMissed'),
    'REJECTED' => tr(context, 'callRecordRejected'),
    'CANCELED' => tr(context, 'callRecordCanceled'),
    'BUSY' => tr(context, 'callRecordBusy'),
    'FAILED' => tr(context, 'callRecordFailed'),
    _ =>
      record.duration.inSeconds > 0
          ? _duration(record.duration)
          : tr(context, 'callRecordEnded'),
  };
}

/// One-line summary for the conversation list and search results.
String callRecordPreview(BuildContext context, Object? text) {
  final record = CallRecord.parse(text);
  if (record == null) return tr(context, 'call');
  return '${callRecordTitle(context, record)} · '
      '${callRecordStatus(context, record)}';
}

/// A call log inside the chat, drawn instead of the message's JSON payload.
class CallMessageCard extends ConsumerWidget {
  const CallMessageCard({
    super.key,
    required this.record,
    required this.conversationId,
  });

  final CallRecord record;
  final String conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final color = record.missed ? QChatColors.danger : QChatColors.green;
    return Semantics(
      button: true,
      label:
          '${callRecordTitle(context, record)}, '
          '${callRecordStatus(context, record)}',
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => ref
            .read(callControllerProvider)
            .dial(conversationId, video: record.video),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 1),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              QChatIcon(
                record.video ? 'videoCall' : 'call',
                size: 22,
                color: color,
              ),
              const SizedBox(width: 9),
              Flexible(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      callRecordTitle(context, record),
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w500,
                        height: 1.2,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      callRecordStatus(context, record),
                      style: TextStyle(
                        fontSize: 12,
                        height: 1.2,
                        color: record.missed
                            ? QChatColors.danger
                            : QChatColors.muted,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

String _duration(Duration value) {
  final hours = value.inHours;
  final minutes = value.inMinutes.remainder(60).toString().padLeft(2, '0');
  final seconds = value.inSeconds.remainder(60).toString().padLeft(2, '0');
  return hours > 0 ? '$hours:$minutes:$seconds' : '$minutes:$seconds';
}
