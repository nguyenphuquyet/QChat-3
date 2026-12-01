import 'dart:async';
import 'dart:convert';
import 'dart:io' show HttpException;
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/features/miniapps_store/store_api.dart';

class _FakeAdapter implements HttpClientAdapter {
  _FakeAdapter(this.respond);

  final ResponseBody Function(RequestOptions options) respond;
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    return respond(options);
  }

  @override
  void close({bool force = false}) {}
}

Dio _dio(HttpClientAdapter adapter) {
  // The production client's base URL ends in `/api`; mirror it so the test
  // proves the joined request, not a bare origin.
  final dio = Dio(BaseOptions(baseUrl: 'https://chat.example/api'));
  dio.httpClientAdapter = adapter;
  return dio;
}

ResponseBody _json(Object body, {int status = 200}) => ResponseBody.fromString(
  body is String ? body : jsonEncode(body),
  status,
  headers: {
    Headers.contentTypeHeader: [Headers.jsonContentType],
  },
);

Map<String, dynamic> _appJson() => {
  'appId': 'qchat.hello',
  'name': 'Hello',
  'description': 'A sample',
  'iconUrl': 'https://cdn.example/hello.png',
  'category': 'utility',
  'developerName': 'QChat',
  'version': '1.2.0',
  'minRuntimeVersion': '1.0.0',
  'permissions': ['user.info'],
  'updatedAt': '2026-11-30T00:00:00.000Z',
};

Map<String, dynamic> _packageJson() => {
  'minRuntimeVersion': '1.0.0',
  'entry': 'pages/index/index',
  'pages': ['pages/index/index'],
  'permissions': ['user.info'],
};

Map<String, dynamic> _detailJson() => {
  ..._appJson(),
  'supportUrl': 'https://qchat.example/help',
  'privacyUrl': 'https://qchat.example/privacy',
  'release': {
    'channel': 'stable',
    'version': '1.2.0',
    'previousVersion': '1.1.0',
    'rolloutPercent': 50,
    'updatedAt': '2026-11-30T00:00:00.000Z',
  },
  'version': '1.1.0',
  'cohort': 'previous',
  'package': _packageJson(),
  'downloadPath': '/api/v1/store/apps/qchat.hello/download',
};

Map<String, dynamic> _downloadJson() => {
  'appId': 'qchat.hello',
  'channel': 'stable',
  'version': '1.2.0',
  'cohort': 'current',
  'sha256': 'a' * 64,
  'bytes': 2048,
  'package': _packageJson(),
  'download': {
    'url': 'https://s3.example/signed/hello.qxpkg?x=1',
    'expiresAt': '2026-11-30T00:05:00.000Z',
  },
};

