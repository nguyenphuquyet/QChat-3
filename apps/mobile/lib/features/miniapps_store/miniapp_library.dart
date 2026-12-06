/// The per-device Mini App library index (ADR 038 §3).
///
/// Package bytes stay owned by the installer. This file only records what the
/// user sees: which app and version is installed, the verified fingerprint, the
/// size, the last time it was opened, the favorite flag and the last version the
/// store advertised. Recent, installed, updates and the cache size are derived
/// from it, never from a second copy of a package.
///
/// The index is a cache, not an authority. When `library.json` is missing or
/// corrupt the library rescans the installer's version directories and rebuilds
/// every entry its `install.json` marker can prove. There is no server route for
/// favorites or recent, so those lists are local to this device and the UI must
/// say so.
library;

import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../miniapps_host/miniapp_installer.dart';
import '../miniapps_host/miniapp_package.dart';
import 'miniapp_install_service.dart';
import 'store_api.dart';

/// The JSON format marker. A file with any other value is not this index.
const String miniAppLibraryFormat = 'qchat-miniapp-library';
const int miniAppLibraryFormatVersion = 1;

/// One verified version kept on disk.
class MiniAppLibraryVersion {
  const MiniAppLibraryVersion({
    required this.version,
    required this.sha256,
    required this.size,
    required this.versionDir,
    this.packageSha256 = '',
  });

  final String version;

  /// The installer's package fingerprint; empty when its marker could not be
  /// read, in which case the next rescan replaces it.
  final String sha256;

  /// SHA-256 of the exact bundle ZIP bytes, the digest telemetry reports. Older
  /// markers do not have it; an empty value means the event is not sent.
  final String packageSha256;

  /// Bytes of the installed directory, so cache size and clear-cache report the
  /// real disk figure instead of a second estimate.
  final int size;

  /// The installer's absolute version directory, always under the library root.
  final String versionDir;

  Map<String, Object?> toJson() => <String, Object?>{
    'version': version,
    'sha256': sha256,
    'packageSha256': packageSha256,
    'size': size,
    'versionDir': versionDir,
  };

  static MiniAppLibraryVersion? fromJson(
    String version,
    Object? value,
    String rootDir,
  ) {
    if (version.isEmpty || value is! Map<String, Object?>) return null;
    final sha256 = value['sha256'];
    final packageSha256 = value['packageSha256'];
    final size = value['size'];
    final versionDir = value['versionDir'];
    if (sha256 is! String || size is! int || size < 0) return null;
    if (versionDir is! String || versionDir.isEmpty) return null;
    final normalizedRoot = p.normalize(rootDir);
    final normalizedDir = p.normalize(versionDir);
    if (!p.isWithin(normalizedRoot, normalizedDir)) return null;
    return MiniAppLibraryVersion(
      version: version,
      sha256: sha256,
      packageSha256: packageSha256 is String ? packageSha256 : '',
      size: size,
      versionDir: normalizedDir,
    );
  }
}

/// One app in the library.
class MiniAppLibraryEntry {
  const MiniAppLibraryEntry({
    required this.appId,
    required this.name,
    required this.iconUrl,
    required this.category,
    required this.developerName,
    required this.minRuntimeVersion,
    required this.latestVersion,
    required this.installedVersion,
    required this.installedAt,
    required this.lastOpenedAt,
    required this.favorite,
    required this.versions,
  });

  final String appId;
  final String name;
  final String iconUrl;
  final String category;
  final String developerName;

  /// The `minRuntimeVersion` of the latest store release, when known.
  final String minRuntimeVersion;

  /// The last version the store advertised for this app.
  final String? latestVersion;

  /// The version the launcher opens.
  final String? installedVersion;

  final DateTime? installedAt;
  final DateTime? lastOpenedAt;
  final bool favorite;

  /// Every verified version kept on disk, keyed by version.
  final Map<String, MiniAppLibraryVersion> versions;

  bool get isInstalled => installedVersion != null;

  bool get hasUpdate =>
      installedVersion != null &&
      latestVersion != null &&
      compareMiniAppVersions(latestVersion!, installedVersion!) > 0;

  int get cacheBytes =>
      versions.values.fold(0, (total, version) => total + version.size);

  /// Bytes of the version the launcher opens.
  int get installedBytes => installedVersion == null
      ? 0
      : versions[installedVersion]?.size ?? 0;

  String? get installedVersionDir =>
      installedVersion == null ? null : versions[installedVersion]?.versionDir;

