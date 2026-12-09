import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:qchat/features/miniapps_host/miniapp_installer.dart';
import 'package:qchat/features/miniapps_host/miniapp_package.dart';
import 'package:qchat/features/miniapps_store/miniapp_install_service.dart';
import 'package:qchat/features/miniapps_store/miniapp_library.dart';
import 'package:qchat/features/miniapps_store/store_api.dart';

final _now = DateTime.utc(2026, 11, 30, 12);

MiniAppManifest _manifest(
  String appId,
  String version, {
  String name = 'Hello',
  String minRuntimeVersion = '1.0.0',
}) => MiniAppManifest(
  appId: appId,
  version: version,
  name: name,
  minRuntimeVersion: minRuntimeVersion,
  entry: 'pages/index/index',
  pages: const ['pages/index/index'],
  permissions: const [],
  qxColorScheme: 'light',
  files: [
    MiniAppManifestFile(path: 'app.json', sha256: 'a' * 64, bytes: 12),
  ],
);

StoreApp _storeApp(
  String appId, {
  String name = 'Hello',
  String version = '1.1.0',
  String minRuntimeVersion = '1.0.0',
}) => StoreApp(
  appId: appId,
  name: name,
  description: 'description',
  iconUrl: '',
  category: 'tools',
  developerName: 'QChat',
  version: version,
  minRuntimeVersion: minRuntimeVersion,
  permissions: const [],
  updatedAt: '2026-11-30T00:00:00.000Z',
);

class _TempRoot {
  _TempRoot() : dir = Directory.systemTemp.createTempSync('qchat-library-');

  final Directory dir;

  String get path => dir.path;

  void dispose() {
    if (dir.existsSync()) dir.deleteSync(recursive: true);
  }
}

Future<MiniAppInstallResult> _install(
  _TempRoot root,
  String appId,
  String version, {
  String name = 'Hello',
  String fingerprint = 'f',
  String minRuntimeVersion = '1.0.0',
}) async {
  final versionDir = p.join(
    root.path,
    'apps',
    appId,
    'versions',
    version,
  );
  await Directory(p.join(versionDir, 'build')).create(recursive: true);
  await File(p.join(versionDir, 'app.json')).writeAsString('{"pages":["pages/index/index"]}');
  await File(p.join(versionDir, 'install.json')).writeAsString(
    jsonEncode({
      'format': 'qchat-miniapp-install',
      'formatVersion': 1,
      'appId': appId,
      'version': version,
      'name': name,
      'entry': 'pages/index/index',
      'fingerprint': fingerprint * (fingerprint.length == 64 ? 1 : 64),
      'installedAt': _now.toIso8601String(),
      'files': 1,
    }),
  );
  return MiniAppInstallResult(
    appId: appId,
    version: version,
    versionDir: versionDir,
    manifest: _manifest(
      appId,
      version,
      name: name,
      minRuntimeVersion: minRuntimeVersion,
    ),
    installed: true,
  );
}

class _FakeInstaller implements MiniAppInstallerFlow {
  _FakeInstaller(this._onInstall);

  final Future<MiniAppInstallResult> Function(String appId) _onInstall;
  final List<String> calls = <String>[];

  @override
  Future<MiniAppInstallResult> install(
    String appId, {
    void Function(MiniAppInstallStage stage)? onStage,
    bool update = false,
  }) {
    calls.add(appId);
    return _onInstall(appId);
  }
}

