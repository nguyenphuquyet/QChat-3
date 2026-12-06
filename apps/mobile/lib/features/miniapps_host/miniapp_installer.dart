/// Installs a verified `qchat-miniapp-bundle` into the layout the native
/// WeChat host reads (Slice 6).
///
/// The IDE compiles with the official `wcc`/`wcsc` toolchain and uploads the
/// bundle ZIP. Before a byte reaches the installed directory this verifier:
///
///   size -> ZIP structure and safe paths -> `manifest.json` contract ->
///   every artifact SHA-256 and size -> the three files the native hosts boot.
///
/// At most two verified versions are kept per app (ADR 008 §4), the write is an
/// atomic rename, and a downgrade is refused unless the caller asks for it.
library;

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:crypto/crypto.dart';
import 'package:path/path.dart' as p;

import 'miniapp_install_paths.dart';
import 'miniapp_package.dart';

/// Resolves the installed version directory for an app and version.
typedef MiniAppVersionDir =
    Future<String> Function(String appId, String version);

/// The Base Library version the shipped native hosts run.
///
/// This is the version the vendored `WAService.js` / `WAWebview.js` report; a
/// bundle compiled against another version is refused here instead of failing
/// inside the engine.
const String miniAppHostRuntimeVersion = '2.25.3';

const String miniAppBundleFormat = 'qchat-miniapp-bundle';
const int miniAppBundleFormatVersion = 1;

/// The files both native hosts boot before they run user code.
const List<String> miniAppBundleRequiredArtifacts = <String>[
  'app-config.json',
  'app-service.js',
  'app.wxml.js',
];

/// Extensions a bundle may contain, mirroring `bundle-format.ts`.
const Set<String> _allowedExtensions = <String>{
  'json', 'js', 'mjs', 'wxml', 'wxss', 'wxs',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg',
  'ttf', 'otf', 'woff', 'woff2',
  'mp3', 'wav', 'mp4', 'webm',
};

final RegExp _sha256Hex = RegExp(r'^[0-9a-f]{64}$');
final RegExp _semver = RegExp(
  r'^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$',
);

/// What the installer wrote, for the screen that opens the page.
class MiniAppInstallResult {
  const MiniAppInstallResult({
    required this.appId,
    required this.version,
    required this.versionDir,
    required this.manifest,
    required this.installed,
    this.packageSha256 = '',
  });

  final String appId;
  final String version;
  final String versionDir;
  final MiniAppManifest manifest;

  /// False when the same package was already installed and nothing was written.
  final bool installed;

  /// SHA-256 of the exact bundle bytes that were installed.
  final String packageSha256;
}

/// Verifies, stages and atomically installs one bundle.
class MiniAppInstaller {
  MiniAppInstaller({
    this.runtimeVersion = miniAppHostRuntimeVersion,
    MiniAppVersionDir? versionDir,
    this.keepVersions = 2,
    this.maxArchiveBytes = 48 * 1024 * 1024,
    this.maxEntryBytes = 32 * 1024 * 1024,
    this.maxTotalBytes = 64 * 1024 * 1024,
    this.maxEntries = 4096,
  }) : _versionDir =
           versionDir ??
           ((appId, version) => MiniAppInstallPaths.versionDir(
             appId: appId,
             version: version,
           ));

  /// The Base Library version used for the compatibility gate.
  final String runtimeVersion;

  /// Verified versions kept per app (ADR 008 §4).
  final int keepVersions;

  final int maxArchiveBytes;
  final int maxEntryBytes;
  final int maxTotalBytes;
  final int maxEntries;

  final MiniAppVersionDir _versionDir;

  /// Read [file] and install it.
  Future<MiniAppInstallResult> installFile(
    File file, {
    bool allowDowngrade = false,
  }) async {
    if (!await file.exists()) {
      throw MiniAppPackageError(
        'PACKAGE_INSTALL_FAILED',
        'The bundle file is missing: ${file.path}',
      );
    }
    return install(await file.readAsBytes(), allowDowngrade: allowDowngrade);
  }