  MiniAppLibraryEntry copyWith({
    String? name,
    String? iconUrl,
    String? category,
    String? developerName,
    String? minRuntimeVersion,
    String? latestVersion,
    String? installedVersion,
    DateTime? installedAt,
    DateTime? lastOpenedAt,
    bool? favorite,
    Map<String, MiniAppLibraryVersion>? versions,
  }) => MiniAppLibraryEntry(
    appId: appId,
    name: name ?? this.name,
    iconUrl: iconUrl ?? this.iconUrl,
    category: category ?? this.category,
    developerName: developerName ?? this.developerName,
    minRuntimeVersion: minRuntimeVersion ?? this.minRuntimeVersion,
    latestVersion: latestVersion ?? this.latestVersion,
    installedVersion: installedVersion ?? this.installedVersion,
    installedAt: installedAt ?? this.installedAt,
    lastOpenedAt: lastOpenedAt ?? this.lastOpenedAt,
    favorite: favorite ?? this.favorite,
    versions: versions ?? this.versions,
  );

  Map<String, Object?> toJson() => <String, Object?>{
    'appId': appId,
    'name': name,
    'iconUrl': iconUrl,
    'category': category,
    'developerName': developerName,
    'minRuntimeVersion': minRuntimeVersion,
    'latestVersion': latestVersion,
    'installedVersion': installedVersion,
    'installedAt': installedAt?.toUtc().toIso8601String(),
    'lastOpenedAt': lastOpenedAt?.toUtc().toIso8601String(),
    'favorite': favorite,
    'versions': <String, Object?>{
      for (final entry in versions.entries) entry.key: entry.value.toJson(),
    },
  };

  static MiniAppLibraryEntry? fromJson(Object? value, String rootDir) {
    if (value is! Map<String, Object?>) return null;
    final appId = value['appId'];
    if (appId is! String || appId.isEmpty) return null;
    final rawVersions = value['versions'];
    if (rawVersions is! Map<String, Object?>) return null;
    final versions = <String, MiniAppLibraryVersion>{};
    for (final raw in rawVersions.entries) {
      final version = MiniAppLibraryVersion.fromJson(
        raw.key,
        raw.value,
        rootDir,
      );
      if (version == null) return null;
      versions[raw.key] = version;
    }
    Object? raw(String key) => value[key];
    String string(String key) {
      final field = raw(key);
      return field is String ? field : '';
    }

    final installedVersion = _optionalString(raw('installedVersion'));
    if (installedVersion != null && !versions.containsKey(installedVersion)) {
      return null;
    }
    return MiniAppLibraryEntry(
      appId: appId,
      name: string('name').isEmpty ? appId : string('name'),
      iconUrl: string('iconUrl'),
      category: string('category'),
      developerName: string('developerName'),
      minRuntimeVersion: string('minRuntimeVersion'),
      latestVersion: _optionalString(raw('latestVersion')),
      installedVersion: installedVersion,
      installedAt: _date(raw('installedAt')),
      lastOpenedAt: _date(raw('lastOpenedAt')),
      favorite: raw('favorite') == true,
      versions: versions,
    );
  }
}

String? _optionalString(Object? value) =>
    value is String && value.isNotEmpty ? value : null;

DateTime? _date(Object? value) =>
    value is String ? DateTime.tryParse(value)?.toUtc() : null;

/// Global library settings; only auto-update exists today.
class MiniAppLibrarySettings {
  const MiniAppLibrarySettings({this.autoUpdate = false});

  final bool autoUpdate;

  MiniAppLibrarySettings copyWith({bool? autoUpdate}) =>
      MiniAppLibrarySettings(autoUpdate: autoUpdate ?? this.autoUpdate);

  Map<String, Object?> toJson() => <String, Object?>{
    'autoUpdate': autoUpdate,
  };
}

/// The result of one auto-update pass.
class MiniAppAutoUpdateReport {
  MiniAppAutoUpdateReport();

  final List<MiniAppLibraryEntry> updated = <MiniAppLibraryEntry>[];
  final List<MiniAppAutoUpdateFailure> failed = <MiniAppAutoUpdateFailure>[];
  final List<MiniAppLibraryEntry> skipped = <MiniAppLibraryEntry>[];

  bool get isEmpty => updated.isEmpty && failed.isEmpty && skipped.isEmpty;
}

class MiniAppAutoUpdateFailure {
  const MiniAppAutoUpdateFailure(this.appId, this.code);

  final String appId;
  final String code;
}

