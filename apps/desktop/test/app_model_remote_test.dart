import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:qchat_desktop/data/app_model.dart';
import 'package:qchat_desktop/data/qchat_api.dart';
import 'package:qchat_desktop/data/qchat_models.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _me = '11111111-1111-4111-8111-111111111111';
const _friend = '22222222-2222-4222-8222-222222222222';
const _conversation = '33333333-3333-4333-8333-333333333333';

void main() {
  setUpAll(() => HttpOverrides.global = null);

  late HttpServer server;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      final path = request.uri.path;
      final response = request.response..headers.contentType = ContentType.json;
      if (path == '/api/auth/login') {
        response.write(
          jsonEncode({
            'accessToken': 'a' * 40,
            'refreshToken': 'r' * 40,
            'userId': _me,
          }),
        );
      } else if (path == '/api/users/me') {
        response.write(
          jsonEncode({'id': _me, 'qchatId': 'quyet', 'nickname': 'Quyet'}),
        );
      } else if (path == '/api/friends') {
        response.write(
          jsonEncode([
            {
              'friend': {
                'id': _friend,
                'qchatId': 'lan',
                'nickname': 'Lan Pham',
              },
            },
          ]),
        );
      } else if (path == '/api/conversations') {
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
                  'user': {'id': _friend, 'nickname': 'Lan Pham'},
                },
              ],
              'messages': [
                {
                  'id': 'm2',
                  'sequence': 2,
                  'kind': 'TEXT',
                  'text': 'Tin nhắn này đến từ server thật.',
                  'senderId': _friend,
                  'createdAt': '2026-01-02T03:05:00.000Z',
                },
              ],
            },
          ]),
        );
      } else if (path == '/api/conversations/$_conversation/messages') {
        response.write(
          jsonEncode([
            {
              'id': 'm2',
              'sequence': 2,
              'kind': 'TEXT',
              'text': 'Tin nhắn này đến từ server thật.',
              'senderId': _friend,
              'createdAt': '2026-01-02T03:05:00.000Z',
            },
            {
              'id': 'm1',
              'sequence': 1,
              'kind': 'TEXT',
              'text': 'Chào Quyet!',
              'senderId': _friend,
              'createdAt': '2026-01-02T03:04:05.000Z',
            },
          ]),
        );
      } else if (path == '/api/friends/requests' ||
          path == '/api/blocks' ||
          path == '/api/favorites' ||
          path == '/api/moments' ||
          path == '/api/auth/sessions' ||
          path == '/api/v1/store/apps') {
        response.write(
          jsonEncode(path == '/api/v1/store/apps' ? {'items': []} : []),
        );
      } else {
        response.statusCode = 404;
        response.write(jsonEncode({'error': 'NOT_FOUND'}));
      }
      await response.close();
    });
  });

  tearDown(() => server.close(force: true));

  test('signing in loads conversations, names and message history', () async {
    final preferences = await SharedPreferences.getInstance();
    final model = AppModel(
      settings: const QChatSettings(),
      preferences: preferences,
      api: QChatApi(
        preferences: preferences,
        baseUrl: 'http://127.0.0.1:${server.port}/api',
      ),
    );

    expect(await model.signIn('quyet', 'secret'), isNull);
    await model.loadMessages(model.selectedConversation!.id);

    final chat = model.selectedConversation!;
    expect(chat.title, 'Lan Pham');
    expect(chat.preview, 'Tin nhắn này đến từ server thật.');
    expect(chat.messages.map((m) => m.text), [
      'Chào Quyet!',
      'Tin nhắn này đến từ server thật.',
    ]);
    expect(chat.messages.first.outgoing, isFalse);

    model.stopSync();
    model.dispose();
  });
}
