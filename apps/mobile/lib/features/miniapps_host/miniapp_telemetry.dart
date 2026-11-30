/// The six telemetry events from ADR 033 and the bounded, drop-on-failure
/// buffer the host fills before flushing them to `/api/v1/analytics/events`.
///
/// The contract is the server's, not the app's: `packages/miniapp-contracts/
/// src/telemetry.ts` accepts exactly these six names and caps the version at 32
/// characters, the error code at 80 and the claimed duration at ten minutes.
/// This file mirrors those caps so a bad value is trimmed here instead of
/// making the whole batch fail on the server.
///
/// Nothing here touches Flutter, Dio or the filesystem: the screen and the
/// install pipeline call [MiniAppTelemetry.recordEvent], and the provider in
/// `miniapp_reporting.dart` supplies the authenticated sender.
library;

/// The event names the server accepts (ADR 033 §1).
enum MiniAppTelemetryEventName {
  open('open'),
  launchSuccess('launch_success'),
  launchFailure('launch_failure'),
  downloadFailure('download_failure'),
  updateFailure('update_failure'),
  runtimeError('runtime_error');

  const MiniAppTelemetryEventName(this.wireName);

  /// The exact string in the request body. Never build one by hand.
  final String wireName;
}

/// The package a report is about: the store's `(appId, version, sha256)`.
///
/// The server resolves the package by these three values and rejects anything
/// it did not build (ADR 033 §2), so a report with an empty or malformed digest
/// is never sent.
class MiniAppPackageIdentity {
  const MiniAppPackageIdentity({
    required this.appId,
    required this.version,
    required this.sha256,
  });

  final String appId;
  final String version;
  final String sha256;

  bool get isComplete =>
      appId.trim().isNotEmpty &&
      version.trim().isNotEmpty &&
      _sha256Pattern.hasMatch(sha256.trim().toLowerCase());

  @override
  String toString() => 'MiniAppPackageIdentity($appId $version)';
}

/// One event in the wire shape `/api/v1/analytics/events` accepts.
class MiniAppTelemetryEvent {
  const MiniAppTelemetryEvent({
    required this.identity,
    required this.name,
    this.errorCode = '',
    this.durationMs = 0,
  });

  final MiniAppPackageIdentity identity;
  final MiniAppTelemetryEventName name;
  final String errorCode;
  final int durationMs;

  Map<String, Object?> toJson() => <String, Object?>{
    'appId': identity.appId.trim(),
    'version': _clip(identity.version.trim(), miniAppTelemetryVersionMax),
    'sha256': identity.sha256.trim().toLowerCase(),
    'event': name.wireName,
    'errorCode': _clip(errorCode.trim(), miniAppTelemetryErrorCodeMax),
    'durationMs': durationMs.clamp(0, miniAppTelemetryDurationMaxMs),
  };
}

/// Caps copied from `packages/miniapp-contracts/src/telemetry.ts`.
const int miniAppTelemetryVersionMax = 32;
const int miniAppTelemetryErrorCodeMax = 80;
const int miniAppTelemetryDurationMaxMs = 600000;

/// The most events held before the oldest is dropped.
const int miniAppTelemetryCapacity = 20;

/// Sends one already-validated event body. The provider wires this to the
/// authenticated `QChatClient`.
typedef MiniAppTelemetrySender =
    Future<void> Function(Map<String, Object?> event);

/// An in-memory, bounded queue flushed in one batch.
///
/// `flush` sends the events in order and **drops the rest of the batch** on the
/// first failure: telemetry is best effort and retrying forever would turn a
/// bad network into a background loop. Events recorded while a flush is in
/// flight stay in the queue for the next flush.
class MiniAppTelemetry {
  MiniAppTelemetry({
    required MiniAppTelemetrySender send,
    int capacity = miniAppTelemetryCapacity,
  }) : _send = send,
       _capacity = capacity < 1 ? 1 : capacity;

  final MiniAppTelemetrySender _send;
  final int _capacity;

  final List<Map<String, Object?>> _buffer = <Map<String, Object?>>[];
  Future<void>? _flushTail;
  bool _closed = false;

  /// Events waiting for the next flush.
  int get pending => _buffer.length;

  bool get isClosed => _closed;

  /// Queue one event. Returns false for an incomplete package identity or after
  /// [close]; an event the server would reject is never queued, so it cannot
  /// poison a batch of valid ones.
  bool recordEvent(
    MiniAppTelemetryEventName name,
    MiniAppPackageIdentity identity, {
    String errorCode = '',
    int durationMs = 0,
  }) {
    if (_closed || !identity.isComplete) return false;
    if (_buffer.length >= _capacity) _buffer.removeAt(0);
    _buffer.add(
      MiniAppTelemetryEvent(
        identity: identity,
        name: name,
        errorCode: errorCode,
        durationMs: durationMs,
      ).toJson(),
    );
    return true;
  }

  /// Send everything queued, in order. Never throws.
  Future<void> flush() async {
    final running = _flushTail;
    if (running != null) {
      await running;
      return;
    }
    if (_buffer.isEmpty) return;
    final batch = List<Map<String, Object?>>.of(_buffer);
    _buffer.clear();
    final future = _sendBatch(batch);
    _flushTail = future;
    try {
      await future;
    } finally {
      if (identical(_flushTail, future)) _flushTail = null;
    }
  }

  /// Flush and stop accepting events. Calling it twice is harmless.
  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    await flush();
  }

  Future<void> _sendBatch(List<Map<String, Object?>> batch) async {
    try {
      for (final event in batch) {
        await _send(event);
      }
    } on Object {
      // Best effort: the batch is already out of the queue, so a failed send
      // drops its remainder instead of retrying forever.
    }
  }
}

String _clip(String value, int max) =>
    value.length <= max ? value : value.substring(0, max);

final RegExp _sha256Pattern = RegExp(r'^[a-f0-9]{64}$');