/// Reads and writes `miniapps/library.json`, and rebuilds it from disk when the
/// file is missing or corrupt.
class MiniAppLibrary {
  MiniAppLibrary({
    Future<String> Function()? root,
    DateTime Function()? clock,
    int autoUpdateLimit = 10,
  }) : _root = root ?? defaultRoot,
       _clock = clock ?? DateTime.now,
       _autoUpdateLimit = autoUpdateLimit;

  /// A library rooted at [rootDir]; used by tests and one-off support tools.
  factory MiniAppLibrary.at(String rootDir, {DateTime Function()? clock}) =>
      MiniAppLibrary(root: () async => rootDir, clock: clock);

  /// `<Application Support>/miniapps`, the same root the native host uses for
  /// `filesDir` (Android) and Application Support (iOS) (ADR 011).
  static Future<String> defaultRoot() async {
    final support = await getApplicationSupportDirectory();
    return p.join(support.path, 'miniapps');
  }

  final Future<String> Function() _root;
  final DateTime Function() _clock;
  final int _autoUpdateLimit;

  final Map<String, MiniAppLibraryEntry> _apps = <String, MiniAppLibraryEntry>{};
  MiniAppLibrarySettings _settings = const MiniAppLibrarySettings();
  Future<void>? _writes;
  bool _loaded = false;
  String? _rootDir;

  bool get isLoaded => _loaded;

  MiniAppLibrarySettings get settings => _settings;

  /// Every entry, by name, with installed apps first.
  List<MiniAppLibraryEntry> get entries {
    final list = _apps.values.toList()
      ..sort((a, b) {
        if (a.isInstalled != b.isInstalled) return a.isInstalled ? -1 : 1;
        return a.name.toLowerCase().compareTo(b.name.toLowerCase());
      });
    return List<MiniAppLibraryEntry>.unmodifiable(list);
  }

  MiniAppLibraryEntry? entry(String appId) => _apps[appId];

  List<MiniAppLibraryEntry> get installed => List<MiniAppLibraryEntry>.unmodifiable(
    entries.where((entry) => entry.isInstalled),
  );

  List<MiniAppLibraryEntry> get updates => List<MiniAppLibraryEntry>.unmodifiable(
    entries.where((entry) => entry.hasUpdate),
  );

  List<MiniAppLibraryEntry> get favorites => List<MiniAppLibraryEntry>.unmodifiable(
    entries.where((entry) => entry.favorite),
  );

  /// The last ten apps that were opened, newest first.
  List<MiniAppLibraryEntry> get recent {
    final list =
        _apps.values.where((entry) => entry.lastOpenedAt != null).toList()
          ..sort((a, b) => b.lastOpenedAt!.compareTo(a.lastOpenedAt!));
    return List<MiniAppLibraryEntry>.unmodifiable(list.take(10));
  }

  int get cacheBytes =>
      _apps.values.fold(0, (total, entry) => total + entry.cacheBytes);

  /// Read the index once. A missing or corrupt file triggers a rescan of the
  /// installer's marker files and rewrites the index from what it can prove.
  Future<void> load() async {
    if (_loaded) return;
    _rootDir = await _root();
    final file = File(p.join(_rootDir!, 'library.json'));
    final decoded = await _readIndex(file);
    if (decoded != null) {
      _apps
        ..clear()
        ..addAll(decoded.$1);
      _settings = decoded.$2;
      await _dropMissingVersions();
    } else {
      _apps
        ..clear()
        ..addAll(await _scanInstalled());
      _settings = const MiniAppLibrarySettings();
      await _save();
    }
    _loaded = true;
  }

  /// The installed version directory for [appId], or null when it is not
  /// installed. The caller still opens through the platform channel.
  String? versionDir(String appId, String version) =>
      _apps[appId]?.versions[version]?.versionDir;