  /// Verify [bytes] and install them.
  ///
  /// Throws [MiniAppPackageError] with a registry code; a failed install leaves
  /// the previously installed version untouched.
  Future<MiniAppInstallResult> install(
    Uint8List bytes, {
    bool allowDowngrade = false,
  }) async {
    final package = _verifyBundle(bytes);
    final manifest = package.manifest;
    final fingerprint = _packageFingerprint(package);
    final packageSha256 = sha256.convert(bytes).toString();

    final targetPath = await _versionDir(manifest.appId, manifest.version);
    final target = Directory(targetPath);
    final versionsDir = target.parent;
    await versionsDir.create(recursive: true);

    final existing = await _readMarker(target);
    if (existing != null) {
      if (existing['fingerprint'] == fingerprint) {
        return MiniAppInstallResult(
          appId: manifest.appId,
          version: manifest.version,
          versionDir: targetPath,
          manifest: manifest,
          installed: false,
          packageSha256: packageSha256,
        );
      }
      throw MiniAppPackageError(
        'PACKAGE_INSTALL_FAILED',
        'Another bundle is already installed as ${manifest.version}.',
      );
    }

    if (!allowDowngrade) {
      final newest = await _newestInstalled(versionsDir);
      if (newest != null &&
          compareMiniAppVersions(manifest.version, newest) < 0) {
        throw MiniAppPackageError(
          'PACKAGE_DOWNGRADE_BLOCKED',
          'Version ${manifest.version} is older than the installed $newest.',
        );
      }
    }

    final staging = Directory('$targetPath.staging');
    await MiniAppInstallPaths.deleteQuietly(staging);
    try {
      await staging.create(recursive: true);
      final stagingRoot = p.canonicalize(staging.path);
      for (final entry in package.files.entries) {
        final path = p.joinAll(<String>[stagingRoot, ...entry.key.split('/')]);
        if (!p.isWithin(stagingRoot, path)) {
          throw MiniAppPackageError(
            'PACKAGE_UNSAFE_PATH',
            'A bundle file escapes the install directory: ${entry.key}',
          );
        }
        final file = File(path);
        await file.parent.create(recursive: true);
        await file.writeAsBytes(entry.value, flush: true);
      }
      await File(p.join(stagingRoot, 'manifest.json')).writeAsBytes(
        package.manifestBytes,
        flush: true,
      );
      await File(p.join(stagingRoot, 'install.json')).writeAsString(
        jsonEncode(<String, Object?>{
          'format': 'qchat-miniapp-install',
          'formatVersion': 1,
          'manifestFormat': miniAppBundleFormat,
          'appId': manifest.appId,
          'version': manifest.version,
          'name': manifest.name,
          'entry': manifest.entry,
          'fingerprint': fingerprint,
          'packageSha256': packageSha256,
          'installedAt': DateTime.now().toUtc().toIso8601String(),
          'files': manifest.files.length,
        }),
        flush: true,
      );
      await staging.rename(targetPath);
    } catch (error) {
      await MiniAppInstallPaths.deleteQuietly(staging);
      if (error is MiniAppPackageError) rethrow;
      throw MiniAppPackageError(
        'PACKAGE_INSTALL_FAILED',
        'The bundle could not be written: $error',
      );
    }

    await _prune(versionsDir, keepVersion: manifest.version);
    return MiniAppInstallResult(
      appId: manifest.appId,
      version: manifest.version,
      versionDir: targetPath,
      manifest: manifest,
      installed: true,
      packageSha256: packageSha256,
    );
  }

  /// True when [version] of [appId] is installed and verified.
  Future<bool> isInstalled(String appId, String version) async {
    final path = await _versionDir(appId, version);
    return await _readMarker(Directory(path)) != null;
  }

  /// The installed versions of one app, newest first.
  Future<List<String>> installedVersions(String appId, String version) async {
    final versionsDir = Directory(await _versionDir(appId, version)).parent;
    if (!await versionsDir.exists()) return const <String>[];
    final versions = <String>[];
    await for (final entity in versionsDir.list()) {
      if (entity is! Directory) continue;
      final name = p.basename(entity.path);
      if (name.endsWith('.staging')) continue;
      if (await _readMarker(entity) == null) continue;
      versions.add(name);
    }
    versions.sort((left, right) => compareMiniAppVersions(right, left));
    return versions;
  }