void main() {
  late _TempRoot root;
  late MiniAppLibrary library;

  setUp(() {
    root = _TempRoot();
    library = MiniAppLibrary.at(root.path, clock: () => _now);
  });

  tearDown(() => root.dispose());

  test('recordInstall writes an atomic index that a new instance reads', () async {
    final result = await _install(root, 'qchat.hello', '1.0.0');
    await library.recordInstall(result);

    final entry = library.entry('qchat.hello')!;
    expect(entry.installedVersion, '1.0.0');
    expect(entry.latestVersion, '1.0.0');
    expect(entry.name, 'Hello');
    expect(entry.versions['1.0.0']!.sha256.length, 64);
    expect(entry.versions['1.0.0']!.size, greaterThan(0));
    expect(entry.installedAt, _now);

    final index = jsonDecode(
      await File(p.join(root.path, 'library.json')).readAsString(),
    ) as Map<String, dynamic>;
    expect(index['format'], miniAppLibraryFormat);
    expect(index['formatVersion'], 1);

    final reopened = MiniAppLibrary.at(root.path, clock: () => _now);
    await reopened.load();
    expect(reopened.entry('qchat.hello')!.installedVersion, '1.0.0');
    expect(reopened.entry('qchat.hello')!.versions['1.0.0']!.size, entry.installedBytes);
  });

  test('a missing index rescans install markers and trusts only matches', () async {
    await _install(root, 'qchat.hello', '1.0.0', name: 'Hello');
    await _install(root, 'qchat.puzzle', '2.0.0', name: 'Puzzle');

    // A marker whose directory names do not agree is not an installed version.
    final mismatch = p.join(root.path, 'apps', 'qchat.hello', 'versions', '9.9.9');
    await Directory(mismatch).create(recursive: true);
    await File(p.join(mismatch, 'install.json')).writeAsString(
      jsonEncode({
        'format': 'qchat-miniapp-install',
        'appId': 'qchat.other',
        'version': '9.9.9',
        'fingerprint': 'a' * 64,
      }),
    );
    // A staging directory is never a version.
    final staging = p.join(root.path, 'apps', 'qchat.puzzle', 'versions', '2.0.0.staging');
    await Directory(staging).create(recursive: true);

    await library.load();

    expect(library.installed.map((entry) => entry.appId), [
      'qchat.hello',
      'qchat.puzzle',
    ]);
    expect(library.entry('qchat.hello')!.name, 'Hello');
    expect(library.entry('qchat.hello')!.installedBytes, greaterThan(0));
    expect(library.entry('qchat.hello')!.latestVersion, '1.0.0');
    expect(library.entry('qchat.puzzle')!.installedVersion, '2.0.0');
  });

  test('a corrupt index is rebuilt from the markers', () async {
    await _install(root, 'qchat.hello', '1.0.0');
    await File(p.join(root.path, 'library.json')).writeAsString('{not json');

    await library.load();

    expect(library.entry('qchat.hello')!.installedVersion, '1.0.0');
    final rewritten = jsonDecode(
      await File(p.join(root.path, 'library.json')).readAsString(),
    );
    expect(rewritten['format'], miniAppLibraryFormat);
  });

  test('recent and favorites are kept locally and ordered', () async {
    var now = _now;
    final local = MiniAppLibrary.at(root.path, clock: () => now);
    await local.recordInstall(await _install(root, 'qchat.hello', '1.0.0'));
    await local.recordInstall(await _install(root, 'qchat.puzzle', '1.0.0'));

    await local.recordOpened('qchat.hello');
    now = now.add(const Duration(minutes: 1));
    await local.recordOpened('qchat.puzzle');
    await local.setFavorite('qchat.hello', true);

    expect(local.recent.first.appId, 'qchat.puzzle');
    expect(local.favorites.single.appId, 'qchat.hello');

    final reopened = MiniAppLibrary.at(root.path, clock: () => _now);
    await reopened.load();
    expect(reopened.recent.first.appId, 'qchat.puzzle');
    expect(reopened.favorites.single.appId, 'qchat.hello');
  });

  test('mergeStore updates only known entries and reports updates', () async {
    await library.recordInstall(await _install(root, 'qchat.hello', '1.0.0'));

    await library.mergeStore([
      _storeApp('qchat.hello', name: 'Hello Store', version: '1.1.0'),
      _storeApp('qchat.unknown', version: '1.0.0'),
    ]);

    final entry = library.entry('qchat.hello')!;
    expect(entry.name, 'Hello Store');
    expect(entry.latestVersion, '1.1.0');
    expect(entry.hasUpdate, isTrue);
    expect(library.updates.single.appId, 'qchat.hello');
    expect(library.entry('qchat.unknown'), isNull);
  });

  test('pruneMissing removes only apps the store says are gone', () async {
    await library.recordInstall(await _install(root, 'qchat.hello', '1.0.0'));
    await library.recordInstall(await _install(root, 'qchat.gone', '1.0.0'));

    final asked = <String>[];
    final removed = await library.pruneMissing(
      [_storeApp('qchat.hello')],
      isGone: (appId) async {
        asked.add(appId);
        return appId == 'qchat.gone';
      },
    );

    expect(asked, ['qchat.gone']);
    expect(removed, ['qchat.gone']);
    expect(library.entry('qchat.gone'), isNull);
    expect(
      Directory(p.join(root.path, 'apps', 'qchat.gone')).existsSync(),
      isFalse,
    );
    expect(library.entry('qchat.hello'), isNotNull);
  });

  test('uninstall removes the package directory and the entry', () async {
    final result = await _install(root, 'qchat.hello', '1.0.0');
    await library.recordInstall(result);
    expect(Directory(result.versionDir).existsSync(), isTrue);

    await library.uninstall('qchat.hello');

    expect(library.entry('qchat.hello'), isNull);
    expect(Directory(p.join(root.path, 'apps', 'qchat.hello')).existsSync(), isFalse);
  });

  test('clearCache keeps the current version and reports freed bytes', () async {
    await library.recordInstall(await _install(root, 'qchat.hello', '1.0.0'));
    await library.recordInstall(await _install(root, 'qchat.hello', '1.1.0'));
    final before = library.cacheBytes;
    final oldDir = library.versionDir('qchat.hello', '1.0.0')!;

    final freed = await library.clearCache();

    expect(freed, greaterThan(0));
    expect(library.cacheBytes, lessThan(before));
    expect(library.entry('qchat.hello')!.installedVersion, '1.1.0');
    expect(library.versionDir('qchat.hello', '1.0.0'), isNull);
    expect(Directory(oldDir).existsSync(), isFalse);
    expect(Directory(library.versionDir('qchat.hello', '1.1.0')!).existsSync(), isTrue);
  });

  test('auto-update runs on every pass and the index drops the old block', () async {
    await library.recordInstall(await _install(root, 'qchat.hello', '1.0.0'));
    await library.mergeStore([_storeApp('qchat.hello', version: '1.1.0')]);

    final installer = _FakeInstaller(
      (_) async => _install(root, 'qchat.hello', '1.1.0'),
    );
    final report = await library.applyAutoUpdates(installer);

    expect(installer.calls, ['qchat.hello']);
    expect(report.updated.single.installedVersion, '1.1.0');

    // An index written before the toggle was removed still loads; the next
    // write simply leaves its `settings` block out.
    final index = jsonDecode(
      await File(p.join(root.path, 'library.json')).readAsString(),
    ) as Map<String, Object?>;
    expect(index.containsKey('settings'), isFalse);
    expect(library.entry('qchat.hello')!.installedVersion, '1.1.0');
  });

  test('auto-update installs a newer compatible version once', () async {
    await library.recordInstall(await _install(root, 'qchat.hello', '1.0.0'));
    await library.mergeStore([_storeApp('qchat.hello', version: '1.1.0')]);

    final installer = _FakeInstaller(
      (_) async => _install(root, 'qchat.hello', '1.1.0'),
    );
    final report = await library.applyAutoUpdates(installer);

    expect(installer.calls, ['qchat.hello']);
    expect(report.updated.single.installedVersion, '1.1.0');
    expect(library.entry('qchat.hello')!.installedVersion, '1.1.0');
    expect(library.updates, isEmpty);
  });

  test('auto-update skips an incompatible package and records a failure code', () async {
    await library.recordInstall(await _install(root, 'qchat.hello', '1.0.0'));
    await library.recordInstall(await _install(root, 'qchat.puzzle', '1.0.0'));
    await library.mergeStore([
      _storeApp('qchat.hello', version: '2.0.0', minRuntimeVersion: '99.0.0'),
      _storeApp('qchat.puzzle', name: 'Puzzle', version: '1.1.0'),
    ]);

    final installer = _FakeInstaller(
      (_) async => throw const MiniAppInstallFailure('DOWNLOAD_FAILED'),
    );
    final report = await library.applyAutoUpdates(installer);

    expect(installer.calls, ['qchat.puzzle']);
    expect(report.skipped.single.appId, 'qchat.hello');
    expect(report.failed.single.appId, 'qchat.puzzle');
    expect(report.failed.single.code, 'DOWNLOAD_FAILED');
    expect(library.entry('qchat.puzzle')!.installedVersion, '1.0.0');
  });

  test('an index pointing outside its root is not trusted', () async {
    final outside = Directory.systemTemp.createTempSync('qchat-outside-');
    addTearDown(() => outside.deleteSync(recursive: true));
    await File(p.join(root.path, 'library.json')).writeAsString(
      jsonEncode({
        'format': miniAppLibraryFormat,
        'formatVersion': 1,
        'settings': {'autoUpdate': false},
        'apps': [
          {
            'appId': 'qchat.evil',
            'name': 'Evil',
            'versions': {
              '1.0.0': {
                'version': '1.0.0',
                'sha256': 'a' * 64,
                'size': 1,
                'versionDir': p.join(outside.path, 'version'),
              },
            },
            'installedVersion': '1.0.0',
            'latestVersion': '1.0.0',
          },
        ],
      }),
    );

    await library.load();

    expect(library.entries, isEmpty);
  });

  test('formatMiniAppBytes uses binary units', () {
    expect(formatMiniAppBytes(0), '0 B');
    expect(formatMiniAppBytes(999), '999 B');
    expect(formatMiniAppBytes(1024), '1.0 KB');
    expect(formatMiniAppBytes(1536 * 1024), '1.5 MB');
  });
}
