import 'dart:convert';
import 'dart:io';

import 'package:archive/archive.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/features/miniapps_host/miniapp_file_system.dart';

String _b64(List<int> bytes) => base64Encode(bytes);

List<int> _bytes(String text) => utf8.encode(text);

void main() {
  late Directory root;
  late MiniAppFileSystem files;

  setUp(() async {
    root = await Directory.systemTemp.createTemp('qchat-fs-unit');
    files = MiniAppFileSystem(root: root.path);
  });

  tearDown(() async {
    await files.close();
    if (await root.exists()) await root.delete(recursive: true);
  });

  test('paths map into the sandbox and reject an escape', () async {
    await files.handle(<String, Object?>{
      'op': 'mkdir',
      'dirPath': 'wxfile://usr/docs',
      'recursive': true,
    });
    expect(Directory('${root.path}/usr/docs').existsSync(), isTrue);

    await files.handle(<String, Object?>{
      'op': 'writeFile',
      'filePath': 'wxfile://usr/docs/a.txt',
      'dataBase64': _b64(_bytes('hello')),
    });
    expect(File('${root.path}/usr/docs/a.txt').readAsStringSync(), 'hello');

    // A temporary file name maps directly under the app root.
    await files.handle(<String, Object?>{
      'op': 'writeFile',
      'filePath': 'wxfile://tmp_1.bin',
      'dataBase64': _b64(<int>[1, 2, 3]),
    });
    expect(File('${root.path}/tmp_1.bin').readAsBytesSync(), <int>[1, 2, 3]);

    for (final path in <String>[
      '../outside.txt',
      'wxfile://../outside.txt',
      '/../outside.txt',
      'https://example.com/a.txt',
      '',
    ]) {
      await expectLater(
        files.handle(<String, Object?>{'op': 'readFile', 'filePath': path}),
        throwsA(
          isA<MiniAppFileSystemFailure>().having(
            (error) => error.code,
            'code',
            'API_INVALID_ARGUMENT',
          ),
        ),
      );
    }
  });

  test('write, read slices, stat and directory listing', () async {
    await files.handle(<String, Object?>{
      'op': 'mkdir',
      'dirPath': 'usr',
      'recursive': true,
    });
    await files.handle(<String, Object?>{
      'op': 'writeFile',
      'filePath': 'usr/a.txt',
      'dataBase64': _b64(_bytes('abcdef')),
    });
    expect(File('${root.path}/usr/a.txt').readAsStringSync(), 'abcdef');

    final read = await files.handle(<String, Object?>{
      'op': 'readFile',
      'filePath': 'usr/a.txt',
      'position': 1,
      'length': 3,
    });
    expect(base64Decode(read['dataBase64']! as String), _bytes('bcd'));

    final stat = await files.handle(<String, Object?>{
      'op': 'stat',
      'path': 'usr/a.txt',
      'recursive': false,
    });
    final value = stat['stat']! as Map<String, Object?>;
    expect(value['size'], 6);
    // The file bit is what Stats.isFile() reads in the engine.
    expect((value['mode']! as int) & 0xF000, 0x8000);

    final listed = await files.handle(<String, Object?>{
      'op': 'readdir',
      'dirPath': 'usr',
    });
    expect(listed['files'], <String>['a.txt']);

    await files.handle(<String, Object?>{
      'op': 'appendFile',
      'filePath': 'usr/a.txt',
      'dataBase64': _b64(_bytes('gh')),
    });
    expect(File('${root.path}/usr/a.txt').readAsStringSync(), 'abcdefgh');

    final copied = await files.handle(<String, Object?>{
      'op': 'copyFile',
      'srcPath': 'usr/a.txt',
      'destPath': 'usr/b.txt',
    });
    expect(copied, isEmpty);
    expect(File('${root.path}/usr/b.txt').readAsStringSync(), 'abcdefgh');

    await files.handle(<String, Object?>{
      'op': 'rename',
      'oldPath': 'usr/b.txt',
      'newPath': 'usr/c.txt',
    });
    expect(File('${root.path}/usr/c.txt').existsSync(), isTrue);
    expect(File('${root.path}/usr/b.txt').existsSync(), isFalse);

    await files.handle(<String, Object?>{'op': 'unlink', 'filePath': 'usr/c.txt'});
    expect(File('${root.path}/usr/c.txt').existsSync(), isFalse);
  });

  test('descriptors read and write at a position', () async {
    await files.handle(<String, Object?>{
      'op': 'mkdir',
      'dirPath': 'usr',
      'recursive': true,
    });
    final opened = await files.handle(<String, Object?>{
      'op': 'open',
      'filePath': 'usr/a.bin',
      'flag': 'w+',
    });
    final fd = opened['fd']! as int;

    final written = await files.handle(<String, Object?>{
      'op': 'write',
      'fd': fd,
      'dataBase64': _b64(<int>[9, 8, 7, 6]),
      'offset': 1,
      'length': 2,
      'position': 0,
    });
    expect(written['bytesWritten'], 2);

    final read = await files.handle(<String, Object?>{
      'op': 'read',
      'fd': fd,
      'offset': 0,
      'length': 2,
      'position': 0,
    });
    expect(read['bytesRead'], 2);
    expect(base64Decode(read['dataBase64']! as String), <int>[8, 7]);

    final stat = await files.handle(<String, Object?>{'op': 'fstat', 'fd': fd});
    expect((stat['stat']! as Map<String, Object?>)['size'], 2);

    await files.handle(<String, Object?>{'op': 'close', 'fd': fd});
    await expectLater(
      files.handle(<String, Object?>{'op': 'read', 'fd': fd, 'offset': 0, 'length': 1}),
      throwsA(
        isA<MiniAppFileSystemFailure>().having(
          (error) => error.code,
          'code',
          'API_INVALID_ARGUMENT',
        ),
      ),
    );
  });

  test('a file digest matches the bytes on disk', () async {
    await files.handle(<String, Object?>{
      'op': 'mkdir',
      'dirPath': 'usr',
      'recursive': true,
    });
    await files.handle(<String, Object?>{
      'op': 'writeFile',
      'filePath': 'usr/a.txt',
      'dataBase64': _b64(_bytes('hello')),
    });
    final info = await files.handle(<String, Object?>{
      'op': 'getFileInfo',
      'filePath': 'usr/a.txt',
      'digestAlgorithm': 'sha256',
    });
    expect(info['size'], 5);
    expect(
      info['digest'],
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    );

    await expectLater(
      files.handle(<String, Object?>{
        'op': 'getFileInfo',
        'filePath': 'usr/a.txt',
        'digestAlgorithm': 'crc32',
      }),
      throwsA(
        isA<MiniAppFileSystemFailure>().having(
          (error) => error.code,
          'code',
          'API_INVALID_ARGUMENT',
        ),
      ),
    );
  });

  test('saved files are listed, inspected and removed', () async {
    await files.handle(<String, Object?>{
      'op': 'mkdir',
      'dirPath': 'usr',
      'recursive': true,
    });
    await files.handle(<String, Object?>{
      'op': 'writeFile',
      'filePath': 'wxfile://tmp_a.txt',
      'dataBase64': _b64(_bytes('saved')),
    });

    final saved = await files.handle(<String, Object?>{
      'op': 'saveFile',
      'tempFilePath': 'wxfile://tmp_a.txt',
    });
    final savedPath = saved['savedFilePath']! as String;
    expect(savedPath.startsWith('wxfile://usr/store_'), isTrue);
    expect(
      File('${root.path}/usr/${savedPath.substring('wxfile://usr/'.length)}')
          .readAsStringSync(),
      'saved',
    );

    final list = await files.handle(<String, Object?>{'op': 'getSavedFileList'});
    final fileList = list['fileList']! as List<Object?>;
    expect(fileList, hasLength(1));
    expect(
      (fileList.single! as Map<String, Object?>)['filePath'],
      savedPath,
    );

    final info = await files.handle(<String, Object?>{
      'op': 'getSavedFileInfo',
      'filePath': savedPath,
    });
    expect(info['size'], 5);
    expect(info['createTime'], isA<int>());

    await files.handle(<String, Object?>{
      'op': 'removeSavedFile',
      'filePath': savedPath,
    });
    expect((await files.handle(<String, Object?>{'op': 'getSavedFileList'}))['fileList'], isEmpty);
  });

  test('a zip is read entry by entry and unzipped inside the sandbox', () async {
    final archive = Archive()
      ..addFile(ArchiveFile('a.txt', 5, _bytes('alpha')))
      ..addFile(ArchiveFile('nested/b.txt', 4, _bytes('beta')));
    final zipBytes = ZipEncoder().encode(archive);

    await files.handle(<String, Object?>{
      'op': 'mkdir',
      'dirPath': 'usr',
      'recursive': true,
    });
    await files.handle(<String, Object?>{
      'op': 'writeFile',
      'filePath': 'usr/a.zip',
      'dataBase64': _b64(zipBytes),
    });

    final all = await files.handle(<String, Object?>{
      'op': 'readZipEntry',
      'filePath': 'usr/a.zip',
      'entries': 'all',
      'encoding': 'utf8',
    });
    final table = all['entries']! as Map<String, Object?>;
    expect(
      base64Decode((table['a.txt']! as Map<String, Object?>)['dataBase64']! as String),
      _bytes('alpha'),
    );

    final one = await files.handle(<String, Object?>{
      'op': 'readZipEntry',
      'filePath': 'usr/a.zip',
      'entries': <Object?>[
        <String, Object?>{'path': 'nested/b.txt', 'position': 1, 'length': 2},
        <String, Object?>{'path': 'missing.txt'},
      ],
    });
    final oneTable = one['entries']! as Map<String, Object?>;
    expect(
      base64Decode((oneTable['nested/b.txt']! as Map<String, Object?>)['dataBase64']! as String),
      _bytes('et'),
    );
    expect(
      (oneTable['missing.txt']! as Map<String, Object?>)['errMsg'],
      'the entry does not exist.',
    );

    await files.handle(<String, Object?>{
      'op': 'unzip',
      'zipFilePath': 'usr/a.zip',
      'targetPath': 'usr/out',
    });
    expect(File('${root.path}/usr/out/a.txt').readAsStringSync(), 'alpha');
    expect(
      File('${root.path}/usr/out/nested/b.txt').readAsStringSync(),
      'beta',
    );
  });

  test('compressed files use gzip and zlib; brotli is honestly unsupported',
      () async {
    await files.handle(<String, Object?>{
      'op': 'mkdir',
      'dirPath': 'usr',
      'recursive': true,
    });
    final gz = gzip.encode(_bytes('compressed'));
    await files.handle(<String, Object?>{
      'op': 'writeFile',
      'filePath': 'usr/a.gz',
      'dataBase64': _b64(gz),
    });
    final gzipRead = await files.handle(<String, Object?>{
      'op': 'readCompressedFile',
      'filePath': 'usr/a.gz',
      'compressionAlgorithm': 'gzip',
    });
    expect(
      base64Decode(gzipRead['dataBase64']! as String),
      _bytes('compressed'),
    );

    final zlibBytes = ZLibCodec().encode(_bytes('zlib'));
    await files.handle(<String, Object?>{
      'op': 'writeFile',
      'filePath': 'usr/a.z',
      'dataBase64': _b64(zlibBytes),
    });
    final zlibRead = await files.handle(<String, Object?>{
      'op': 'readCompressedFile',
      'filePath': 'usr/a.z',
      'compressionAlgorithm': 'zlib',
    });
    expect(base64Decode(zlibRead['dataBase64']! as String), _bytes('zlib'));

    await expectLater(
      files.handle(<String, Object?>{
        'op': 'readCompressedFile',
        'filePath': 'usr/a.z',
        'compressionAlgorithm': 'br',
      }),
      throwsA(
        isA<MiniAppFileSystemFailure>().having(
          (error) => error.code,
          'code',
          'API_UNSUPPORTED',
        ),
      ),
    );
  });

  test('openDocument and saveFileToDisk need a host callback', () async {
    await files.handle(<String, Object?>{
      'op': 'mkdir',
      'dirPath': 'usr',
      'recursive': true,
    });
    await files.handle(<String, Object?>{
      'op': 'writeFile',
      'filePath': 'usr/a.pdf',
      'dataBase64': '',
    });

    await expectLater(
      files.handle(<String, Object?>{
        'op': 'openDocument',
        'filePath': 'usr/a.pdf',
      }),
      throwsA(
        isA<MiniAppFileSystemFailure>().having(
          (error) => error.code,
          'code',
          'API_UNSUPPORTED',
        ),
      ),
    );
    await expectLater(
      files.handle(<String, Object?>{
        'op': 'saveFileToDisk',
        'filePath': 'usr/a.pdf',
      }),
      throwsA(
        isA<MiniAppFileSystemFailure>().having(
          (error) => error.code,
          'code',
          'API_UNSUPPORTED',
        ),
      ),
    );

    final requested = <String>[];
    final withViewer = MiniAppFileSystem(
      root: root.path,
      openDocument: (path, type, showMenu) async {
        requested.add('$path|$type|$showMenu');
      },
      saveFileToDisk: (path) async {
        requested.add('save|$path');
      },
    );
    addTearDown(withViewer.close);
    await withViewer.handle(<String, Object?>{
      'op': 'openDocument',
      'filePath': 'usr/a.pdf',
      'fileType': 'pdf',
      'showMenu': true,
    });
    await withViewer.handle(<String, Object?>{
      'op': 'saveFileToDisk',
      'filePath': 'usr/a.pdf',
    });
    expect(requested, <String>[
      '${root.path}${Platform.pathSeparator}usr${Platform.pathSeparator}a.pdf|pdf|true',
      'save|${root.path}${Platform.pathSeparator}usr${Platform.pathSeparator}a.pdf',
    ]);
  });

  test('close releases every open descriptor', () async {
    await files.handle(<String, Object?>{
      'op': 'mkdir',
      'dirPath': 'usr',
      'recursive': true,
    });
    await files.handle(<String, Object?>{
      'op': 'writeFile',
      'filePath': 'usr/a.txt',
      'dataBase64': _b64(_bytes('x')),
    });
    final opened = await files.handle(<String, Object?>{
      'op': 'open',
      'filePath': 'usr/a.txt',
      'flag': 'r',
    });
    await files.close();
    await expectLater(
      files.handle(<String, Object?>{
        'op': 'read',
        'fd': opened['fd'],
        'offset': 0,
        'length': 1,
      }),
      throwsA(isA<MiniAppFileSystemFailure>()),
    );
  });
}
