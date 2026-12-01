/// The last successful store listing, kept on the device (ADR 041 §9).
///
/// WeChat's panel is instant because it is local. The Mini App hub reads this
/// cache before it touches the network, so the panel paints on the first frame
/// after a successful visit and keeps its rows when the store is slow or
/// unreachable. A cache failure is never a store failure: a missing, corrupt or
/// unreadable file simply means "no cached listing".
library;

import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'store_api.dart';

class StoreCatalogCache {
  StoreCatalogCache({Future<Directory> Function()? root, DateTime Function()? clock})
    : _root = root ?? _appSupportRoot,
      _clock = clock ?? DateTime.now;

  /// The library's directory: `.../miniApps/store-cache.json`.
  static Future<Directory> _appSupportRoot() async {
    final support = await getApplicationSupportDirectory();
    return Directory(p.join(support.path, 'miniApps'));
  }

  static const String fileName = 'store-cache.json';

  final Future<Directory> Function() _root;
  final DateTime Function() _clock;

  /// Read once per process: the panel pays one disk read, not one per build.
  List<StoreApp>? _memory;

  /// The cached listing, or null when there is none this device can use.
  Future<List<StoreApp>?> read() async {
    final memory = _memory;
    if (memory != null) return memory;
    try {
      final file = File(p.join((await _root()).path, fileName));
      if (!await file.exists()) return null;
      final decoded = jsonDecode(await file.readAsString());
      if (decoded is! Map) return null;
      final items = decoded['items'];
      if (items is! List) return null;
      final apps = <StoreApp>[];
      for (final row in items) {
        if (row is! Map) return null;
        try {
          apps.add(StoreApp.fromJson(Map<String, dynamic>.from(row)));
        } on StoreFailure {
          // One bad row invalidates the cache: half a listing is worse than a
          // fresh request.
          return null;
        }
      }
      return _memory = List<StoreApp>.unmodifiable(apps);
    } on Object {
      return null;
    }
  }

  /// Replaces the cache with a successful listing. Failures are swallowed: the
  /// hub already has the rows on screen.
  Future<void> write(List<StoreApp> apps) async {
    _memory = List<StoreApp>.unmodifiable(apps);
    try {
      final directory = await _root();
      await directory.create(recursive: true);
      final file = File(p.join(directory.path, fileName));
      final temporary = File('${file.path}.tmp');
      await temporary.writeAsString(
        jsonEncode(<String, Object?>{
          'version': 1,
          'savedAt': _clock().toUtc().toIso8601String(),
          'items': [for (final app in apps) app.toJson()],
        }),
        flush: true,
      );
      await temporary.rename(file.path);
    } on Object {
      // A cache is an optimisation; the next open simply asks the store again.
    }
  }

  /// Drops the cache (used by the library's "clear cache" action).
  Future<void> clear() async {
    _memory = null;
    try {
      final file = File(p.join((await _root()).path, fileName));
      if (await file.exists()) await file.delete();
    } on Object {
      // Same rule as [write].
    }
  }
}
