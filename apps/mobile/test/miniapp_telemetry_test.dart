import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/features/miniapps_host/miniapp_crash_reporter.dart';
import 'package:qchat/features/miniapps_host/miniapp_telemetry.dart';

const _sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

MiniAppPackageIdentity _identity({
  String appId = 'qchat.hello',
  String version = '1.0.0',
  String sha256 = _sha,
}) => MiniAppPackageIdentity(appId: appId, version: version, sha256: sha256);

MiniAppTelemetry _telemetry(
  Future<void> Function(Map<String, Object?> event) send,
  {int capacity = miniAppTelemetryCapacity}
) => MiniAppTelemetry(send: send, capacity: capacity);

void main() {
  group('event payload', () {
    test('matches the /api/v1/analytics/events body', () {
      final event = MiniAppTelemetryEvent(
        identity: _identity(),
        name: MiniAppTelemetryEventName.runtimeError,
        errorCode: 'RUNTIME_CRASH',
        durationMs: 1200,
      ).toJson();

      expect(event.keys, <String>{
        'appId',
        'version',
        'sha256',
        'event',
        'errorCode',
        'durationMs',
      });
      expect(event['appId'], 'qchat.hello');
      expect(event['version'], '1.0.0');
      expect(event['sha256'], _sha);
      expect(event['event'], 'runtime_error');
      expect(event['errorCode'], 'RUNTIME_CRASH');
      expect(event['durationMs'], 1200);
    });

    test('the six wire names are exactly the ADR 033 contract', () {
      expect(
        MiniAppTelemetryEventName.values.map((name) => name.wireName),
        <String>[
          'open',
          'launch_success',
          'launch_failure',
          'download_failure',
          'update_failure',
          'runtime_error',
        ],
      );
    });

    test('trims the version, error code and duration to the contract caps', () {
      final event = MiniAppTelemetryEvent(
        identity: _identity(version: 'v' * 40),
        name: MiniAppTelemetryEventName.open,
        errorCode: 'E' * 100,
        durationMs: miniAppTelemetryDurationMaxMs + 100,
      ).toJson();

      expect(event['version'], 'v' * miniAppTelemetryVersionMax);
      expect(event['errorCode'], 'E' * miniAppTelemetryErrorCodeMax);
      expect(event['durationMs'], miniAppTelemetryDurationMaxMs);
    });

    test('a negative duration is reported as zero', () {
      final event = MiniAppTelemetryEvent(
        identity: _identity(),
        name: MiniAppTelemetryEventName.open,
        durationMs: -5,
      ).toJson();

      expect(event['durationMs'], 0);
    });
  });

  group('buffer', () {
    test('an incomplete package identity is never queued', () async {
      final sent = <Map<String, Object?>>[];
      final telemetry = _telemetry((event) async => sent.add(event));

      expect(
        telemetry.recordEvent(
          MiniAppTelemetryEventName.open,
          _identity(sha256: ''),
        ),
        isFalse,
      );
      expect(
        telemetry.recordEvent(
          MiniAppTelemetryEventName.open,
          _identity(sha256: 'not-a-digest'),
        ),
        isFalse,
      );
      expect(telemetry.pending, 0);

      await telemetry.flush();
      expect(sent, isEmpty);
    });

    test('holds at most twenty events and keeps the newest', () async {
      final sent = <Map<String, Object?>>[];
      final telemetry = _telemetry((event) async => sent.add(event));

      for (var i = 0; i < 25; i++) {
        expect(
          telemetry.recordEvent(
            MiniAppTelemetryEventName.open,
            _identity(version: '1.0.$i'),
          ),
          isTrue,
        );
      }
      expect(telemetry.pending, miniAppTelemetryCapacity);

      await telemetry.flush();
      expect(sent, hasLength(miniAppTelemetryCapacity));
      expect(sent.first['version'], '1.0.5');
      expect(sent.last['version'], '1.0.24');
    });

    test('flushes in order and clears the queue', () async {
      final sent = <Map<String, Object?>>[];
      final telemetry = _telemetry((event) async => sent.add(event));

      telemetry.recordEvent(
        MiniAppTelemetryEventName.open,
        _identity(),
      );
      telemetry.recordEvent(
        MiniAppTelemetryEventName.launchSuccess,
        _identity(),
      );
      await telemetry.flush();

      expect(sent.map((event) => event['event']), <String>[
        'open',
        'launch_success',
      ]);
      expect(telemetry.pending, 0);
    });

    test('a failed flush drops the batch and never retries it', () async {
      var calls = 0;
      final telemetry = _telemetry((event) async {
        calls += 1;
        if (calls == 2) throw StateError('offline');
      });

      for (var i = 0; i < 4; i++) {
        telemetry.recordEvent(
          MiniAppTelemetryEventName.open,
          _identity(version: '1.0.$i'),
        );
      }

      await telemetry.flush();
      expect(calls, 2);
      expect(telemetry.pending, 0);

      await telemetry.flush();
      expect(calls, 2);
    });

    test('events recorded during a flush stay for the next one', () async {
      final gate = Completer<void>();
      final sent = <Map<String, Object?>>[];
      final telemetry = _telemetry((event) async {
        sent.add(event);
        if (sent.length == 1) await gate.future;
      });

      telemetry.recordEvent(MiniAppTelemetryEventName.open, _identity());
      final flushing = telemetry.flush();
      telemetry.recordEvent(
        MiniAppTelemetryEventName.runtimeError,
        _identity(),
        errorCode: 'RUNTIME_CRASH',
      );

      gate.complete();
      await flushing;

      expect(sent, hasLength(1));
      expect(telemetry.pending, 1);

      await telemetry.flush();
      expect(sent, hasLength(2));
      expect(sent.last['event'], 'runtime_error');
    });

    test('close flushes, then refuses new events', () async {
      final sent = <Map<String, Object?>>[];
      final telemetry = _telemetry((event) async => sent.add(event));

      telemetry.recordEvent(MiniAppTelemetryEventName.open, _identity());
      await telemetry.close();

      expect(sent, hasLength(1));
      expect(telemetry.isClosed, isTrue);
      expect(
        telemetry.recordEvent(MiniAppTelemetryEventName.open, _identity()),
        isFalse,
      );
      expect(telemetry.pending, 0);
    });
  });

  group('crash reporter', () {
    test('reports a fixed, stack-free body only for an active package', () async {
      final sent = <Map<String, Object?>>[];
      final reporter = MiniAppCrashReporter(
        platform: 'android',
        send: (crash) async => sent.add(crash),
      );

      await reporter.reportFlutterError(
        FlutterErrorDetails(exception: StateError('secret-token')),
      );
      expect(sent, isEmpty);

      reporter.setActive(_identity());
      await reporter.reportFlutterError(
        FlutterErrorDetails(exception: StateError('secret-token')),
      );

      expect(sent, hasLength(1));
      final crash = sent.single;
      expect(crash.keys, <String>{
        'appId',
        'version',
        'sha256',
        'platform',
        'message',
        'stack',
      });
      expect(crash['appId'], 'qchat.hello');
      expect(crash['version'], '1.0.0');
      expect(crash['sha256'], _sha);
      expect(crash['platform'], 'android');
      expect(crash['message'], miniAppFlutterErrorCode);
      expect(crash['stack'], '');
      expect(crash.toString(), isNot(contains('secret-token')));

      reporter.setActive(null);
      expect(reporter.active, isNull);
    });

    test('reports zone errors with a fixed code', () async {
      final sent = <Map<String, Object?>>[];
      final reporter = MiniAppCrashReporter(
        platform: 'ios',
        send: (crash) async => sent.add(crash),
      );
      reporter.setActive(_identity());

      await reporter.reportZoneError(
        StateError('another secret'),
        StackTrace.current,
      );

      expect(sent.single['message'], miniAppZoneErrorCode);
      expect(sent.single['platform'], 'ios');
      expect(sent.single.toString(), isNot(contains('another secret')));
    });

    test('installs and restores FlutterError.onError', () {
      final previous = FlutterError.onError;
      final reporter = MiniAppCrashReporter(
        send: (crash) async {},
      );

      reporter.install();
      expect(FlutterError.onError, isNot(previous));
      expect(reporter.isInstalled, isTrue);

      reporter.uninstall();
      expect(FlutterError.onError, previous);
      expect(reporter.isInstalled, isFalse);
    });

    test('a failing sender never escapes the hook', () async {
      final reporter = MiniAppCrashReporter(
        send: (crash) async => throw StateError('ingest down'),
      );
      reporter.setActive(_identity());

      await expectLater(
        reporter.reportZoneError(StateError('boom'), StackTrace.current),
        completes,
      );
    });
  });
}
