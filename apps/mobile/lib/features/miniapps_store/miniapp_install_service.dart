import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';

import '../miniapps_host/miniapp_installer.dart';
import '../miniapps_host/miniapp_package.dart';
import '../miniapps_host/miniapp_telemetry.dart';
import 'store_api.dart';

/// One install step, so the screen can say what is happening without guessing.
enum MiniAppInstallStage { downloading, verifying, installing }

/// A download or verification failure the screen can show by code.
///
/// Package-level codes (`PACKAGE_*`) come from `MiniAppPackageError` and are
/// rethrown untouched; this type covers the bytes between the store response and
/// the installer.
class MiniAppInstallFailure implements Exception {
  const MiniAppInstallFailure(this.code, {this.message});

  final String code;
  final String? message;

  @override
  String toString() =>
      'MiniAppInstallFailure($code${message == null ? '' : ': $message'})';
}

/// Fetches a signed URL with a bare client: no interceptor, no session bearer.
typedef MiniAppPackageFetcher =
    Future<Uint8List> Function(String url, int maxBytes);

/// The install action the detail screen calls.
///
/// It is an interface so the screen's state machine (idle → downloading →
/// installing → installed) can be tested without touching the filesystem; the
/// real pipeline is [MiniAppInstallService].
abstract interface class MiniAppInstallerFlow {
  Future<MiniAppInstallResult> install(
    String appId, {
    void Function(MiniAppInstallStage stage)? onStage,
    bool update = false,
  });
}

/// Download → verify → install for one app version.
///
/// The install is deliberately two-stage:
///
/// 1. this class fetches the short-lived signed URL with a **bare** HTTP client,
///    because the QChat bearer must never travel to the storage host, and checks
///    the declared size and `sha256` before the bytes reach the installer;
/// 2. `MiniAppInstaller` re-verifies the ZIP structure, the manifest schema,
///    every file hash and the `minRuntimeVersion` gate, then writes the version
///    atomically. Packages are unsigned (ADR 042).
///
/// A failure at either stage installs nothing and leaves the previously
/// installed version in place. The download response and the manifest must
/// agree on the app id and version; a disagreement is a server bug surfaced as
/// `DOWNLOAD_MISMATCH`, not something to paper over.
class MiniAppInstallService implements MiniAppInstallerFlow {
  MiniAppInstallService({
    required StoreApi api,
    MiniAppInstaller? installer,
    MiniAppPackageFetcher? fetch,
    MiniAppTelemetry? telemetry,
  }) : _api = api,
       _installer = installer ?? MiniAppInstaller(),
       _fetch = fetch ?? downloadPackage,
       _telemetry = telemetry;

  /// The ceiling the contracts use for a package, so a lying server cannot make
  /// the app buffer an unbounded body.
  static const int maxPackageBytes = 32 * 1024 * 1024;

  final StoreApi _api;
  final MiniAppInstaller _installer;
  final MiniAppPackageFetcher _fetch;
  final MiniAppTelemetry? _telemetry;

  @override
  Future<MiniAppInstallResult> install(
    String appId, {
    void Function(MiniAppInstallStage stage)? onStage,
    bool update = false,
  }) async {
    MiniAppPackageIdentity? identity;
    try {
      onStage?.call(MiniAppInstallStage.downloading);
      final download = await _api.download(appId);
      if (download.appId != appId) {
        throw MiniAppInstallFailure(
          'DOWNLOAD_MISMATCH',
          message: 'The store answered for ${download.appId}, not $appId.',
        );
      }
      // From here on the response names a concrete package, so a failure can be
      // reported against a package the server will recognize.
      identity = MiniAppPackageIdentity(
        appId: appId,
        version: download.version,
        sha256: download.sha256,
      );
      if (download.bytes <= 0 || download.bytes > maxPackageBytes) {
        throw MiniAppInstallFailure(
          'DOWNLOAD_TOO_LARGE',
          message: 'The package declares ${download.bytes} bytes.',
        );
      }

      final Uint8List bytes;
      try {
        bytes = await _fetch(download.download.url, download.bytes);
      } on MiniAppInstallFailure {
        rethrow;
      } on DioException catch (error) {
        throw MiniAppInstallFailure('DOWNLOAD_FAILED', message: error.message);
      } on Object catch (error) {
        throw MiniAppInstallFailure('DOWNLOAD_FAILED', message: '$error');
      }

      onStage?.call(MiniAppInstallStage.verifying);
      if (bytes.length != download.bytes) {
        throw MiniAppInstallFailure(
          'DOWNLOAD_SIZE_MISMATCH',
          message: 'Got ${bytes.length} bytes, expected ${download.bytes}.',
        );
      }
      final digest = sha256.convert(bytes).toString();
      if (digest != download.sha256) {
        throw MiniAppInstallFailure(
          'DOWNLOAD_HASH_MISMATCH',
          message: 'sha256 $digest does not match the store.',
        );
      }

      onStage?.call(MiniAppInstallStage.installing);
      final result = await _installer.install(bytes);
      if (result.appId != appId || result.version != download.version) {
        throw MiniAppInstallFailure(
          'DOWNLOAD_MISMATCH',
          message:
              'The signed package is ${result.appId} ${result.version}, the '
              'store offered $appId ${download.version}.',
        );
      }
      return result;
    } on MiniAppInstallFailure catch (error) {
      _report(identity, error.code, update: update);
      rethrow;
    } on MiniAppPackageError catch (error) {
      // Keep the installer's type and code for the screen; only add telemetry.
      _report(identity, error.code, update: update);
      rethrow;
    }
  }

  void _report(
    MiniAppPackageIdentity? identity,
    String code, {
    required bool update,
  }) {
    if (identity == null) return;
    _telemetry?.recordEvent(
      update
          ? MiniAppTelemetryEventName.updateFailure
          : MiniAppTelemetryEventName.downloadFailure,
      identity,
      errorCode: code,
    );
  }

  /// The bare download. No bearer, no cache, and a hard byte ceiling.
  static Future<Uint8List> downloadPackage(String url, int maxBytes) async {
    final client = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 90),
        sendTimeout: const Duration(seconds: 15),
        validateStatus: (status) =>
            status != null && status >= 200 && status < 300,
      ),
    );
    try {
      final response = await client.get<ResponseBody>(
        url,
        options: Options(responseType: ResponseType.stream),
      );
      final body = response.data;
      if (body == null) {
        throw const MiniAppInstallFailure(
          'DOWNLOAD_FAILED',
          message: 'The storage host returned no body.',
        );
      }
      final declared = int.tryParse(
        response.headers.value('content-length') ?? '',
      );
      if (declared != null && declared > maxBytes) {
        throw MiniAppInstallFailure(
          'DOWNLOAD_TOO_LARGE',
          message: 'The storage host declares $declared bytes.',
        );
      }
      final builder = BytesBuilder(copy: false);
      await for (final chunk in body.stream) {
        builder.add(chunk);
        if (builder.length > maxBytes) {
          throw MiniAppInstallFailure(
            'DOWNLOAD_TOO_LARGE',
            message: 'The body passed $maxBytes bytes.',
          );
        }
      }
      return builder.takeBytes();
    } on DioException catch (error) {
      throw MiniAppInstallFailure('DOWNLOAD_FAILED', message: error.message);
    } finally {
      client.close(force: true);
    }
  }
}
