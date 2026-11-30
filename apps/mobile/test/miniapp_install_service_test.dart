import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:qchat/features/miniapps_host/miniapp_installer.dart';
import 'package:qchat/features/miniapps_host/miniapp_package.dart';
import 'package:qchat/features/miniapps_host/miniapp_telemetry.dart';
import 'package:qchat/features/miniapps_store/miniapp_install_service.dart';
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

Dio _dio(_FakeAdapter adapter) {
  // The real client's base URL already ends in `/api`; the paths below are
  // relative to it.
  final dio = Dio(BaseOptions(baseUrl: 'https://chat.example/api'));
  dio.httpClientAdapter = adapter;
  return dio;
}

ResponseBody _json(Object body, {int status = 200}) => ResponseBody.fromString(
  jsonEncode(body),
  status,
  headers: {
    Headers.contentTypeHeader: [Headers.jsonContentType],
  },
);

Uint8List _fixture(String version) =>
    File('test/fixtures/miniapp/fixture-$version.qxpkg').readAsBytesSync();

Map<String, String> _trustedKeys() {
  final key =
      jsonDecode(
            File('test/fixtures/miniapp/fixture-key.json').readAsStringSync(),
          )
          as Map<String, Object?>;
  return <String, String>{
    key['keyId']! as String: key['publicKeyBase64']! as String,
  };
}

Map<String, dynamic> _downloadJson({
  required String appId,
  required String version,
  required Uint8List bytes,
  String? sha256Value,
}) => {
  'appId': appId,
  'channel': 'stable',
  'version': version,
  'cohort': 'current',
  'sha256': sha256Value ?? sha256.convert(bytes).toString(),
  'bytes': bytes.length,
  'keyId': 'fixture',
  'package': {
    'minRuntimeVersion': '1.0.0',
    'entry': 'pages/index/index',
    'pages': ['pages/index/index'],
    'permissions': <String>[],
  },
  'download': {
    'url': 'https://s3.example/signed/package.qxpkg',
    'expiresAt': '2026-11-30T00:05:00.000Z',
  },
};

class _Fixture {
  _Fixture._(this.root, this.installer);

  final Directory root;
  final MiniAppInstaller installer;

  static Future<_Fixture> create() async {
    final root = await Directory.systemTemp.createTemp('qchat-install-test-');
    final installer = MiniAppInstaller(
      trustedKeys: _trustedKeys(),
      versionDir: (appId, version) async =>
          p.join(root.path, 'apps', appId, version),
    );
    return _Fixture._(root, installer);
  }

  Directory dir(String appId, String version) =>
      Directory(p.join(root.path, 'apps', appId, version));

  Future<void> dispose() async {
    if (await root.exists()) await root.delete(recursive: true);
  }
}