void main() {
  test('lists the store and unwraps the data envelope', () async {
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': {
          'items': [_appJson()],
        },
        'requestId': 'req-1',
      }),
    );
    final api = StoreApi(_dio(adapter));

    final apps = await api.list();

    expect(apps, hasLength(1));
    expect(apps.single.appId, 'qchat.hello');
    expect(apps.single.version, '1.2.0');
    expect(apps.single.permissions, ['user.info']);
    expect(adapter.requests.single.method, 'GET');
    expect(adapter.requests.single.uri.path, '/api/v1/store/apps');
  });

  test('reads the detail cohort and the package disclosure', () async {
    final adapter = _FakeAdapter(
      (_) => _json({'data': _detailJson(), 'requestId': 'req-2'}),
    );
    final api = StoreApi(_dio(adapter));

    final detail = await api.detail('qchat.hello');

    expect(detail.version, '1.1.0');
    expect(detail.cohort, 'previous');
    expect(detail.release.rolloutPercent, 50);
    expect(detail.release.previousVersion, '1.1.0');
    expect(detail.package.entry, 'pages/index/index');
    expect(detail.package.permissions, ['user.info']);
    expect(adapter.requests.single.uri.path, '/api/v1/store/apps/qchat.hello');
  });

  test('reads the signed download location without caching it', () async {
    final adapter = _FakeAdapter(
      (_) => _json({'data': _downloadJson(), 'requestId': 'req-3'}),
    );
    final api = StoreApi(_dio(adapter));

    final download = await api.download('qchat.hello');

    expect(download.sha256, 'a' * 64);
    expect(download.bytes, 2048);
    expect(download.download.url, startsWith('https://s3.example/'));
    expect(
      adapter.requests.single.uri.path,
      '/api/v1/store/apps/qchat.hello/download',
    );
  });

  test('maps a server error code and status', () async {
    final adapter = _FakeAdapter(
      (_) => _json({
        'error': {'code': 'APP_NOT_FOUND'},
        'requestId': 'req-4',
      }, status: 404),
    );
    final api = StoreApi(_dio(adapter));

    await expectLater(
      api.detail('qchat.hello'),
      throwsA(
        isA<StoreFailure>()
            .having((e) => e.code, 'code', 'APP_NOT_FOUND')
            .having((e) => e.statusCode, 'status', 404),
      ),
    );
  });

  test('rejects a payload without the data envelope', () async {
    final adapter = _FakeAdapter((_) => _json({'requestId': 'req-5'}));
    final api = StoreApi(_dio(adapter));

    await expectLater(
      api.list(),
      throwsA(
        isA<StoreFailure>().having((e) => e.code, 'code', 'INVALID_RESPONSE'),
      ),
    );
  });

  test('rejects a malformed app instead of returning an empty row', () async {
    final malformed = Map<String, dynamic>.from(_appJson())..remove('name');
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': {
          'items': [malformed],
        },
        'requestId': 'req-6',
      }),
    );
    final api = StoreApi(_dio(adapter));

    await expectLater(
      api.list(),
      throwsA(
        isA<StoreFailure>().having((e) => e.code, 'code', 'INVALID_RESPONSE'),
      ),
    );
  });

  test('encodes the app id in the path', () async {
    final adapter = _FakeAdapter(
      (_) => _json({'data': _detailJson(), 'requestId': 'req-7'}),
    );
    final api = StoreApi(_dio(adapter));

    await api.detail('qchat.hello/world');

    expect(
      adapter.requests.single.uri.path,
      '/api/v1/store/apps/qchat.hello%2Fworld',
    );
  });

  test('retries a dropped connection', () async {
    var calls = 0;
    final adapter = _FakeAdapter((options) {
      calls++;
      if (calls == 1) {
        throw DioException.connectionError(
          requestOptions: options,
          reason: 'offline',
        );
      }
      return _json({
        'data': {
          'items': [_appJson()],
        },
        'requestId': 'req-8',
      });
    });
    final api = StoreApi(_dio(adapter), retryDelays: const [Duration.zero]);

    final apps = await api.list();

    expect(apps.single.appId, 'qchat.hello');
    expect(adapter.requests, hasLength(2));
  });

  test('gives up after the retry budget, reporting NETWORK', () async {
    final adapter = _FakeAdapter(
      (options) => throw DioException.connectionError(
        requestOptions: options,
        reason: 'offline',
      ),
    );
    final api = StoreApi(
      _dio(adapter),
      retryDelays: const [Duration.zero, Duration.zero],
    );

    await expectLater(
      api.list(),
      throwsA(isA<StoreFailure>().having((e) => e.code, 'code', 'NETWORK')),
    );
    // One request and two retries, never a loop.
    expect(adapter.requests, hasLength(3));
  });

  test('does not retry a server answer', () async {
    final adapter = _FakeAdapter(
      (_) => _json({
        'error': {'code': 'UNAVAILABLE'},
        'requestId': 'req-9',
      }, status: 503),
    );
    final api = StoreApi(_dio(adapter), retryDelays: const [Duration.zero]);

    await expectLater(
      api.list(),
      throwsA(isA<StoreFailure>().having((e) => e.code, 'code', 'UNAVAILABLE')),
    );
    expect(adapter.requests, hasLength(1));
  });

  test('retries a connection that dies mid-handshake', () async {
    var calls = 0;
    final adapter = _FakeAdapter((options) {
      calls++;
      if (calls == 1) {
        throw DioException(
          requestOptions: options,
          type: DioExceptionType.unknown,
          error: const HttpException(
            'Connection closed before full header was received',
          ),
        );
      }
      return _json({
        'data': {
          'items': [_appJson()],
        },
        'requestId': 'req-10',
      });
    });
    final api = StoreApi(_dio(adapter), retryDelays: const [Duration.zero]);

    final apps = await api.list();

    expect(apps.single.appId, 'qchat.hello');
    expect(adapter.requests, hasLength(2));
  });

  test('does not retry a decoding fault', () async {
    final adapter = _FakeAdapter(
      (options) => throw DioException(
        requestOptions: options,
        type: DioExceptionType.unknown,
        error: const FormatException('unexpected character'),
      ),
    );
    final api = StoreApi(_dio(adapter), retryDelays: const [Duration.zero]);

    await expectLater(
      api.list(),
      throwsA(isA<StoreFailure>().having((e) => e.code, 'code', 'NETWORK')),
    );
    expect(adapter.requests, hasLength(1));
  });

  test('applies the per-attempt transport timeout', () async {
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': {
          'items': [_appJson()],
        },
        'requestId': 'req-11',
      }),
    );
    final api = StoreApi(
      _dio(adapter),
      attemptTimeout: const Duration(seconds: 6),
    );

    await api.list();

    final request = adapter.requests.single;
    expect(request.connectTimeout, const Duration(seconds: 6));
    expect(request.receiveTimeout, const Duration(seconds: 6));
    expect(request.sendTimeout, const Duration(seconds: 6));
  });

  test('bounds a stalled request by the total budget', () async {
    final adapter = _HangingAdapter();
    final api = StoreApi(
      _dio(adapter),
      retryDelays: const [Duration.zero, Duration.zero],
      totalTimeout: const Duration(milliseconds: 80),
    );
    final started = DateTime.now();

    await expectLater(
      api.list(),
      throwsA(isA<StoreFailure>().having((e) => e.code, 'code', 'NETWORK')),
    );

    final elapsed = DateTime.now().difference(started);
    expect(elapsed, lessThan(const Duration(seconds: 2)));
    // The deadline expired, so no further attempt was started.
    expect(adapter.requests, hasLength(1));
  });

  test('drops the connection before retrying a stalled attempt', () async {
    var calls = 0;
    var resets = 0;
    final adapter = _FakeAdapter((options) {
      calls++;
      if (calls == 1) {
        throw DioException(
          requestOptions: options,
          type: DioExceptionType.receiveTimeout,
        );
      }
      return _json({
        'data': {
          'items': [_appJson()],
        },
        'requestId': 'req-12',
      });
    });
    final api = StoreApi(
      _dio(adapter),
      retryDelays: const [Duration.zero],
      onTransportFailure: () => resets++,
    );

    final apps = await api.list();

    expect(apps.single.appId, 'qchat.hello');
    expect(adapter.requests, hasLength(2));
    expect(resets, 1);
  });

  test('does not start a retry that cannot fit in the total budget', () async {
    final adapter = _FakeAdapter(
      (options) => throw DioException.connectionError(
        requestOptions: options,
        reason: 'offline',
      ),
    );
    final api = StoreApi(
      _dio(adapter),
      retryDelays: const [Duration(seconds: 5)],
      totalTimeout: const Duration(milliseconds: 200),
    );

    await expectLater(
      api.list(),
      throwsA(isA<StoreFailure>().having((e) => e.code, 'code', 'NETWORK')),
    );
    expect(adapter.requests, hasLength(1));
  });
}

/// Never answers: the total-budget timer must cancel it.
class _HangingAdapter implements HttpClientAdapter {
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    requests.add(options);
    return Completer<ResponseBody>().future;
  }

  @override
  void close({bool force = false}) {}
}