  /// Record a successful install or update. Package bytes were already written
  /// by [MiniAppInstaller]; this only reads the marker and updates the index.
  Future<void> recordInstall(MiniAppInstallResult result) async {
    await load();
    final marker = await _readMarker(result.versionDir);
    final existing = _apps[result.appId];
    final versions = Map<String, MiniAppLibraryVersion>.of(
      existing?.versions ?? const <String, MiniAppLibraryVersion>{},
    );
    final size = await _directoryBytes(result.versionDir);
    versions[result.version] = MiniAppLibraryVersion(
      version: result.version,
      sha256: marker?['fingerprint'] is String
          ? marker!['fingerprint'] as String
          : '',
      packageSha256: result.packageSha256.isNotEmpty
          ? result.packageSha256
          : (marker?['packageSha256'] is String
                ? marker!['packageSha256'] as String
                : ''),
      size: size,
      versionDir: p.normalize(result.versionDir),
    );
    final latest = existing?.latestVersion;
    final metadataName = existing?.name.trim().isNotEmpty == true
        ? existing!.name
        : result.manifest.name;
    _apps[result.appId] = MiniAppLibraryEntry(
      appId: result.appId,
      name: metadataName,
      iconUrl: existing?.iconUrl ?? '',
      category: existing?.category ?? '',
      developerName: existing?.developerName ?? '',
      minRuntimeVersion:
          existing?.minRuntimeVersion ?? result.manifest.minRuntimeVersion,
      latestVersion:
          latest == null ||
              compareMiniAppVersions(result.version, latest) > 0
          ? result.version
          : latest,
      installedVersion: result.version,
      installedAt: _date(marker?['installedAt']) ?? _clock().toUtc(),
      lastOpenedAt: existing?.lastOpenedAt,
      favorite: existing?.favorite ?? false,
      versions: versions,
    );
    await _save();
  }

  /// Merge the store's latest metadata into entries already known locally.
  ///
  /// The index never grows just because the store is large: favorites and
  /// installed apps are the only rows that exist, and they are the only rows
  /// this method touches.
  Future<void> mergeStore(Iterable<StoreApp> apps) async {
    await load();
    var changed = false;
    for (final app in apps) {
      final existing = _apps[app.appId];
      if (existing == null) continue;
      final updated = existing.copyWith(
        name: app.name.isEmpty ? null : app.name,
        iconUrl: app.iconUrl,
        category: app.category,
        developerName: app.developerName,
        minRuntimeVersion: app.minRuntimeVersion.isEmpty
            ? null
            : app.minRuntimeVersion,
        latestVersion: app.version.isEmpty ? null : app.version,
      );
      if (_differs(existing, updated)) {
        _apps[app.appId] = updated;
        changed = true;
      }
    }
    if (changed) await _save();
  }

  /// Merge one detail response, for a screen that did not load the list.
  Future<void> mergeStoreDetail(StoreAppDetail detail) async {
    await load();
    final existing = _apps[detail.appId];
    if (existing == null) return;
    final updated = existing.copyWith(
      name: detail.name.isEmpty ? null : detail.name,
      iconUrl: detail.iconUrl,
      category: detail.category,
      developerName: detail.developerName,
      minRuntimeVersion: detail.package.minRuntimeVersion.isEmpty
          ? null
          : detail.package.minRuntimeVersion,
      latestVersion: detail.version.isEmpty ? null : detail.version,
    );
    if (!_differs(existing, updated)) return;
    _apps[detail.appId] = updated;
    await _save();
  }

  Future<void> recordOpened(String appId) async {
    await load();
    final existing = _apps[appId];
    if (existing == null) return;
    _apps[appId] = existing.copyWith(lastOpenedAt: _clock().toUtc());
    await _save();
  }

  Future<void> setFavorite(String appId, bool value) async {
    await load();
    final existing = _apps[appId];
    if (existing == null || existing.favorite == value) return;
    _apps[appId] = existing.copyWith(favorite: value);
    await _save();
  }

  Future<void> setAutoUpdate(bool value) async {
    await load();
    if (_settings.autoUpdate == value) return;
    _settings = _settings.copyWith(autoUpdate: value);
    await _save();
  }

  /// Remove one app's package bytes, storage and index entry.
  Future<void> uninstall(String appId) async {
    await load();
    final root = _rootDir!;
    final target = p.normalize(p.join(root, 'apps', appId));
    if (p.isWithin(p.normalize(root), target)) {
      final dir = Directory(target);
      if (await dir.exists()) await dir.delete(recursive: true);
    }
    if (_apps.remove(appId) != null) await _save();
  }

  /// Delete every kept version except the one the launcher opens.
  ///
  /// Returns the bytes freed. Packages the user installed stay installed; only
  /// the installer's extra kept version and its copies are removed.
  Future<int> clearCache() async {
    await load();
    var freed = 0;
    var changed = false;
    for (final entry in _apps.values.toList()) {
      final keep = entry.installedVersion;
      final versions = Map<String, MiniAppLibraryVersion>.of(entry.versions);
      for (final version in entry.versions.values.toList()) {
        if (version.version == keep) continue;
        final dir = Directory(version.versionDir);
        if (await dir.exists()) {
          try {
            await dir.delete(recursive: true);
          } on FileSystemException {
            continue;
          }
        }
        versions.remove(version.version);
        freed += version.size;
        changed = true;
      }
      if (versions.length != entry.versions.length) {
        _apps[entry.appId] = entry.copyWith(versions: versions);
      }
    }
    if (changed) await _save();
    return freed;
  }

