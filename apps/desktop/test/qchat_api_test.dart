import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:qchat_desktop/data/qchat_api.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _me = '11111111-1111-4111-8111-111111111111';
const _friend = '22222222-2222-4222-8222-222222222222';
const _conversation = '33333333-3333-4333-8333-333333333333';

void main() {
  // The test binding blocks real HTTP for image loading; the API tests need a
  // real loopback socket.
  setUpAll(() => HttpOverrides.global = null);

  late HttpServer server;
  late List<String> seen;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    seen = [];
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      final body = await utf8.decoder.bind(request).join();
      final path = request.uri.path;
      final authorization = request.headers.value('authorization') ?? '';
      seen.add('${request.method} $path $authorization $body');
      final response = request.response..headers.contentType = ContentType.json;
      Map<String, dynamic>? payload() {
        if (body.isEmpty) return null;
        final decoded = jsonDecode(body);
        return decoded is Map ? Map<String, dynamic>.from(decoded) : null;
      }

      if (path == '/api/auth/login') {
        final login = payload();
        if (login?['password'] != 'secret') {
          response.statusCode = 401;
          response.write(jsonEncode({'error': 'INVALID_CREDENTIALS'}));
        } else {
          response.write(
            jsonEncode({
              'accessToken': 'a' * 40,
              'refreshToken': 'r' * 40,
              'userId': _me,
            }),
          );
        }
      } else if (path == '/api/auth/refresh') {
        response.write(
          jsonEncode({
            'accessToken': 'b' * 40,
            'refreshToken': 'r' * 40,
            'userId': _me,
          }),
        );
      } else if (authorization == 'Bearer ${'a' * 40}') {
        // The first access token is treated as expired, which exercises the
        // refresh-then-retry path for one test.
        response.statusCode = 401;
        response.write(jsonEncode({'error': 'SESSION_EXPIRED'}));
      } else if (path == '/api/users/me') {
        response.write(
          jsonEncode({
            'id': _me,
            'qchatId': 'quyet',
            'nickname': 'Quyet',
            'avatarId': null,
            'bio': 'desktop',
            'gender': '',
            'region': 'VN',
          }),
        );
      } else if (path == '/api/friends') {
        response.write(
          jsonEncode([
            {
              'id': 'friend-row',
              'ownerId': _me,
              'friendId': _friend,
              'friend': {
                'id': _friend,
                'qchatId': 'lan',
                'nickname': 'Lan',
                'avatarId': null,
                'bio': '',
                'gender': '',
                'region': '',
              },
            },
          ]),
        );
      } else if (path == '/api/conversations' && request.method == 'GET') {
        response.write(
          jsonEncode([
            {
              'id': _conversation,
              'kind': 'DIRECT',
              'title': '',
              'members': [
                {
                  'userId': _me,
                  'readSequence': 0,
                  'muted': false,
                  'user': {'id': _me, 'nickname': 'Quyet'},
                },
                {
                  'userId': _friend,
                  'readSequence': 0,
                  'muted': false,
                  'user': {'id': _friend, 'nickname': 'Lan'},
                },
              ],
              'messages': [
                {
                  'id': 'm1',
                  'sequence': 1,
                  'kind': 'TEXT',
                  'text': 'hello',
                  'senderId': _friend,
                  'createdAt': '2026-01-02T03:04:05.000Z',
                },
              ],
            },
          ]),
        );
      } else if (path == '/api/conversations') {
        response.write(jsonEncode({'id': _conversation}));
      } else if (path == '/api/conversations/$_conversation/messages' &&
          request.method == 'GET') {
        response.write(
          jsonEncode([
            {
              'id': 'm1',
              'sequence': 1,
              'kind': 'TEXT',
              'text': 'hello',
              'senderId': _friend,
              'sender': {'id': _friend, 'nickname': 'Lan'},
              'createdAt': '2026-01-02T03:04:05.000Z',
            },
          ]),
        );
      } else if (path == '/api/conversations/$_conversation/messages') {
        final sent = payload()!;
        response.write(
          jsonEncode({
            'id': 'm2',
            'clientId': sent['clientId'],
            'sequence': 2,
            'kind': sent['kind'],
            'text': sent['text'],
            'senderId': _me,
            'createdAt': '2026-01-02T03:05:00.000Z',
          }),
        );
      } else if (path == '/api/conversations/$_conversation/wallpaper') {
        response.write(jsonEncode({'ok': true}));
      } else if (path == '/api/auth/logout') {
        response.write(jsonEncode({'ok': true}));
      } else {
        response.statusCode = 404;
        response.write(jsonEncode({'error': 'NOT_FOUND'}));
      }
      await response.close();
    });
  });

  tearDown(() => server.close(force: true));

  test('login, profile, friends and messages use bearer tokens', () async {
    final preferences = await SharedPreferences.getInstance();
    final client = QChatApi(
      preferences: preferences,
      baseUrl: 'http://127.0.0.1:${server.port}/api',
    );

    await client.signIn(identifier: 'quyet', password: 'secret');
    expect(client.signedIn, isTrue);
    expect(client.userId, _me);
    expect(preferences.getString('qchat.desktop.refreshToken'), 'r' * 40);

    final me = await client.me();
    expect(me?['nickname'], 'Quyet');
    final friends = await client.friends();
    expect(friends.single['friend']['nickname'], 'Lan');
    final conversations = await client.conversations();
    expect(conversations.single['id'], _conversation);

    final messages = await client.messages(_conversation, before: 2147483647);
    expect(messages.single['text'], 'hello');

    final sent = await client.sendMessage(
      conversationId: _conversation,
      clientId: QChatApi.newClientId(),
      text: 'hi back',
    );
    expect(sent['sequence'], 2);

    // Every retried request carried the refreshed bearer token.
    expect(
      seen.where((line) => line.contains('/api/users/me')).last,
      contains('Bearer ${'b' * 40}'),
    );
    expect(
      seen.where((line) => line.contains('/api/conversations/$_conversation')),
      everyElement(contains('Bearer ${'b' * 40}')),
    );
  });

  test('wallpaper updates send the colour and the media id together', () async {
    final preferences = await SharedPreferences.getInstance();
    final client = QChatApi(
      preferences: preferences,
      baseUrl: 'http://127.0.0.1:${server.port}/api',
    );
    await client.signIn(identifier: 'quyet', password: 'secret');

    await client.setWallpaper(_conversation, color: '#eef5ff');
    expect(
      seen.last,
      contains('{"wallpaperColor":"#eef5ff","wallpaperMediaId":null}'),
    );

    await client.setWallpaper(_conversation, mediaId: 'media-wall');
    expect(
      seen.last,
      contains('{"wallpaperColor":null,"wallpaperMediaId":"media-wall"}'),
    );
  });

  test('invalid credentials surface the server error code', () async {
    final preferences = await SharedPreferences.getInstance();
    final client = QChatApi(
      preferences: preferences,
      baseUrl: 'http://127.0.0.1:${server.port}/api',
    );

    await expectLater(
      client.signIn(identifier: 'quyet', password: 'wrong'),
      throwsA(
        isA<QChatApiException>().having(
          (e) => e.code,
          'code',
          'INVALID_CREDENTIALS',
        ),
      ),
    );
    expect(client.signedIn, isFalse);
    expect(preferences.getString('qchat.desktop.refreshToken'), isNull);
  });

  test('restore refreshes an expired access token', () async {
    SharedPreferences.setMockInitialValues({
      'qchat.desktop.refreshToken': 'r' * 40,
      'qchat.desktop.userId': _me,
    });
    final preferences = await SharedPreferences.getInstance();
    final client = QChatApi(
      preferences: preferences,
      baseUrl: 'http://127.0.0.1:${server.port}/api',
    );

    expect(await client.restore(), isTrue);
    expect(preferences.getString('qchat.desktop.accessToken'), 'b' * 40);
  });
}
