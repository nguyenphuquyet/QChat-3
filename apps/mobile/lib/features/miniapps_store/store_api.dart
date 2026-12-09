import 'dart:async';
import 'dart:io' show IOException;

import 'package:dio/dio.dart';

/// The `/api/v1` store, as the mobile app sees it.
///
/// The types mirror `apps/server/src/modules/v1/distribution/store.ts`. The
/// server owns the projection; the app never sends a permission, a version or
/// a package hash back to the store.
///
/// A parse failure is always [StoreFailure] with `INVALID_RESPONSE`, never a
/// silent default: a store payload that no longer matches the contract must be
/// visible while it is developed, not rendered as an empty app.

class StoreFailure implements Exception {
  const StoreFailure(this.code, {this.message, this.statusCode});

  /// The `error.code` the server returned, or a local transport code such as
  /// `NETWORK`, `HTTP_ERROR` or `INVALID_RESPONSE`.
  final String code;
  final String? message;
  final int? statusCode;

  @override
  String toString() =>
      'StoreFailure($code${statusCode == null ? '' : ' $statusCode'}'
      '${message == null ? '' : ': $message'})';
}

class StoreApp {
  const StoreApp({
    required this.appId,
    required this.name,
    required this.description,
    required this.iconUrl,
    required this.category,
    required this.developerName,
    required this.version,
    required this.minRuntimeVersion,
    required this.permissions,
    required this.updatedAt,
  });

  factory StoreApp.fromJson(Map<String, dynamic> json) => StoreApp(
    appId: _string(json, 'appId'),
    name: _string(json, 'name'),
    description: _string(json, 'description'),
    iconUrl: _string(json, 'iconUrl'),
    category: _string(json, 'category'),
    developerName: _string(json, 'developerName'),
    version: _string(json, 'version'),
    minRuntimeVersion: _string(json, 'minRuntimeVersion'),
    permissions: _strings(json, 'permissions'),
    updatedAt: _string(json, 'updatedAt'),
  );

  final String appId;
  final String name;
  final String description;
  final String iconUrl;
  final String category;
  final String developerName;
  final String version;
  final String minRuntimeVersion;
  final List<String> permissions;
  final String updatedAt;

  /// The same shape [StoreApp.fromJson] reads, so the hub's cache can store the
  /// listing and paint it before the next request answers.
  Map<String, Object?> toJson() => <String, Object?>{
    'appId': appId,
    'name': name,
    'description': description,
    'iconUrl': iconUrl,
    'category': category,
    'developerName': developerName,
    'version': version,
    'minRuntimeVersion': minRuntimeVersion,
    'permissions': permissions,
    'updatedAt': updatedAt,
  };
}

class StoreRelease {
  const StoreRelease({
    required this.channel,
    required this.version,
    required this.previousVersion,
    required this.rolloutPercent,
    required this.updatedAt,
  });

  factory StoreRelease.fromJson(Map<String, dynamic> json) => StoreRelease(
    channel: _string(json, 'channel'),
    version: _string(json, 'version'),
    previousVersion: _nullableString(json, 'previousVersion'),
    rolloutPercent: _int(json, 'rolloutPercent'),
    updatedAt: _string(json, 'updatedAt'),
  );

  final String channel;
  final String version;
  final String? previousVersion;
  final int rolloutPercent;
  final String updatedAt;
}

class StorePackage {
  const StorePackage({
    required this.minRuntimeVersion,
    required this.entry,
    required this.pages,
    required this.permissions,
  });

  factory StorePackage.fromJson(Map<String, dynamic> json) => StorePackage(
    minRuntimeVersion: _string(json, 'minRuntimeVersion'),
    entry: _string(json, 'entry'),
    pages: _strings(json, 'pages'),
    permissions: _strings(json, 'permissions'),
  );

  final String minRuntimeVersion;
  final String entry;
  final List<String> pages;
  final List<String> permissions;
}