  Future<Map<String, Object?>?> _readMarker(Directory dir) async {
    final marker = File(p.join(dir.path, 'install.json'));
    if (!await marker.exists()) return null;
    try {
      final value = jsonDecode(await marker.readAsString());
      if (value is! Map<String, Object?>) return null;
      if (value['format'] != 'qchat-miniapp-install') return null;
      return value;
    } on FormatException {
      return null;
    }
  }

  Future<String?> _newestInstalled(Directory versionsDir) async {
    if (!await versionsDir.exists()) return null;
    String? newest;
    await for (final entity in versionsDir.list()) {
      if (entity is! Directory) continue;
      final name = p.basename(entity.path);
      if (name.endsWith('.staging')) continue;
      if (await _readMarker(entity) == null) continue;
      if (newest == null || compareMiniAppVersions(name, newest) > 0) {
        newest = name;
      }
    }
    return newest;
  }

  /// Keep the just-installed version and the newest other one.
  Future<void> _prune(Directory versionsDir, {required String keepVersion}) async {
    final versions = <String>[];
    await for (final entity in versionsDir.list()) {
      if (entity is! Directory) continue;
      final name = p.basename(entity.path);
      if (name.endsWith('.staging')) {
        await MiniAppInstallPaths.deleteQuietly(entity);
        continue;
      }
      if (name != keepVersion && await _readMarker(entity) == null) continue;
      versions.add(name);
    }
    versions.sort((left, right) => compareMiniAppVersions(right, left));
    final keep = <String>{keepVersion};
    for (final version in versions) {
      if (keep.length >= keepVersions) break;
      keep.add(version);
    }
    for (final version in versions) {
      if (keep.contains(version)) continue;
      await MiniAppInstallPaths.deleteQuietly(
        Directory(p.join(versionsDir.path, version)),
      );
    }
  }

