import 'dart:convert';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:crypto/crypto.dart';

/// The app id every mobile bundle fixture installs under.
const String fixtureAppId = 'qchat.fixture';

/// A bundle ZIP the same shape `packageBundle()` writes.
///
/// Kept in one place so the installer and the download-service tests verify the
/// same contract the native host boots.
Uint8List bundleFixture({
  String appId = fixtureAppId,
  String version = '1.0.0',
  String entry = 'pages/index/index',
  List<String> pages = const <String>['pages/index/index'],
  String appService = 'App({})',
  String baseLibrary = '2.25.3',
}) {
  final files = <String, List<int>>{
    'app-config.json': utf8.encode('{"pages":["pages/index/index"]}'),
    'app-service.js': utf8.encode(appService),
    'app.wxml.js': utf8.encode('{}'),
    'pages/index/index.wxml.js': utf8.encode('{}'),
  };
  final artifacts = <String, Object?>{};
  for (final item in files.entries) {
    artifacts[item.key] = <String, Object?>{
      'bytes': item.value.length,
      'sha256': sha256.convert(item.value).toString(),
    };
  }
  final manifest = <String, Object?>{
    'format': 'qchat-miniapp-bundle',
    'formatVersion': 1,
    'appId': appId,
    'version': version,
    'name': 'Fixture',
    'entryPage': entry,
    'pages': pages,
    'baseLibrary': <String, Object?>{'version': baseLibrary},
    'permissions': <String>[],
    'artifacts': artifacts,
  };
  final manifestBytes = utf8.encode(jsonEncode(manifest));

  final archive = Archive();
  for (final item in files.entries) {
    archive.addFile(ArchiveFile(item.key, item.value.length, item.value));
  }
  archive.addFile(
    ArchiveFile('manifest.json', manifestBytes.length, manifestBytes),
  );
  return Uint8List.fromList(ZipEncoder().encode(archive));
}