class StoreAppDetail {
  const StoreAppDetail({
    required this.appId,
    required this.name,
    required this.description,
    required this.iconUrl,
    required this.category,
    required this.developerName,
    required this.minRuntimeVersion,
    required this.permissions,
    required this.updatedAt,
    required this.supportUrl,
    required this.privacyUrl,
    required this.release,
    required this.version,
    required this.cohort,
    required this.package,
    required this.downloadPath,
  });

  factory StoreAppDetail.fromJson(Map<String, dynamic> json) => StoreAppDetail(
    appId: _string(json, 'appId'),
    name: _string(json, 'name'),
    description: _string(json, 'description'),
    iconUrl: _string(json, 'iconUrl'),
    category: _string(json, 'category'),
    developerName: _string(json, 'developerName'),
    minRuntimeVersion: _string(json, 'minRuntimeVersion'),
    permissions: _strings(json, 'permissions'),
    updatedAt: _string(json, 'updatedAt'),
    supportUrl: _string(json, 'supportUrl'),
    privacyUrl: _string(json, 'privacyUrl'),
    release: StoreRelease.fromJson(_map(json, 'release')),
    version: _string(json, 'version'),
    cohort: _string(json, 'cohort'),
    package: StorePackage.fromJson(_map(json, 'package')),
    downloadPath: _string(json, 'downloadPath'),
  );

  final String appId;
  final String name;
  final String description;
  final String iconUrl;
  final String category;
  final String developerName;
  final String minRuntimeVersion;
  final List<String> permissions;
  final String updatedAt;
  final String supportUrl;
  final String privacyUrl;
  final StoreRelease release;

  /// The version this caller's rollout cohort receives, not always
  /// `release.version`.
  final String version;
  final String cohort;
  final StorePackage package;
  final String downloadPath;
}

class StoreLocation {
  const StoreLocation({required this.url, required this.expiresAt});

  factory StoreLocation.fromJson(Map<String, dynamic> json) => StoreLocation(
    url: _string(json, 'url'),
    expiresAt: _string(json, 'expiresAt'),
  );

  final String url;
  final String expiresAt;
}

class StoreDownload {
  const StoreDownload({
    required this.appId,
    required this.channel,
    required this.version,
    required this.cohort,
    required this.sha256,
    required this.bytes,
    required this.package,
    required this.download,
  });

  factory StoreDownload.fromJson(Map<String, dynamic> json) => StoreDownload(
    appId: _string(json, 'appId'),
    channel: _string(json, 'channel'),
    version: _string(json, 'version'),
    cohort: _string(json, 'cohort'),
    sha256: _string(json, 'sha256'),
    bytes: _int(json, 'bytes'),
    package: StorePackage.fromJson(_map(json, 'package')),
    download: StoreLocation.fromJson(_map(json, 'download')),
  );

  final String appId;
  final String channel;
  final String version;
  final String cohort;
  final String sha256;
  final int bytes;
  final StorePackage package;
  final StoreLocation download;
}

/// Reads the stable store from `/api/v1`.
///
/// The caller passes the authenticated `QChatClient.dio`; this class adds no
/// interceptor and no token handling, and never caches a response. A download
/// URL is returned as-is: fetching it is the caller's job, with a bare client,
/// because the QChat bearer must not travel to the storage host.
class StoreApi {
  StoreApi(
    this._dio, {
    List<Duration>? retryDelays,
    this.attemptTimeout = const Duration(seconds: 8),
    this.totalTimeout = const Duration(seconds: 20),
    this.onTransportFailure,
  }) : retryDelays =
           retryDelays ??
           const [Duration(milliseconds: 400), Duration(seconds: 1)];

  /// Relative to the client, whose `baseUrl` already ends in `/api`
  /// (`QChatClient.dio`). Dio concatenates instead of resolving, so a prefix of
  /// `/api/v1` here asks for `/api/api/v1/...` and the legacy catch-all answers
  /// 401 `{"error":"UNAUTHORIZED"}` — reported to the user as `HTTP_ERROR`.
  static const String prefix = '/v1';

