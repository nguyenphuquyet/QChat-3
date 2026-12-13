import 'package:flutter/widgets.dart';

import '../../core/localization/strings.dart';
import '../../data/qchat_models.dart';

/// Human labels for a [QChatCallRecord], mirroring mobile's call log card.
///
/// The server stores the call as a `CALL` message whose text is JSON. Nothing
/// in the UI should ever show that payload: the bubble and the conversation
/// preview both go through these helpers.
String callRecordTitle(BuildContext context, QChatCallRecord record) =>
    tr(context, record.video ? 'Video Call' : 'Voice Call');

String callRecordStatus(BuildContext context, QChatCallRecord record) {
  return switch (record.status) {
    'MISSED' => tr(context, 'No answer'),
    'REJECTED' => tr(context, 'Declined'),
    'CANCELED' => tr(context, 'Cancelled'),
    'BUSY' => tr(context, 'Line busy'),
    'FAILED' => tr(context, 'Call failed'),
    _ =>
      record.duration.inSeconds > 0
          ? callRecordDuration(record.duration)
          : tr(context, 'Call ended'),
  };
}

String callRecordPreview(BuildContext context, QChatCallRecord record) =>
    '${callRecordTitle(context, record)} · '
    '${callRecordStatus(context, record)}';

String callRecordDuration(Duration value) {
  final hours = value.inHours;
  final minutes = value.inMinutes.remainder(60).toString().padLeft(2, '0');
  final seconds = value.inSeconds.remainder(60).toString().padLeft(2, '0');
  return hours > 0 ? '$hours:$minutes:$seconds' : '$minutes:$seconds';
}
