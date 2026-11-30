import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:qchat/features/miniapps_host/miniapp_launcher.dart';

/// Build one installed version in a temporary root, mirroring the installer.
Future<String> _install(
  Directory root, {
  String appId = 'com.example.hello',
  String version = '1.0.0',
  String? entry,
  String appJson = '{"pages":["pages/index/index","pages/second/index"]}',
  bool marker = true,
}) async {
  final versionDir = p.join(
    root.path,
    'miniapps',
    'apps',
    appId,
    'versions',
    version,
  );
  await Directory(p.join(versionDir, 'build')).create(recursive: true);
  if (marker) {
    await File(p.join(versionDir, 'install.json')).writeAsString(
      jsonEncode(<String, Object?>{
        'format': 'qchat-miniapp-install',
        'formatVersion': 1,
        'appId': appId,
        'version': version,
        'packageSha256': 'b' * 64,
        'entry': ?entry,
      }),
    );
  }
  await File(p.join(versionDir, 'app.json')).writeAsString(appJson);
  await File(p.join(versionDir, 'app.js')).writeAsString('App({})');
  await File(p.join(versionDir, 'build', 'view.json')).writeAsString('{}');
  await Directory(p.join(versionDir, 'pages', 'index')).create(recursive: true);
  await File(
    p.join(versionDir, 'pages', 'index', 'index.js'),
  ).writeAsString('Page({})');
  await File(p.join(versionDir, 'pages', 'index', 'index.wxss')).writeAsString(
    '.body{}',
  );
  await File(p.join(versionDir, 'logo.png')).writeAsBytes(<int>[1, 2, 3]);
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

  test('reads the marker, app.json and every JavaScript module', () async {
    final versionDir = await _install(root, entry: 'pages/second/index');
    final installed = await readInstalledMiniApp(
      versionDir: versionDir,
      appId: 'com.example.hello',
      version: '1.0.0',
    );

    expect(installed.entry, 'pages/second/index');
    expect(installed.appDirectory, p.join(root.path, 'miniapps', 'apps', 'com.example.hello'));
    expect(installed.files.keys, containsAll(<String>['app.json', 'app.js', 'build/view.json', 'pages/index/index.js']));
    expect(installed.files, isNot(contains('install.json')));
    expect(installed.files, isNot(contains('pages/index/index.wxss')));
    expect(installed.files, isNot(contains('logo.png')));
    expect(installed.packageSha256, 'b' * 64);
  });

  test('falls back to the first declared page without a marker entry', () async {
    final versionDir = await _install(root);
    final installed = await readInstalledMiniApp(
      versionDir: versionDir,
      appId: 'com.example.hello',
      version: '1.0.0',
    );

    expect(installed.entry, 'pages/index/index');
  });

  test('refuses an entry the package does not declare', () async {
    final versionDir = await _install(root, entry: 'pages/missing/index');
    final installed = await readInstalledMiniApp(
      versionDir: versionDir,
      appId: 'com.example.hello',
      version: '1.0.0',
    );

    expect(installed.entry, 'pages/index/index');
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

  test('refuses a package without app.json', () async {
    final versionDir = await _install(root);
    await File(p.join(versionDir, 'app.json')).delete();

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

  test('refuses app.json without pages', () async {
    final versionDir = await _install(root, appJson: '{"window":{}}');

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
        versionDir: p.join(root.path, 'miniapps', 'apps', 'com.example.hello', 'versions', '9.9.9'),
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
