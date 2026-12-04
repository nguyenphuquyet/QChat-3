import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:qchat/features/miniapps_host/miniapp_file_store.dart';
import 'package:qchat/features/miniapps_host/miniapp_service_host.dart';

void main() {
  late Directory directory;

  setUp(() async {
    directory = await Directory.systemTemp.createTemp('qchat-files-');
  });

  tearDown(() async {
    if (await directory.exists()) await directory.delete(recursive: true);
  });

  test('a missing store loads an empty tree', () async {
    final store = MiniAppFileStore(directory: directory.path);
    final loaded = await store.load();
    expect(loaded.entries, isEmpty);
    expect(loaded.recovered, isFalse);
  });

  test('applied mutations survive a fresh load', () async {
    final store = MiniAppFileStore(directory: directory.path);
    await store.load();
    await store.apply(<MiniAppFileOp>[
      MiniAppFileOp.set('/', <String, Object?>{
        'type': 'dir',
        'mtime': 1,
        'atime': 1,
      }),
      MiniAppFileOp.set('/notes', <String, Object?>{
        'type': 'dir',
        'mtime': 1,
        'atime': 1,
      }),
      MiniAppFileOp.set('/notes/a.txt', <String, Object?>{
        'type': 'file',
        'data': base64Encode(utf8.encode('hello')),
        'size': 5,
        'mtime': 2,
        'atime': 3,
      }),
    ]);

    final reopened = MiniAppFileStore(directory: directory.path);
    final loaded = await reopened.load();
    expect(
      loaded.entries.keys,
      containsAll(<String>['/', '/notes', '/notes/a.txt']),
    );
    final file = loaded.entries['/notes/a.txt']! as Map<String, Object?>;
    expect(file['type'], 'file');
    expect(file['size'], 5);
    expect(utf8.decode(base64Decode(file['data']! as String)), 'hello');
  });

  test('removing a directory removes its descendants', () async {
    final store = MiniAppFileStore(directory: directory.path);
    await store.load();
    await store.apply(<MiniAppFileOp>[
      MiniAppFileOp.set('/dir', <String, Object?>{'type': 'dir'}),
      MiniAppFileOp.set('/dir/a.txt', <String, Object?>{
        'type': 'file',
        'data': 'YQ==',
      }),
      MiniAppFileOp.set('/dir/sub/b.txt', <String, Object?>{
        'type': 'file',
        'data': 'Yg==',
      }),
      MiniAppFileOp.set('/kept.txt', <String, Object?>{
        'type': 'file',
        'data': 'aw==',
      }),
    ]);
    await store.apply(<MiniAppFileOp>[MiniAppFileOp.remove('/dir')]);

    final reopened = MiniAppFileStore(directory: directory.path);
    final loaded = await reopened.load();
    expect(loaded.entries.keys, contains('/kept.txt'));
    expect(loaded.entries.containsKey('/dir'), isFalse);
    expect(loaded.entries.containsKey('/dir/a.txt'), isFalse);
  });

  test('an invalid path or entry is ignored instead of stored', () async {
    final store = MiniAppFileStore(directory: directory.path);
    await store.load();
    await store.apply(<MiniAppFileOp>[
      MiniAppFileOp.set('relative.txt', <String, Object?>{
        'type': 'file',
        'data': 'YQ==',
      }),
      MiniAppFileOp.set('/../escape.txt', <String, Object?>{
        'type': 'file',
        'data': 'YQ==',
      }),
      MiniAppFileOp.set('/bad.txt', <String, Object?>{'type': 'file'}),
    ]);
    final logged = await File(p.join(directory.path, 'files.json')).exists();
    expect(
      logged,
      isFalse,
      reason: 'nothing valid was applied, so nothing is written',
    );
  });

  test('a corrupt store is quarantined and the app starts empty', () async {
    final path = p.join(directory.path, 'files.json');
    await File(path).writeAsString('{not json');

    final store = MiniAppFileStore(directory: directory.path);
    final loaded = await store.load();
    expect(loaded.recovered, isTrue);
    expect(loaded.entries, isEmpty);
    expect(File(path).existsSync(), isFalse);
    final quarantined = directory.listSync().whereType<File>().where(
      (file) => file.path.contains('files.json.corrupt-'),
    );
    expect(quarantined, hasLength(1));
  });

  test('the quota is enforced instead of truncating silently', () async {
    final store = MiniAppFileStore(directory: directory.path, quotaBytes: 64);
    await store.load();
    await expectLater(
      store.apply(<MiniAppFileOp>[
        MiniAppFileOp.set('/big.txt', <String, Object?>{
          'type': 'file',
          'data': base64Encode(List<int>.filled(256, 65)),
          'size': 256,
        }),
      ]),
      throwsA(
        isA<MiniAppFileStoreError>().having(
          (error) => error.code,
          'code',
          'FS_QUOTA_EXCEEDED',
        ),
      ),
    );
  });
}
