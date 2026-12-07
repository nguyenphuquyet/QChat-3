import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:qchat/features/miniapps_host/miniapp_launcher.dart';

/// Build one installed bundle in a temporary root, mirroring the installer.
Future<String> _install(
  Directory root, {
  String appId = 'com.example.hello',
  String version = '1.0.0',
  String entry = 'pages/index/index',
  String name = 'Hello',
  bool marker = true,
  bool manifest = true,
  String format = 'qchat-miniapp-bundle',
  String? backgroundColor = '#fff5f9',
}) async {
  final versionDir = p.join(
    root.path,
    'miniapps',
    'apps',
    appId,
    'versions',
    version,
  );
  await Directory(versionDir).create(recursive: true);
  if (marker) {
    await File(p.join(versionDir, 'install.json')).writeAsString(
      jsonEncode(<String, Object?>{
        'format': 'qchat-miniapp-install',
        'formatVersion': 1,
        'manifestFormat': 'qchat-miniapp-bundle',
        'appId': appId,
        'version': version,
        'name': name,
        'entry': entry,
        'packageSha256': 'b' * 64,
      }),
    );
  }
  if (manifest) {
    await File(p.join(versionDir, 'manifest.json')).writeAsString(
      jsonEncode(<String, Object?>{
        'format': format,
        'formatVersion': 1,
        'appId': appId,
        'version': version,
        'name': name,
        'entryPage': entry,
        'pages': <String>['pages/index/index', 'pages/second/index'],
      }),
    );
  }
  await File(p.join(versionDir, 'app-service.js')).writeAsString('App({})');
  await File(p.join(versionDir, 'app.wxml.js')).writeAsString('{}');
  if (backgroundColor != null) {
    await File(p.join(versionDir, 'app-config.json')).writeAsString(
      jsonEncode(<String, Object?>{
        'pages': <String>['pages/index/index', 'pages/second/index'],
        'window': <String, Object?>{'backgroundColor': backgroundColor},
      }),
    );
  }
  return versionDir;
}

void main() {
  late Directory root;

  setUp(() async {
    root = await Directory.systemTemp.createTemp('qchat-launch-');
  });

  tearDown(() async {
    if (await root.exists()) await root.delete(recursive: true);
  });

  test('reads the marker and the bundle manifest', () async {
    final versionDir = await _install(root, entry: 'pages/second/index');
    final installed = await readInstalledMiniApp(
      versionDir: versionDir,
      appId: 'com.example.hello',
      version: '1.0.0',
    );

    expect(installed.entry, 'pages/second/index');
    expect(installed.name, 'Hello');
    expect(installed.versionDir, versionDir);
    expect(installed.packageSha256, 'b' * 64);
    expect(installed.backgroundColor, '#FFF5F9');
  });

  test('falls back to white when the bundle declares no background', () async {
    final versionDir = await _install(root, backgroundColor: null);
    final installed = await readInstalledMiniApp(
      versionDir: versionDir,
      appId: 'com.example.hello',
      version: '1.0.0',
    );

    expect(installed.backgroundColor, '#FFFFFF');
  });

  test('refuses a directory without an install marker', () async {
    final versionDir = await _install(root, marker: false);

    await expectLater(
      readInstalledMiniApp(
        versionDir: versionDir,
        appId: 'com.example.hello',
        version: '1.0.0',
      ),
      throwsA(
        isA<MiniAppLaunchError>().having(
          (error) => error.code,
          'code',
          'LAUNCH_NOT_INSTALLED',
        ),
      ),
    );
  });

  test('refuses a marker for another app or version', () async {
    final versionDir = await _install(root);

    await expectLater(
      readInstalledMiniApp(
        versionDir: versionDir,
        appId: 'com.example.other',
        version: '1.0.0',
      ),
      throwsA(
        isA<MiniAppLaunchError>().having(
          (error) => error.code,
          'code',
          'LAUNCH_PACKAGE_UNREADABLE',
        ),
      ),
    );
  });

  test('refuses a bundle without manifest.json', () async {
    final versionDir = await _install(root, manifest: false);

    await expectLater(
      readInstalledMiniApp(
        versionDir: versionDir,
        appId: 'com.example.hello',
        version: '1.0.0',
      ),
      throwsA(
        isA<MiniAppLaunchError>().having(
          (error) => error.code,
          'code',
          'LAUNCH_PACKAGE_UNREADABLE',
        ),
      ),
    );
  });

  test('refuses a manifest of another runtime type', () async {
    final versionDir = await _install(root, format: 'qchat-view-bundle');

    await expectLater(
      readInstalledMiniApp(
        versionDir: versionDir,
        appId: 'com.example.hello',
        version: '1.0.0',
      ),
      throwsA(
        isA<MiniAppLaunchError>().having(
          (error) => error.code,
          'code',
          'LAUNCH_PACKAGE_UNREADABLE',
        ),
      ),
    );
  });

  test('refuses a manifest without an entry page', () async {
    final versionDir = await _install(root, entry: '');

    await expectLater(
      readInstalledMiniApp(
        versionDir: versionDir,
        appId: 'com.example.hello',
        version: '1.0.0',
      ),
      throwsA(
        isA<MiniAppLaunchError>().having(
          (error) => error.code,
          'code',
          'LAUNCH_PACKAGE_UNREADABLE',
        ),
      ),
    );
  });

  test('refuses a missing version directory', () async {
    await expectLater(
      readInstalledMiniApp(
        versionDir: p.join(
          root.path,
          'miniapps',
          'apps',
          'com.example.hello',
          'versions',
          '9.9.9',
        ),
        appId: 'com.example.hello',
        version: '9.9.9',
      ),
      throwsA(
        isA<MiniAppLaunchError>().having(
          (error) => error.code,
          'code',
          'LAUNCH_NOT_INSTALLED',
        ),
      ),
    );
  });
}
