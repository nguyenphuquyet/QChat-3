/// Riverpod wiring for Mini App telemetry and crash reporting.
///
/// Both send through the authenticated `QChatClient.dio`, so every request
/// carries the QChat session the server requires for `/api/v1/analytics/events`
/// and `/api/v1/crashes` (ADR 033 §2). The client, not the screen, owns the
/// bearer; no token is read here.
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import 'miniapp_crash_reporter.dart';
import 'miniapp_telemetry.dart';

/// Relative to `QChatClient.dio`, whose `baseUrl` already ends in `/api`.
/// Writing `/api/v1/...` here sends `/api/api/v1/...`, which the legacy
/// catch-all rejects with 401, so reports silently never arrived.
const String miniAppTelemetryPath = '/v1/analytics/events';
const String miniAppCrashPath = '/v1/crashes';

/// One bounded telemetry buffer for the process.
final miniAppTelemetryProvider = Provider<MiniAppTelemetry>((ref) {
  final dio = ref.read(clientProvider).dio;
  final telemetry = MiniAppTelemetry(
    send: (event) async {
      await dio.post<Object?>(miniAppTelemetryPath, data: event);
    },
  );
  ref.onDispose(() => unawaited(telemetry.close()));
  return telemetry;
});

/// The crash hooks, installed once from `main` and restored on container
/// disposal. Off Android/iOS the platform string is the host OS, capped by the
/// contract; the routes themselves still need a signed-in session.
final miniAppCrashReporterProvider = Provider<MiniAppCrashReporter>((ref) {
  final dio = ref.read(clientProvider).dio;
  final reporter = MiniAppCrashReporter(
    platform: Platform.isAndroid
        ? 'android'
        : Platform.isIOS
        ? 'ios'
        : Platform.operatingSystem,
    send: (crash) async {
      await dio.post<Object?>(miniAppCrashPath, data: crash);
    },
  );
  ref.onDispose(reporter.uninstall);
  return reporter;
});