  /// Update installed apps when the setting is on.
  ///
  /// One pass, bounded by `autoUpdateLimit`. An incompatible package or a failed
  /// download is recorded by code and left installed at its current version; the
  /// next pass may try again. It never loops and never claims a silent success.
  Future<MiniAppAutoUpdateReport> applyAutoUpdates(
    MiniAppInstallerFlow installer,
  ) async {
    await load();
    final report = MiniAppAutoUpdateReport();
    if (!_settings.autoUpdate) return report;
    var attempts = 0;
    for (final entry in updates) {
      if (attempts >= _autoUpdateLimit) {
        report.skipped.add(entry);
        continue;
      }
      attempts += 1;
      if (entry.minRuntimeVersion.isNotEmpty &&
          !satisfiesRuntimeVersion(
            entry.minRuntimeVersion,
            miniAppHostRuntimeVersion,
          )) {
        report.skipped.add(entry);
        continue;
      }
      try {
        final result = await installer.install(entry.appId, update: true);
        await recordInstall(result);
        final updated = _apps[entry.appId];
        if (updated != null) report.updated.add(updated);
      } on Object catch (error) {
        report.failed.add(
          MiniAppAutoUpdateFailure(entry.appId, _errorCode(error)),
        );
      }
    }
    return report;
  }

  Future<(Map<String, MiniAppLibraryEntry>, MiniAppLibrarySettings)?>
  _readIndex(File file) async {
    if (!await file.exists()) return null;
    try {
      final decoded = jsonDecode(await file.readAsString());
      if (decoded is! Map<String, Object?>) return null;
      if (decoded['format'] != miniAppLibraryFormat) return null;
      if (decoded['formatVersion'] != miniAppLibraryFormatVersion) return null;
      final rawApps = decoded['apps'];
      if (rawApps is! List) return null;
      final apps = <String, MiniAppLibraryEntry>{};
      for (final raw in rawApps) {
        final entry = MiniAppLibraryEntry.fromJson(raw, _rootDir!);
        if (entry == null) return null;
        apps[entry.appId] = entry;
      }
      final rawSettings = decoded['settings'];
      final autoUpdate =
          rawSettings is Map<String, Object?> &&
          rawSettings['autoUpdate'] == true;
      return (apps, MiniAppLibrarySettings(autoUpdate: autoUpdate));
    } on Object {
      return null;
    }
  }

  /// Rebuild from `<root>/apps/<appId>/versions/<version>/install.json`.
  Future<Map<String, MiniAppLibraryEntry>> _scanInstalled() async {
    final root = _rootDir!;
    final appsDir = Directory(p.join(root, 'apps'));
    final found = <String, MiniAppLibraryEntry>{};
    if (!await appsDir.exists()) return found;

    await for (final appDir in appsDir.list(followLinks: false)) {
      if (appDir is! Directory) continue;
      final appId = p.basename(appDir.path);
      if (appId.isEmpty) continue;
      final versions = <String, MiniAppLibraryVersion>{};
      final versionsDir = Directory(p.join(appDir.path, 'versions'));
      if (!await versionsDir.exists()) continue;
      await for (final versionDir in versionsDir.list(followLinks: false)) {
        if (versionDir is! Directory) continue;
        final versionName = p.basename(versionDir.path);
        if (versionName.endsWith('.staging')) continue;
        final marker = await _readMarker(versionDir.path);
        if (marker == null) continue;
        if (marker['appId'] != appId || marker['version'] != versionName) {
          continue;
        }
        versions[versionName] = MiniAppLibraryVersion(
          version: versionName,
          sha256: marker['fingerprint'] is String
              ? marker['fingerprint'] as String
              : '',
          packageSha256: marker['packageSha256'] is String
              ? marker['packageSha256'] as String
              : '',
          size: await _directoryBytes(versionDir.path),
          versionDir: p.normalize(versionDir.path),
        );
      }
      if (versions.isEmpty) continue;
      final newest = versions.keys.reduce(
        (a, b) => compareMiniAppVersions(a, b) >= 0 ? a : b,
      );
      final marker = await _readMarker(versions[newest]!.versionDir);
      final markerName = marker?['name'];
      found[appId] = MiniAppLibraryEntry(
        appId: appId,
        name: markerName is String && markerName.isNotEmpty ? markerName : appId,
        iconUrl: '',
        category: '',
        developerName: '',
        minRuntimeVersion: '',
        latestVersion: newest,
        installedVersion: newest,
        installedAt: _date(marker?['installedAt']),
        lastOpenedAt: null,
        favorite: false,
        versions: versions,
      );
    }
    return found;
  }