  /// Decode, validate and hash one bundle archive.
  _VerifiedBundle _verifyBundle(Uint8List bytes) {
    if (bytes.isEmpty) {
      throw const MiniAppPackageError(
        'PACKAGE_EMPTY',
        'The bundle is empty.',
      );
    }
    if (bytes.length > maxArchiveBytes) {
      throw const MiniAppPackageError(
        'PACKAGE_TOO_LARGE',
        'The bundle is larger than 48 MiB.',
      );
    }

    final Archive archive;
    try {
      archive = ZipDecoder().decodeBytes(bytes, verify: true);
    } on Object catch (error) {
      throw MiniAppPackageError('PACKAGE_INVALID', 'Not a valid ZIP: $error');
    }

    final entries = <String, Uint8List>{};
    var total = 0;
    for (final file in archive.files) {
      if (!file.isFile) continue;
      final name = file.name.replaceAll(r'\', '/');
      if (!MiniAppInstallPaths.isSafeRelative(name)) {
        throw MiniAppPackageError(
          'PACKAGE_UNSAFE_PATH',
          'The bundle contains an unsafe path: $name',
        );
      }
      if (entries.length >= maxEntries) {
        throw const MiniAppPackageError(
          'PACKAGE_TOO_MANY_FILES',
          'The bundle contains too many files.',
        );
      }
      final bytes = Uint8List.fromList(file.content as List<int>);
      if (bytes.length > maxEntryBytes) {
        throw MiniAppPackageError(
          'PACKAGE_ENTRY_TOO_LARGE',
          '$name is too large.',
        );
      }
      total += bytes.length;
      if (total > maxTotalBytes) {
        throw const MiniAppPackageError(
          'PACKAGE_TOO_LARGE',
          'The bundle expands past its size limit.',
        );
      }
      final extension = name.split('.').last.toLowerCase();
      if (!_allowedExtensions.contains(extension)) {
        throw MiniAppPackageError(
          'PACKAGE_FILE_TYPE',
          '$name is not a file a bundle may contain.',
        );
      }
      if (entries.containsKey(name.toLowerCase())) {
        throw MiniAppPackageError(
          'PACKAGE_DUPLICATE_FILE',
          '$name appears twice.',
        );
      }
      entries[name] = bytes;
    }

    final manifestBytes = entries['manifest.json'];
    if (manifestBytes == null) {
      throw const MiniAppPackageError(
        'MANIFEST_MISSING',
        'The bundle has no manifest.json.',
      );
    }
    final Object? decoded;
    try {
      decoded = jsonDecode(utf8.decode(manifestBytes));
    } on Object {
      throw const MiniAppPackageError(
        'MANIFEST_INVALID',
        'manifest.json is not valid JSON.',
      );
    }
    if (decoded is! Map<String, Object?>) {
      throw const MiniAppPackageError(
        'MANIFEST_INVALID',
        'manifest.json is not an object.',
      );
    }
    if (decoded['format'] != miniAppBundleFormat ||
        decoded['formatVersion'] != miniAppBundleFormatVersion) {
      throw const MiniAppPackageError(
        'MANIFEST_INVALID',
        'manifest.json is not a $miniAppBundleFormat v1 manifest.',
      );
    }

    final appId = decoded['appId'];
    final version = decoded['version'];
    if (appId is! String || !_appId.hasMatch(appId)) {
      throw const MiniAppPackageError(
        'MANIFEST_INVALID',
        'The bundle has no valid appId.',
      );
    }
    if (version is! String || !_semver.hasMatch(version)) {
      throw const MiniAppPackageError(
        'MANIFEST_INVALID',
        'The bundle has no valid version.',
      );
    }
    final entryPage = decoded['entryPage'];
    final pages = decoded['pages'];
    if (entryPage is! String || !_safeRoute(entryPage)) {
      throw const MiniAppPackageError(
        'MANIFEST_INVALID',
        'The bundle has no valid entry page.',
      );
    }
    if (pages is! List || pages.isEmpty) {
      throw const MiniAppPackageError(
        'MANIFEST_INVALID',
        'The bundle declares no pages.',
      );
    }
    final routes = <String>[];
    for (final page in pages) {
      if (page is! String || !_safeRoute(page)) {
        throw const MiniAppPackageError(
          'MANIFEST_INVALID',
          'The bundle declares an unsafe page.',
        );
      }
      routes.add(page);
    }
    if (!routes.contains(entryPage)) {
      throw const MiniAppPackageError(
        'MANIFEST_INVALID',
        'The entry page is not one of the declared pages.',
      );
    }

    final base = decoded['baseLibrary'];
    final baseVersion = base is Map<String, Object?> ? base['version'] : null;
    if (baseVersion is! String || !_semver.hasMatch(baseVersion)) {
      throw const MiniAppPackageError(
        'MANIFEST_INVALID',
        'The bundle does not name its Base Library version.',
      );
    }
    if (baseVersion != runtimeVersion) {
      throw MiniAppPackageError(
        'PACKAGE_RUNTIME_INCOMPATIBLE',
        'The bundle needs Base Library $baseVersion, this app runs '
            '$runtimeVersion.',
      );
    }

    final artifacts = decoded['artifacts'];
    if (artifacts is! Map<String, Object?> || artifacts.isEmpty) {
      throw const MiniAppPackageError(
        'MANIFEST_INVALID',
        'The bundle lists no artifacts.',
      );
    }
    final files = <MiniAppManifestFile>[];
    for (final entry in artifacts.entries) {
      final name = entry.key;
      if (!MiniAppInstallPaths.isSafeRelative(name)) {
        throw MiniAppPackageError(
          'MANIFEST_INVALID',
          'The manifest names an unsafe artifact: $name',
        );
      }
      final digest = entry.value;
      if (digest is! Map<String, Object?>) {
        throw const MiniAppPackageError(
          'MANIFEST_INVALID',
          'An artifact digest is not an object.',
        );
      }
      final expectedBytes = digest['bytes'];
      final expectedSha = digest['sha256'];
      if (expectedBytes is! int ||
          expectedBytes < 0 ||
          expectedSha is! String ||
          !_sha256Hex.hasMatch(expectedSha)) {
        throw MiniAppPackageError(
          'MANIFEST_INVALID',
          'The digest for $name is invalid.',
        );
      }
      final content = entries[name];
      if (content == null) {
        throw MiniAppPackageError(
          'PACKAGE_ARTIFACT_MISSING',
          'The bundle is missing $name.',
        );
      }
      if (content.length != expectedBytes) {
        throw MiniAppPackageError(
          'PACKAGE_HASH_MISMATCH',
          '$name is ${content.length} bytes, the manifest says '
              '$expectedBytes.',
        );
      }
      final actual = sha256.convert(content).toString();
      if (actual != expectedSha) {
        throw MiniAppPackageError(
          'PACKAGE_HASH_MISMATCH',
          '$name does not match its SHA-256.',
        );
      }
      files.add(
        MiniAppManifestFile(
          path: name,
          sha256: expectedSha,
          bytes: expectedBytes,
        ),
      );
    }
    for (final name in miniAppBundleRequiredArtifacts) {
      if (!entries.containsKey(name) || !artifacts.containsKey(name)) {
        throw MiniAppPackageError(
          'PACKAGE_ARTIFACT_MISSING',
          'The bundle does not include $name.',
        );
      }
    }

    final permissions = decoded['permissions'];
    final name = decoded['name'];
    final manifest = MiniAppManifest(
      appId: appId,
      version: version,
      name: name is String && name.trim().isNotEmpty ? name : appId,
      minRuntimeVersion: baseVersion,
      entry: entryPage,
      pages: List<String>.unmodifiable(routes),
      permissions: permissions is List
          ? List<String>.unmodifiable(
              permissions.whereType<String>(),
            )
          : const <String>[],
      qxColorScheme: 'auto',
      files: List<MiniAppManifestFile>.unmodifiable(files),
    );

    final content = <String, Uint8List>{};
    for (final entry in entries.entries) {
      if (entry.key == 'manifest.json') continue;
      content[entry.key] = entry.value;
    }
    return _VerifiedBundle(
      manifest: manifest,
      manifestBytes: manifestBytes,
      files: content,
    );
  }
}

class _VerifiedBundle {
  const _VerifiedBundle({
    required this.manifest,
    required this.manifestBytes,
    required this.files,
  });

