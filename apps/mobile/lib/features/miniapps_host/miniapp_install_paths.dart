/// Installed Mini App paths shared by the Dart installer and launcher.
///
/// The native WeChat host is given the version directory from Dart, so the two
/// cannot disagree about where an app lives. The root is Application Support,
/// which is `filesDir` on Android and Application Support on iOS — the same
/// directory the old installer channel returned.
library;

import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

class MiniAppInstallPaths {
  MiniAppInstallPaths._();

  /// `<Application Support>/miniapps`.
  static Future<String> root() async {
    final support = await getApplicationSupportDirectory();
    return p.join(support.path, 'miniapps');
  }

  /// `<root>/apps/<appId>`.
  static Future<String> appDir(String appId) async =>
      p.join(await root(), 'apps', appId);

  /// `<root>/apps/<appId>/versions/<version>`, the directory the host boots.
  static Future<String> versionDir({
    required String appId,
    required String version,
  }) async => p.join(await appDir(appId), 'versions', version);

  /// True when a directory or file name is a safe, relative archive path.
  static bool isSafeRelative(String name) {
    if (name.isEmpty || name.startsWith('/') || name.contains('\\')) {
      return false;
    }
    if (name.contains('\u0000')) return false;
    for (final part in name.split('/')) {
      if (part.isEmpty || part == '.' || part == '..') return false;
    }
    return true;
  }

  /// Delete [directory] without following links; a failure is ignored.
  static Future<void> deleteQuietly(Directory directory) async {
    try {
      if (await directory.exists()) await directory.delete(recursive: true);
    } on Object {
      // A stale staging directory is removed by the next install anyway.
    }
  }
}