  /// Drop a kept version whose directory disappeared, and an app whose installed
  /// version is gone. A stale row must read as "not installed", not as a button
  /// that opens nothing.
  Future<void> _dropMissingVersions() async {
    var changed = false;
    for (final entry in _apps.values.toList()) {
      final versions = Map<String, MiniAppLibraryVersion>.of(entry.versions);
      for (final version in entry.versions.values.toList()) {
        if (!await Directory(version.versionDir).exists()) {
          versions.remove(version.version);
          changed = true;
        }
      }
      final installed = entry.installedVersion;
      if (installed == null) {
        if (versions.length != entry.versions.length) {
          _apps[entry.appId] = entry.copyWith(versions: versions);
        }
        continue;
      }
      if (!versions.containsKey(installed)) {
        _apps.remove(entry.appId);
        changed = true;
      } else if (versions.length != entry.versions.length) {
        _apps[entry.appId] = entry.copyWith(versions: versions);
      }
    }
    if (changed) await _save();
  }

  Future<void> _save() {
    // Start the first write in the caller's zone. Chaining onto a future that
    // was created earlier (for example when the library is built inside a
    // widget test's fake-async zone) would schedule the write in that zone's
    // microtask queue and never complete while a real caller awaits it.
    final previous = _writes;
    final next = previous == null
        ? _writeIndex()
        : previous.then((_) => _writeIndex());
    _writes = next.catchError((Object _) {});
    return next;
  }

  Future<void> _writeIndex() async {
    final root = _rootDir ??= await _root();
    await Directory(root).create(recursive: true);
    final file = File(p.join(root, 'library.json'));
    final temp = File('${file.path}.tmp');
    final apps = _apps.values.toList()
      ..sort((a, b) => a.appId.compareTo(b.appId));
    final text = jsonEncode(<String, Object?>{
      'format': miniAppLibraryFormat,
      'formatVersion': miniAppLibraryFormatVersion,
      'settings': _settings.toJson(),
      'apps': [for (final entry in apps) entry.toJson()],
    });
    await temp.writeAsString(text, flush: true);
    if (Platform.isWindows && await file.exists()) {
      // Windows cannot rename over an existing file. The delete+rename keeps the
      // index replaceable; a crash between the two is recovered by the rescan.
      await file.delete();
    }
    await temp.rename(file.path);
  }

  Future<Map<String, Object?>?> _readMarker(String versionDir) async {
    try {
      final value = jsonDecode(
        await File(p.join(versionDir, 'install.json')).readAsString(),
      );
      if (value is! Map<String, Object?>) return null;
      if (value['format'] != 'qchat-miniapp-install') return null;
      return value;
    } on Object {
      return null;
    }
  }

  Future<int> _directoryBytes(String dirPath) async {
    final dir = Directory(dirPath);
    if (!await dir.exists()) return 0;
    var total = 0;
    try {
      await for (final entity in dir.list(recursive: true, followLinks: false)) {
        if (entity is File) total += await entity.length();
      }
    } on FileSystemException {
      return total;
    }
    return total;
  }

  bool _differs(MiniAppLibraryEntry a, MiniAppLibraryEntry b) =>
      a.name != b.name ||
      a.iconUrl != b.iconUrl ||
      a.category != b.category ||
      a.developerName != b.developerName ||
      a.minRuntimeVersion != b.minRuntimeVersion ||
      a.latestVersion != b.latestVersion;
}

String _errorCode(Object error) => switch (error) {
  MiniAppInstallFailure() => error.code,
  MiniAppPackageError() => error.code,
  StoreFailure() => error.code,
  _ => error.runtimeType.toString(),
};

/// `1.4 MB` style, binary units, no locale-dependent separators.
String formatMiniAppBytes(int bytes) {
  if (bytes <= 0) return '0 B';
  const units = <String>['B', 'KB', 'MB', 'GB'];
  var value = bytes.toDouble();
  var unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  final digits = unit == 0 || value >= 10 ? 0 : 1;
  return '${value.toStringAsFixed(digits)} ${units[unit]}';
}
