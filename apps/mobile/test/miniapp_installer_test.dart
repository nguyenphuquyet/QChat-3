import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:qchat/features/miniapps_host/miniapp_installer.dart';
import 'package:qchat/features/miniapps_host/miniapp_package.dart';

import 'miniapp_bundle_fixture.dart';

const String _appId = fixtureAppId;

/// One temporary install root per test; the callback mirrors the layout the
/// Android/iOS host derives from its own files directory.
class FixtureInstaller {
  FixtureInstaller._(this.root, this.installer);

  static Future<FixtureInstaller> create() async {
    final root = await Directory.systemTemp.createTemp('qchat-miniapp-test-');
    final installer = MiniAppInstaller(
      runtimeVersion: '2.25.3',
      versionDir: (appId, version) async =>
          p.join(root.path, 'apps', appId, version),
    );
    return FixtureInstaller._(root, installer);
  }

  final Directory root;
  final MiniAppInstaller installer;

  Directory versionDir(String appId, String version) =>
      Directory(p.join(root.path, 'apps', appId, version));

  Future<void> dispose() async {
    if (await root.exists()) await root.delete(recursive: true);
  }
}

Future<String> errorCode(Future<Object?> future) async {
  try {
    await future;
  } on MiniAppPackageError catch (error) {
    return error.code;
  }
  fail('expected MiniAppPackageError');
}

void main() {
  late FixtureInstaller fixtureInstaller;

  setUp(() async {
    fixtureInstaller = await FixtureInstaller.create();
  });

  tearDown(() async {
    await fixtureInstaller.dispose();
  });

  test('installs the verified files and the install marker', () async {
    final result = await fixtureInstaller.installer.install(bundleFixture());

    expect(result.installed, isTrue);
    expect(result.appId, _appId);
    expect(result.version, '1.0.0');

    final dir = fixtureInstaller.versionDir(_appId, '1.0.0');
    expect(await dir.exists(), isTrue);
    expect(
      await File(p.join(dir.path, 'app-service.js')).exists(),
      isTrue,
    );
    expect(await File(p.join(dir.path, 'app.wxml.js')).exists(), isTrue);
    expect(await File(p.join(dir.path, 'manifest.json')).exists(), isTrue);

    final marker =
        jsonDecode(
              await File(p.join(dir.path, 'install.json')).readAsString(),
            )
            as Map<String, Object?>;
    expect(marker['format'], 'qchat-miniapp-install');
    expect(marker['formatVersion'], 1);
    expect(marker['manifestFormat'], 'qchat-miniapp-bundle');
    expect(marker['appId'], _appId);
    expect(marker['version'], '1.0.0');
    expect((marker['fingerprint']! as String).length, 64);
    expect((marker['packageSha256']! as String).length, 64);
    expect(result.packageSha256, marker['packageSha256']);
  });

  test('installing the same bundle twice writes nothing the second time', () async {
    final first = await fixtureInstaller.installer.install(bundleFixture());
    final second = await fixtureInstaller.installer.install(bundleFixture());

    expect(first.installed, isTrue);
    expect(second.installed, isFalse);
    expect(second.versionDir, first.versionDir);
  });

  test('a different bundle for an installed version is refused', () async {
    await fixtureInstaller.installer.install(bundleFixture());
    // A second valid bundle for the same version with different content;
    // overwriting the installed one would change the bytes under a session that
    // is already running.
    expect(
      await errorCode(
        fixtureInstaller.installer.install(bundleFixture(appService: 'App({x:1})')),
      ),
      'PACKAGE_INSTALL_FAILED',
    );
  });

  test('a downgrade is refused unless the caller allows it', () async {
    await fixtureInstaller.installer.install(bundleFixture(version: '1.1.0'));

    expect(
      await errorCode(
        fixtureInstaller.installer.install(bundleFixture(version: '1.0.0')),
      ),
      'PACKAGE_DOWNGRADE_BLOCKED',
    );
    expect(
      await fixtureInstaller.installer.installedVersions(_appId, '1.1.0'),
      <String>['1.1.0'],
    );

    final allowed = await fixtureInstaller.installer.install(
      bundleFixture(version: '1.0.0'),
      allowDowngrade: true,
    );
    expect(allowed.installed, isTrue);
    expect(
      await fixtureInstaller.installer.installedVersions(_appId, '1.0.0'),
      <String>['1.1.0', '1.0.0'],
    );
  });

  test('only the newest two versions are kept', () async {
    await fixtureInstaller.installer.install(bundleFixture(version: '1.0.0'));
    await fixtureInstaller.installer.install(bundleFixture(version: '1.1.0'));
    await fixtureInstaller.installer.install(bundleFixture(version: '1.2.0'));

    expect(
      await fixtureInstaller.installer.installedVersions(_appId, '1.2.0'),
      <String>['1.2.0', '1.1.0'],
    );
    expect(
      await fixtureInstaller.versionDir(_appId, '1.0.0').exists(),
      isFalse,
    );
  });

  test('a failed verification leaves no directory behind', () async {
    final installer = MiniAppInstaller(
      runtimeVersion: '2.25.3',
      versionDir: (appId, version) async =>
          p.join(fixtureInstaller.root.path, 'apps', appId, version),
    );

    expect(
      await errorCode(
        installer.install(Uint8List.fromList(utf8.encode('not a zip'))),
      ),
      'PACKAGE_INVALID',
    );
    expect(
      await Directory(p.join(fixtureInstaller.root.path, 'apps')).exists(),
      isFalse,
    );
  });

  test('a bundle for another Base Library is refused', () async {
    expect(
      await errorCode(
        fixtureInstaller.installer.install(bundleFixture(baseLibrary: '3.0.0')),
      ),
      'PACKAGE_RUNTIME_INCOMPATIBLE',
    );
  });

  test('a stale staging directory is removed and never listed', () async {
    final versionsDir = fixtureInstaller
        .versionDir(_appId, '1.0.0')
        .parent;
    await Directory(
      p.join(versionsDir.path, '0.9.0.staging'),
    ).create(recursive: true);

    await fixtureInstaller.installer.install(bundleFixture());

    expect(
      await Directory(p.join(versionsDir.path, '0.9.0.staging')).exists(),
      isFalse,
    );
    expect(
      await fixtureInstaller.installer.installedVersions(_appId, '1.0.0'),
      <String>['1.0.0'],
    );
  });

  test('isInstalled is true only for a verified install', () async {
    expect(
      await fixtureInstaller.installer.isInstalled(_appId, '1.0.0'),
      isFalse,
    );
    await fixtureInstaller.installer.install(bundleFixture());
    expect(
      await fixtureInstaller.installer.isInstalled(_appId, '1.0.0'),
      isTrue,
    );
    expect(
      await fixtureInstaller.installer.isInstalled(_appId, '9.9.9'),
      isFalse,
    );
  });
}
