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
          jsonEncode({
            'id': _me,
            'qchatId': 'quyet',
            'nickname': 'Quyet',
            'avatarId': 'self-avatar-media',
          }),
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
              'wallpaperColor': '#eef5ff',
              'wallpaperMediaId': 'media-wall',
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
      } else if (path == '/api/stickers') {
        response.write(
          jsonEncode({
            'packs': [
              {
                'id': 'pack-1',
                'name': 'Cats',
                'mine': true,
                'added': true,
                'stickers': [
                  {
                    'id': 'sticker-1',
                    'mediaId': 'media-sticker',
                    'label': 'cat',
                    'packId': 'pack-1',
                    'packName': 'Cats',
                  },
                ],
              },
            ],
            'market': [
              {
                'id': 'pack-2',
                'name': 'Dogs',
                'added': false,
                'stickers': [
                  {
                    'id': 'sticker-2',
                    'mediaId': 'media-dog',
                    'label': 'dog',
                    'packId': 'pack-2',
                    'packName': 'Dogs',
                  },
                ],
              },
            ],
            'recent': [
              {
                'id': 'sticker-1',
                'mediaId': 'media-sticker',
                'label': 'cat',
                'packId': 'pack-1',
                'packName': 'Cats',
              },
            ],
          }),
        );
      } else if (path == '/api/stickers/used') {
        response.write(jsonEncode({'ok': true}));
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
    expect(chat.wallpaperColor, '#eef5ff');
    expect(chat.wallpaperMediaId, 'media-wall');
    expect(chat.callPreview, isNull);
    // Outgoing bubbles draw the signed-in account's own picture.
    expect(model.selfAvatarId, 'self-avatar-media');
    expect(model.selfAvatarAsset, isEmpty);
    expect(chat.messages.map((m) => m.text), [
      'Chào Quyet!',
      'Tin nhắn này đến từ server thật.',
    ]);
    expect(chat.messages.first.outgoing, isFalse);

    model.stopSync();
    model.dispose();
  });

  test('the sticker shelf loads packs, a market and recents', () async {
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
    await model.loadStickers();

    expect(model.stickerPacks, hasLength(1));
    expect(model.stickerPacks.first.name, 'Cats');
    expect(model.stickerPacks.first.mine, isTrue);
    expect(model.stickerPacks.first.stickers.single.mediaId, 'media-sticker');
    expect(model.stickerMarket.single.name, 'Dogs');
    expect(model.stickerMarket.single.added, isFalse);
    expect(model.recentStickers.single.label, 'cat');
    expect(model.stickersError, isNull);

    model.stopSync();
    model.dispose();
  });
}
