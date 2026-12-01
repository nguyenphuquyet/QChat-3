import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:qchat/features/miniapps_store/store_api.dart';
import 'package:qchat/features/miniapps_store/store_cache.dart';

StoreApp _app(String appId, String name) => StoreApp(
  appId: appId,
  name: name,
  description: '$name description',
  iconUrl: '',
  category: 'tools',
  developerName: 'QChat',
  version: '1.2.0',
  minRuntimeVersion: '1.0.0',
  permissions: const [],
  updatedAt: '2026-11-30T00:00:00.000Z',
);

void main() {
  late Directory root;

  setUp(() async {
    root = await Directory.systemTemp.createTemp('qchat-store-cache-');
  });

  tearDown(() async {
    if (await root.exists()) await root.delete(recursive: true);
  });

  StoreCatalogCache cache({DateTime? now}) => StoreCatalogCache(
    root: () async => root,
    clock: () => now ?? DateTime.utc(2026, 12, 1, 9, 30),
  );

  File cacheFile() => File(p.join(root.path, StoreCatalogCache.fileName));

  test('a written listing round-trips through the file', () async {
    final first = cache();
    await first.write([_app('qchat.hello', 'Hello'), _app('qchat.notes', 'Notes')]);

    expect(await cacheFile().exists(), isTrue);

    // A new instance reads the file, not the memory of the first one.
    final stored = await cache().read();

    expect(stored?.map((app) => app.appId), ['qchat.hello', 'qchat.notes']);
    expect(stored?.first.description, 'Hello description');
    expect(stored?.first.minRuntimeVersion, '1.0.0');

    final saved = jsonDecode(await cacheFile().readAsString()) as Map;
    expect(saved['version'], 1);
    expect(saved['savedAt'], '2026-12-01T09:30:00.000Z');
  });

  test('no file means no cached listing, never an error', () async {
    expect(await cache().read(), isNull);
  });

  test('a corrupt file is treated as no cache', () async {
    await cacheFile().writeAsString('{not json');
    expect(await cache().read(), isNull);
  });

  test('one malformed row invalidates the whole cache', () async {
    await cacheFile().writeAsString(
      jsonEncode({
        'version': 1,
        'items': [
          {
            'appId': 'qchat.hello',
            'name': 'Hello',
            'description': '',
            'iconUrl': '',
            'category': 'tools',
            'developerName': 'QChat',
            'version': '1.2.0',
            'minRuntimeVersion': '1.0.0',
            'permissions': <String>[],
            'updatedAt': '2026-11-30T00:00:00.000Z',
          },
          {'appId': 'broken'},
        ],
      }),
    );

    expect(await cache().read(), isNull);
  });

  test('clear drops the file and the memory', () async {
    final store = cache();
    await store.write([_app('qchat.hello', 'Hello')]);
    expect(await store.read(), isNotNull);

    await store.clear();

    expect(await cacheFile().exists(), isFalse);
    expect(await store.read(), isNull);
  });

  test('a write that cannot touch the disk is swallowed', () async {
    // A file where the cache wants a directory: create() fails, and the hub
    // must not see that as a store failure.
    final blocker = File(p.join(root.path, 'blocker'));
    await blocker.writeAsString('x');
    Future<Directory> blockedRoot() async =>
        Directory(p.join(blocker.path, 'miniApps'));

    await expectLater(
      StoreCatalogCache(root: blockedRoot).write([
        _app('qchat.hello', 'Hello'),
      ]),
      completes,
    );

    // Nothing reached the disk, so the next launch starts from a request.
    expect(await StoreCatalogCache(root: blockedRoot).read(), isNull);
  });
}
