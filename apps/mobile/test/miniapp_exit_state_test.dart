import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:qchat/features/miniapps_host/miniapp_exit_state.dart';

void main() {
  late Directory directory;

  setUp(() async {
    directory = await Directory.systemTemp.createTemp('qchat-exit-state-');
  });

  tearDown(() async {
    try {
      await directory.delete(recursive: true);
    } on Object {
      // The platform may have already removed it.
    }
  });

  String filePath() => p.join(directory.path, 'exit-state.json');

  test('saves, loads and clears one state', () async {
    final store = MiniAppExitStateStore(directory: directory.path);
    expect(await store.load(), isNull);

    await store.save(
      const MiniAppExitState(
        route: 'pages/index/index',
        data: <String, Object?>{'draft': 'hello'},
        expireTimeStamp: 4102444800000,
      ),
    );
    final loaded = await store.load();
    expect(loaded, isNotNull);
    expect(loaded!.route, 'pages/index/index');
    expect(loaded.data, <String, Object?>{'draft': 'hello'});
    expect(loaded.expireTimeStamp, 4102444800000);

    await store.clear();
    expect(await store.load(), isNull);
  });

  test('the latest save wins', () async {
    final store = MiniAppExitStateStore(directory: directory.path);
    await store.save(
      const MiniAppExitState(
        route: 'pages/index/index',
        data: 'first',
        expireTimeStamp: 4102444800000,
      ),
    );
    await store.save(
      const MiniAppExitState(
        route: 'pages/index/index',
        data: 'second',
        expireTimeStamp: 4102444800000,
      ),
    );

    expect((await store.load())!.data, 'second');
  });

  test('an expired state is discarded, not restored', () async {
    final store = MiniAppExitStateStore(
      directory: directory.path,
      clock: () => DateTime.fromMillisecondsSinceEpoch(2000),
    );
    await store.save(
      const MiniAppExitState(
        route: 'pages/index/index',
        data: 'old',
        expireTimeStamp: 1000,
      ),
    );

    expect(await store.load(), isNull);
    expect(File(filePath()).existsSync(), isFalse);
  });

  test('a corrupt file is quarantined instead of deleted', () async {
    final file = File(filePath());
    await file.writeAsString('{not json');

    final store = MiniAppExitStateStore(
      directory: directory.path,
      clock: () => DateTime.fromMillisecondsSinceEpoch(1234),
    );
    expect(await store.load(), isNull);

    final quarantined = File('${filePath()}.corrupt-1234');
    expect(quarantined.existsSync(), isTrue);
    expect(await quarantined.readAsString(), '{not json');
    expect(file.existsSync(), isFalse);
  });

  test('a foreign JSON file is not read as state', () async {
    final file = File(filePath());
    await file.writeAsString('{"format":"something-else","route":"pages/index/index"}');

    final store = MiniAppExitStateStore(directory: directory.path);
    expect(await store.load(), isNull);
    expect(file.existsSync(), isFalse);
  });
}