  final MiniAppManifest manifest;
  final Uint8List manifestBytes;
  final Map<String, Uint8List> files;
}

final RegExp _appId = RegExp(r'^[a-z][a-z0-9]*(?:[.-][a-z0-9]+){1,7}$');

bool _safeRoute(String value) {
  if (value.isEmpty || value.length > 512) return false;
  if (value.startsWith('/') || value.contains('?') || value.contains('#')) {
    return false;
  }
  if (value.endsWith('.json')) return false;
  for (final part in value.split('/')) {
    if (part.isEmpty || part == '.' || part == '..') return false;
  }
  return true;
}

/// A stable hash of what was installed: the manifest's identity and file list.
String _packageFingerprint(_VerifiedBundle package) {
  final manifest = package.manifest;
  return sha256
      .convert(
        utf8.encode(
          canonicalJson(<String, Object?>{
            'appId': manifest.appId,
            'version': manifest.version,
            'files': manifest.files
                .map((file) => <String, Object?>{
                  'path': file.path,
                  'sha256': file.sha256,
                })
                .toList(),
          }),
        ),
      )
      .toString();
}

/// Numeric semver comparison, as `compareVersions` in the compiler package.
int compareMiniAppVersions(String left, String right) {
  List<int> parse(String value) => value
      .split(RegExp(r'[.+-]'))
      .take(3)
      .map((part) => int.tryParse(part) ?? 0)
      .toList();
  final a = parse(left);
  final b = parse(right);
  for (var index = 0; index < 3; index += 1) {
    final leftPart = index < a.length ? a[index] : 0;
    final rightPart = index < b.length ? b[index] : 0;
    if (leftPart != rightPart) return leftPart.compareTo(rightPart);
  }
  return 0;
}