  /// The pause before each retry; its length is the retry budget.
  final List<Duration> retryDelays;

  /// The longest one attempt may spend connecting or waiting for a byte.
  ///
  /// A phone that kept a half-open socket after switching between Wi-Fi and
  /// mobile data receives nothing until the transport timeout. Eight seconds
  /// is long enough for a slow mobile network and short enough to retry on a
  /// fresh connection instead of holding the panel for the client's
  /// twenty-second default.
  final Duration attemptTimeout;

  /// The longest the whole call may take, retries included.
  ///
  /// Three receive timeouts used to add up to sixty-one seconds before the
  /// panel admitted the failure. The caller now gets an answer in at most this
  /// long, and cached rows stay on screen while it waits.
  final Duration totalTimeout;

  /// Called before a retry so the caller can drop pooled connections.
  ///
  /// A stalled attempt can leave a half-open socket in the client's pool; the
  /// app passes `resetIdleConnections`, which opens a fresh one for the retry.
  /// The default client does nothing, which keeps the unit tests independent
  /// of the platform.
  final void Function()? onTransportFailure;

  final Dio _dio;

  Future<List<StoreApp>> list() async {
    final data = await _get('$prefix/store/apps');
    final items = data['items'];
    if (items is! List) {
      throw const StoreFailure(
        'INVALID_RESPONSE',
        message: 'store/apps did not return an items array',
      );
    }
    return items
        .whereType<Map>()
        .map((row) => StoreApp.fromJson(Map<String, dynamic>.from(row)))
        .toList(growable: false);
  }

  Future<StoreAppDetail> detail(String appId) async => StoreAppDetail.fromJson(
    await _get('$prefix/store/apps/${Uri.encodeComponent(appId)}'),
  );

  /// Whether the store says this app is gone.
  ///
  /// `true` only on `APP_NOT_FOUND` / `404`, the answer a deleted, suspended or
  /// no-longer-installable app gets. A timeout, a server error or an unexpected
  /// payload reads as `false`: a phone must not uninstall an app because the
  /// network was down.
  Future<bool> isGone(String appId) async {
    try {
      await detail(appId);
      return false;
    } on StoreFailure catch (error) {
      return error.code == 'APP_NOT_FOUND' || error.statusCode == 404;
    } on Object {
      return false;
    }
  }

  Future<StoreDownload> download(String appId) async => StoreDownload.fromJson(
    await _get('$prefix/store/apps/${Uri.encodeComponent(appId)}/download'),
  );

  /// GET with a small retry budget for transport failures.
  ///
  /// The first request after a cold start races the session restore, and a
  /// phone switching between Wi-Fi and mobile data drops the occasional
  /// connection. A listing is idempotent, so two extra attempts turn "tap Retry
  /// until it works" into one panel load. A server answer (4xx/5xx) is never
  /// retried: it would only repeat.
  ///
  /// Every attempt is bounded by [attemptTimeout] and the whole call by
  /// [totalTimeout]. Without that cap, three receive timeouts kept the panel
  /// waiting for sixty-one seconds; a stalled connection now fails in eight
  /// and the next attempt starts on a fresh socket.
  Future<Map<String, dynamic>> _get(String path) async {
    final deadline = DateTime.now().add(totalTimeout);
    for (var attempt = 0; ; attempt++) {
      final remaining = deadline.difference(DateTime.now());
      if (remaining <= Duration.zero) {
        throw const StoreFailure(
          'NETWORK',
          message: 'The store did not answer in time',
        );
      }
      final cancel = CancelToken();
      var expired = false;
      final timer = Timer(remaining, () {
        expired = true;
        cancel.cancel('store-deadline');
      });
      try {
        final timeout = _shorter(attemptTimeout, remaining);
        final response = await _dio.get<Object?>(
          path,
          cancelToken: cancel,
          options: Options(
            connectTimeout: timeout,
            receiveTimeout: timeout,
            sendTimeout: timeout,
          ),
        );
        return _envelope(response.data);
      } on DioException catch (error) {
        final transport = expired || _retryable(error);
        if (transport) onTransportFailure?.call();
        final left = deadline.difference(DateTime.now());
        if (!expired &&
            attempt < retryDelays.length &&
            transport &&
            retryDelays[attempt] < left) {
          await Future<void>.delayed(retryDelays[attempt]);
          continue;
        }
        if (expired) {
          throw const StoreFailure(
            'NETWORK',
            message: 'The store did not answer in time',
          );
        }
        throw _failure(error);
      } finally {
        timer.cancel();
      }
    }
  }