void main() {
  late _Fixture fixture;

  setUp(() async {
    fixture = await _Fixture.create();
  });

  tearDown(() async {
    await fixture.dispose();
  });

  test('downloads, verifies and installs the signed fixture', () async {
    final bytes = _fixture('1.0.0');
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': _downloadJson(
          appId: 'qchat.fixture',
          version: '1.0.0',
          bytes: bytes,
        ),
        'requestId': 'req-install',
      }),
    );
    final api = StoreApi(_dio(adapter));
    final stages = <MiniAppInstallStage>[];
    final service = MiniAppInstallService(
      api: api,
      installer: fixture.installer,
      fetch: (url, maxBytes) async {
        expect(url, startsWith('https://s3.example/'));
        expect(maxBytes, bytes.length);
        return bytes;
      },
    );

    final result = await service.install('qchat.fixture', onStage: stages.add);

    expect(result.appId, 'qchat.fixture');
    expect(result.version, '1.0.0');
    expect(result.installed, isTrue);
    expect(
      File(
        p.join(fixture.dir('qchat.fixture', '1.0.0').path, 'install.json'),
      ).existsSync(),
      isTrue,
    );
    expect(stages, [
      MiniAppInstallStage.downloading,
      MiniAppInstallStage.verifying,
      MiniAppInstallStage.installing,
    ]);
    expect(
      adapter.requests.single.uri.path,
      '/api/v1/store/apps/qchat.fixture/download',
    );
  });

  test('a wrong hash installs nothing', () async {
    final bytes = _fixture('1.0.0');
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': _downloadJson(
          appId: 'qchat.fixture',
          version: '1.0.0',
          bytes: bytes,
          sha256Value: 'b' * 64,
        ),
        'requestId': 'req-hash',
      }),
    );
    final service = MiniAppInstallService(
      api: StoreApi(_dio(adapter)),
      installer: fixture.installer,
      fetch: (_, _) async => bytes,
    );

    await expectLater(
      service.install('qchat.fixture'),
      throwsA(
        isA<MiniAppInstallFailure>().having(
          (error) => error.code,
          'code',
          'DOWNLOAD_HASH_MISMATCH',
        ),
      ),
    );
    expect(fixture.dir('qchat.fixture', '1.0.0').existsSync(), isFalse);
  });

  test('a failed install reports the package it was trying to install', () async {
    final bytes = _fixture('1.0.0');
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': _downloadJson(
          appId: 'qchat.fixture',
          version: '1.0.0',
          bytes: bytes,
          sha256Value: 'b' * 64,
        ),
        'requestId': 'req-telemetry',
      }),
    );
    final events = <Map<String, Object?>>[];
    final telemetry = MiniAppTelemetry(send: (event) async => events.add(event));
    final service = MiniAppInstallService(
      api: StoreApi(_dio(adapter)),
      installer: fixture.installer,
      fetch: (_, _) async => bytes,
      telemetry: telemetry,
    );

    await expectLater(
      service.install('qchat.fixture'),
      throwsA(isA<MiniAppInstallFailure>()),
    );
    await expectLater(
      service.install('qchat.fixture', update: true),
      throwsA(isA<MiniAppInstallFailure>()),
    );
    await telemetry.flush();

    expect(events.map((event) => event['event']), <String>[
      'download_failure',
      'update_failure',
    ]);
    expect(events.first['appId'], 'qchat.fixture');
    expect(events.first['version'], '1.0.0');
    expect(events.first['sha256'], 'b' * 64);
    expect(events.first['errorCode'], 'DOWNLOAD_HASH_MISMATCH');
    expect(events.every((event) => event['durationMs'] == 0), isTrue);
  });

  test('a successful install records no failure event', () async {
    final bytes = _fixture('1.0.0');
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': _downloadJson(
          appId: 'qchat.fixture',
          version: '1.0.0',
          bytes: bytes,
        ),
        'requestId': 'req-nofailure',
      }),
    );
    final events = <Map<String, Object?>>[];
    final telemetry = MiniAppTelemetry(send: (event) async => events.add(event));
    final service = MiniAppInstallService(
      api: StoreApi(_dio(adapter)),
      installer: fixture.installer,
      fetch: (_, _) async => bytes,
      telemetry: telemetry,
    );

    await service.install('qchat.fixture');
    await telemetry.flush();

    expect(events, isEmpty);
  });

  test('a short body is refused before the installer sees it', () async {
    final bytes = _fixture('1.0.0');
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': _downloadJson(
          appId: 'qchat.fixture',
          version: '1.0.0',
          bytes: bytes,
        ),
        'requestId': 'req-size',
      }),
    );
    final service = MiniAppInstallService(
      api: StoreApi(_dio(adapter)),
      installer: fixture.installer,
      fetch: (_, _) async => Uint8List.fromList(bytes.sublist(1)),
    );

    await expectLater(
      service.install('qchat.fixture'),
      throwsA(
        isA<MiniAppInstallFailure>().having(
          (error) => error.code,
          'code',
          'DOWNLOAD_SIZE_MISMATCH',
        ),
      ),
    );
    expect(fixture.dir('qchat.fixture', '1.0.0').existsSync(), isFalse);
  });

  test('a store answer for another app is a mismatch', () async {
    final bytes = _fixture('1.0.0');
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': _downloadJson(
          appId: 'qchat.other',
          version: '1.0.0',
          bytes: bytes,
        ),
        'requestId': 'req-app',
      }),
    );
    var fetched = false;
    final service = MiniAppInstallService(
      api: StoreApi(_dio(adapter)),
      installer: fixture.installer,
      fetch: (_, _) async {
        fetched = true;
        return bytes;
      },
    );

    await expectLater(
      service.install('qchat.fixture'),
      throwsA(
        isA<MiniAppInstallFailure>().having(
          (error) => error.code,
          'code',
          'DOWNLOAD_MISMATCH',
        ),
      ),
    );
    expect(fetched, isFalse);
  });

  test('an unsigned package keeps the code the installer raised', () async {
    final bytes = _fixture('1.0.0');
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': _downloadJson(
          appId: 'qchat.fixture',
          version: '1.0.0',
          bytes: bytes,
        ),
        'requestId': 'req-signature',
      }),
    );
    final untrusted = MiniAppInstaller(
      trustedKeys: const {},
      signaturePolicy: MiniAppSignaturePolicy.required,
      versionDir: (appId, version) async =>
          p.join(fixture.root.path, 'apps', appId, version),
    );
    final service = MiniAppInstallService(
      api: StoreApi(_dio(adapter)),
      installer: untrusted,
      fetch: (_, _) async => bytes,
    );

    await expectLater(
      service.install('qchat.fixture'),
      throwsA(
        isA<MiniAppPackageError>().having(
          (error) => error.code,
          'code',
          startsWith('PACKAGE_'),
        ),
      ),
    );
    expect(fixture.dir('qchat.fixture', '1.0.0').existsSync(), isFalse);
  });

  test('the store policy installs an unsigned package with a warning', () async {
    final bytes = _fixture('1.0.0');
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': _downloadJson(
          appId: 'qchat.fixture',
          version: '1.0.0',
          bytes: bytes,
        ),
        'requestId': 'req-warn',
      }),
    );
    final service = MiniAppInstallService(
      api: StoreApi(_dio(adapter)),
      installer: MiniAppInstaller(
        trustedKeys: const {},
        versionDir: (appId, version) async =>
            p.join(fixture.root.path, 'apps', appId, version),
      ),
      fetch: (_, _) async => bytes,
    );

    final result = await service.install('qchat.fixture');

    expect(result.installed, isTrue);
    expect(result.signatureWarning, 'PACKAGE_SIGNATURE_INVALID');
    expect(fixture.dir('qchat.fixture', '1.0.0').existsSync(), isTrue);
  });

  test('a failed update leaves the installed version in place', () async {
    final good = _fixture('1.0.0');
    await fixture.installer.install(good);
    final update = _fixture('1.1.0');
    final adapter = _FakeAdapter(
      (_) => _json({
        'data': _downloadJson(
          appId: 'qchat.fixture',
          version: '1.1.0',
          bytes: update,
          sha256Value: 'c' * 64,
        ),
        'requestId': 'req-update',
      }),
    );
    final service = MiniAppInstallService(
      api: StoreApi(_dio(adapter)),
      installer: fixture.installer,
      fetch: (_, _) async => update,
    );

    await expectLater(
      service.install('qchat.fixture'),
      throwsA(isA<Exception>()),
    );

    expect(fixture.dir('qchat.fixture', '1.0.0').existsSync(), isTrue);
    expect(fixture.dir('qchat.fixture', '1.1.0').existsSync(), isFalse);
  });
}
