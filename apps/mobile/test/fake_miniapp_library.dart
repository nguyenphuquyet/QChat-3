/// In-memory [MiniAppLibrary] for widget tests.
///
/// The real library owns `library.json` and the installer's directories. Widget
/// tests run inside `testWidgets`' fake-async zone, where the disk futures never
/// complete on their own, so a screen that refreshes on `initState` would hang.
/// This subclass keeps the same public surface but never touches the file
/// system; the index behaviour itself is covered by `miniapp_library_test.dart`.
library;

import 'package:qchat/features/miniapps_host/miniapp_installer.dart';
import 'package:qchat/features/miniapps_store/miniapp_install_service.dart';
import 'package:qchat/features/miniapps_store/miniapp_library.dart';
import 'package:qchat/features/miniapps_store/store_api.dart';

MiniAppLibraryVersion fakeLibraryVersion(String version, {int size = 2048}) =>
    MiniAppLibraryVersion(
      version: version,
      sha256: 'f' * 64,
      size: size,
      versionDir: '/fake/apps/app/versions/$version',
    );

MiniAppLibraryEntry fakeLibraryEntry({
  required String appId,
  String? name,
  String installedVersion = '1.0.0',
  String? latestVersion,
  bool favorite = false,
  DateTime? lastOpenedAt,
  String category = 'tools',
  Map<String, MiniAppLibraryVersion>? versions,
}) => MiniAppLibraryEntry(
  appId: appId,
  name: name ?? appId,
  iconUrl: '',
  category: category,
  developerName: 'QChat',
  minRuntimeVersion: '1.0.0',
  latestVersion: latestVersion ?? installedVersion,
  installedVersion: installedVersion,
  installedAt: DateTime.utc(2026, 11, 30),
  lastOpenedAt: lastOpenedAt,
  favorite: favorite,
  versions:
      versions ?? <String, MiniAppLibraryVersion>{
        installedVersion: fakeLibraryVersion(installedVersion),
      },
);

class FakeMiniAppLibrary extends MiniAppLibrary {
  FakeMiniAppLibrary({
    Iterable<MiniAppLibraryEntry> entries = const [],
    this.onAutoUpdate,
  }) : apps = <String, MiniAppLibraryEntry>{
         for (final entry in entries) entry.appId: entry,
       };

  final Map<String, MiniAppLibraryEntry> apps;

  /// Drives one auto-update pass. It receives the app id and returns the result
  /// the real installer would have produced; tests never download anything.
  Future<MiniAppInstallResult> Function(String appId)? onAutoUpdate;

  bool _loaded = true;
  int _opened = 0;

  @override
  bool get isLoaded => _loaded;

  @override
  List<MiniAppLibraryEntry> get entries {
    final list = apps.values.toList()
      ..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
    return List<MiniAppLibraryEntry>.unmodifiable(list);
  }

  @override
  MiniAppLibraryEntry? entry(String appId) => apps[appId];

  @override
  List<MiniAppLibraryEntry> get installed => List<MiniAppLibraryEntry>.unmodifiable(
    entries.where((entry) => entry.isInstalled),
  );

  @override
  List<MiniAppLibraryEntry> get updates => List<MiniAppLibraryEntry>.unmodifiable(
    entries.where((entry) => entry.hasUpdate),
  );

  @override
  List<MiniAppLibraryEntry> get favorites => List<MiniAppLibraryEntry>.unmodifiable(
    entries.where((entry) => entry.favorite),
  );

  @override
  List<MiniAppLibraryEntry> get recent {
    final list = apps.values.where((entry) => entry.lastOpenedAt != null).toList()
      ..sort((a, b) => b.lastOpenedAt!.compareTo(a.lastOpenedAt!));
    return List<MiniAppLibraryEntry>.unmodifiable(list.take(10));
  }

  @override
  int get cacheBytes =>
      apps.values.fold(0, (total, entry) => total + entry.cacheBytes);

  @override
  Future<void> load() async => _loaded = true;

  @override
  Future<void> mergeStore(Iterable<StoreApp> apps) async {}

  @override
  Future<List<String>> pruneMissing(
    Iterable<StoreApp> listed, {
    required Future<bool> Function(String appId) isGone,
  }) async {
    final known = <String>{for (final app in listed) app.appId};
    final removed = <String>[];
    for (final appId in apps.keys.toList()) {
      if (known.contains(appId)) continue;
      if (!await isGone(appId)) continue;
      apps.remove(appId);
      removed.add(appId);
    }
    return removed;
  }

  @override
  Future<void> mergeStoreDetail(StoreAppDetail detail) async {}

  @override
  Future<void> recordInstall(MiniAppInstallResult result) async {
    final existing = apps[result.appId];
    final versions = Map<String, MiniAppLibraryVersion>.of(
      existing?.versions ?? const <String, MiniAppLibraryVersion>{},
    );
    versions[result.version] = fakeLibraryVersion(result.version);
    apps[result.appId] = MiniAppLibraryEntry(
      appId: result.appId,
      name: existing?.name ?? result.manifest.name,
      iconUrl: existing?.iconUrl ?? '',
      category: existing?.category ?? '',
      developerName: existing?.developerName ?? '',
      minRuntimeVersion: result.manifest.minRuntimeVersion,
      latestVersion: result.version,
      installedVersion: result.version,
      installedAt: DateTime.utc(2026, 11, 30),
      lastOpenedAt: existing?.lastOpenedAt,
      favorite: existing?.favorite ?? false,
      versions: versions,
    );
  }

  @override
  Future<void> recordOpened(String appId) async {
    final existing = apps[appId];
    if (existing == null) return;
    _opened += 1;
    apps[appId] = existing.copyWith(
      lastOpenedAt: DateTime.utc(
        2026,
        11,
        30,
        12,
        0,
      ).add(Duration(seconds: _opened)),
    );
  }

  @override
  Future<void> setFavorite(String appId, bool value) async {
    final existing = apps[appId];
    if (existing == null) return;
    apps[appId] = existing.copyWith(favorite: value);
  }

  @override
  Future<void> uninstall(String appId) async => apps.remove(appId);

  @override
  Future<int> clearCache() async {
    var freed = 0;
    for (final entry in apps.values.toList()) {
      final keep = entry.installedVersion;
      final versions = Map<String, MiniAppLibraryVersion>.of(entry.versions);
      for (final version in entry.versions.values.toList()) {
        if (version.version == keep) continue;
        versions.remove(version.version);
        freed += version.size;
      }
      if (versions.length != entry.versions.length) {
        apps[entry.appId] = entry.copyWith(versions: versions);
      }
    }
    return freed;
  }

  @override
  Future<MiniAppAutoUpdateReport> applyAutoUpdates(
    MiniAppInstallerFlow installer,
  ) async {
    final report = MiniAppAutoUpdateReport();
    for (final entry in updates) {
      final run = onAutoUpdate;
      if (run == null) {
        report.skipped.add(entry);
        continue;
      }
      try {
        final result = await run(entry.appId);
        final versions = Map<String, MiniAppLibraryVersion>.of(entry.versions);
        versions[result.version] = fakeLibraryVersion(result.version);
        apps[entry.appId] = entry.copyWith(
          installedVersion: result.version,
          latestVersion: result.version,
          versions: versions,
        );
        report.updated.add(apps[entry.appId]!);
      } on Object catch (error) {
        report.failed.add(
          MiniAppAutoUpdateFailure(
            entry.appId,
            error is MiniAppInstallFailure
                ? error.code
                : error.runtimeType.toString(),
          ),
        );
      }
    }
    return report;
  }
}