  static Duration _shorter(Duration a, Duration b) => a < b ? a : b;

  static bool _retryable(DioException error) {
    // A connection that dies mid-handshake is wrapped as `unknown` on some
    // platforms (`HttpException: Connection closed before full header was
    // received`), which is exactly the failure a phone switching between
    // Wi-Fi and mobile data produces. A decoding fault is not retried.
    if (error.type == DioExceptionType.unknown) {
      return error.error is IOException;
    }
    return switch (error.type) {
      DioExceptionType.connectionTimeout ||
      DioExceptionType.sendTimeout ||
      DioExceptionType.receiveTimeout ||
      DioExceptionType.connectionError => true,
      _ => false,
    };
  }

  Map<String, dynamic> _envelope(Object? body) {
    if (body is Map) {
      final data = body['data'];
      if (data is Map) return Map<String, dynamic>.from(data);
    }
    throw const StoreFailure(
      'INVALID_RESPONSE',
      message: 'The server did not return a data envelope',
    );
  }

  StoreFailure _failure(DioException error) {
    final response = error.response;
    final body = response?.data;
    if (body is Map) {
      final failure = body['error'];
      if (failure is Map && failure['code'] is String) {
        final details = failure['details'];
        return StoreFailure(
          failure['code'] as String,
          statusCode: response?.statusCode,
          message: details is Map || details is List
              ? details.toString()
              : null,
        );
      }
    }
    final code = switch (error.type) {
      DioExceptionType.connectionTimeout ||
      DioExceptionType.sendTimeout ||
      DioExceptionType.receiveTimeout ||
      DioExceptionType.transformTimeout ||
      DioExceptionType.connectionError => 'NETWORK',
      DioExceptionType.cancel => 'CANCELLED',
      DioExceptionType.badResponse => 'HTTP_ERROR',
      DioExceptionType.badCertificate => 'TLS_ERROR',
      DioExceptionType.unknown => 'NETWORK',
    };
    return StoreFailure(code, statusCode: response?.statusCode);
  }
}

Map<String, dynamic> _map(Map<String, dynamic> json, String field) {
  final value = json[field];
  if (value is Map) return Map<String, dynamic>.from(value);
  throw StoreFailure('INVALID_RESPONSE', message: '$field is not an object');
}

String _string(Map<String, dynamic> json, String field) {
  final value = json[field];
  if (value is String) return value;
  throw StoreFailure('INVALID_RESPONSE', message: '$field is not a string');
}

String? _nullableString(Map<String, dynamic> json, String field) {
  final value = json[field];
  if (value == null) return null;
  if (value is String) return value;
  throw StoreFailure('INVALID_RESPONSE', message: '$field is not a string');
}

int _int(Map<String, dynamic> json, String field) {
  final value = json[field];
  if (value is int) return value;
  throw StoreFailure('INVALID_RESPONSE', message: '$field is not an integer');
}

List<String> _strings(Map<String, dynamic> json, String field) {
  final value = json[field];
  if (value is List && value.every((item) => item is String)) {
    return value.cast<String>().toList(growable: false);
  }
  throw StoreFailure(
    'INVALID_RESPONSE',
    message: '$field is not a string list',
  );
}
