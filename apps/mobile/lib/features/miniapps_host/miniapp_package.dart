/// The installed bundle's manifest types (Slice 6).
///
/// The IDE now uploads a compiled `qchat-miniapp-bundle`, and the mobile
/// installer verifies it in `miniapp_installer.dart`. What is left here are the
/// value types the store screens and the library read: an app id, a version, the
/// declared pages and the error code the installer throws.
library;

import 'dart:convert';

/// A package error, carrying a code from
/// `packages/miniapp-contracts/src/errors.ts` so the screen can show the same
/// string on every platform.
class MiniAppPackageError implements Exception {
  const MiniAppPackageError(this.code, this.message);

  final String code;
  final String message;

  @override
  String toString() => '$code: $message';
}

class MiniAppManifestFile {
  const MiniAppManifestFile({
    required this.path,
    required this.sha256,
    required this.bytes,
  });

  final String path;
  final String sha256;
  final int bytes;
}

class MiniAppSubPackage {
  const MiniAppSubPackage({
    required this.root,
    required this.pages,
    this.name,
    this.independent = false,
  });

  /// Package-relative directory, without a leading or trailing slash.
  final String root;

  /// Routes relative to [root].
  final List<String> pages;
  final String? name;
  final bool independent;
}

class MiniAppManifest {
  const MiniAppManifest({
    required this.appId,
    required this.version,
    required this.name,
    required this.minRuntimeVersion,
    required this.entry,
    required this.pages,
    required this.permissions,
    required this.qxColorScheme,
    required this.files,
    this.subPackages = const [],
  });

  final String appId;
  final String version;
  final String name;
  final String minRuntimeVersion;
  final String entry;
  final List<String> pages;
  final List<String> permissions;
  final String qxColorScheme;
  final List<MiniAppManifestFile> files;

  /// Subpackage grouping; every subpackage route is also in [pages].
  final List<MiniAppSubPackage> subPackages;
}

/// Numeric semver comparison, as `satisfiesRuntime` in the contracts package.
bool satisfiesRuntimeVersion(String minimum, String current) {
  List<int> parse(String value) => value
      .split(RegExp(r'[.+-]'))
      .take(3)
      .map((part) => int.tryParse(part) ?? 0)
      .toList();
  final required = parse(minimum);
  final host = parse(current);
  for (var index = 0; index < 3; index += 1) {
    final left = index < required.length ? required[index] : 0;
    final right = index < host.length ? host[index] : 0;
    if (right > left) return true;
    if (right < left) return false;
  }
  return true;
}

/// Canonical JSON: object keys sorted, no insignificant whitespace. The
/// installer hashes it into the package fingerprint, so two runs over the same
/// value must produce the same bytes. `canonicalJson` in
/// `packages/miniapp-contracts/src/manifest.ts` is the other implementation.
String canonicalJson(Object? value) {
  if (value == null) return 'null';
  if (value is String || value is num || value is bool) return jsonEncode(value);
  if (value is List) {
    return '[${value.map(canonicalJson).join(',')}]';
  }
  if (value is Map) {
    final keys = value.keys.map((key) => key as String).toList()..sort();
    return '{${keys.map((key) => '${jsonEncode(key)}:${canonicalJson(value[key])}').join(',')}}';
  }
  throw ArgumentError.value(
    value,
    'value',
    'Canonical JSON cannot encode this value.',
  );
}
