import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:shared_preferences/shared_preferences.dart';

/// Base URL of the QChat server. The mobile app points at the same deployment
/// (`apps/mobile/lib/core/network/client.dart`), so both clients see the same
/// accounts, friends and conversations.
///
/// `--dart-define=QCHAT_API_URL=...` wins; otherwise a `QCHAT_API_URL`
/// environment variable is honoured, which makes it easy to point a release
/// build at a local server without rebuilding.
const _definedApiUrl = String.fromEnvironment('QCHAT_API_URL');

String get qchatApiBaseUrl {
  if (_definedApiUrl.isNotEmpty) return _definedApiUrl;
  final environment = Platform.environment['QCHAT_API_URL']?.trim();
  if (environment != null && environment.isNotEmpty) return environment;
  return 'https://chat.nguyenphuquyet.online/api';
}

/// Realtime endpoint (socket.io) derived from the REST base URL.
String get qchatRealtimeUrl {
  var base = qchatApiBaseUrl;
  if (base.endsWith('/')) base = base.substring(0, base.length - 1);
  if (base.endsWith('/api')) base = base.substring(0, base.length - 4);
  return base;
}

/// A failed request, with the server's error code when it sent one.
class QChatApiException implements Exception {
  const QChatApiException(this.statusCode, this.code);

  final int statusCode;
  final String code;

  bool get isOffline => statusCode == 0;
  bool get isUnauthorized => statusCode == 401;

  String get message => switch (code) {
    'INVALID_CREDENTIALS' => 'Incorrect account or password.',
    'VALIDATION_ERROR' => 'The account or password is not valid.',
    'SESSION_EXPIRED' => 'Your session expired. Sign in again.',
    'NOT_FOUND' => 'The server could not find that item.',
    'ORIGIN_NOT_ALLOWED' => 'The server rejected this client.',
    'FRIEND_REQUIRED' => 'You must be friends before starting a chat.',
    'USER_BLOCKED' => 'This conversation is blocked.',
    'QCHAT_ID_TAKEN' => 'That QChat ID is already taken.',
    'EMAIL_TAKEN' => 'That email is already registered.',
    'QUOTA_EXCEEDED' => 'Your media storage quota is full.',
    'INVALID_FILE_SIGNATURE' => 'The server rejected that file type.',
    'COMMENTS_DISABLED' => 'Comments are not available on this server.',
    'OFFLINE' => 'Cannot reach the QChat server. Check your connection.',
    'SERVICE_ERROR' => 'The server could not complete the request.',
    _ => 'Request failed ($code).',
  };

  @override
  String toString() => 'QChatApiException($statusCode, $code)';
}

/// Thin `dart:io` client for the QChat REST API.
///
/// It mirrors what the mobile app sends: account login, a bearer token on
/// every request, refresh-token rotation, media uploads through signed URLs
/// and the same endpoints for chats, friends, moments and the account.
class QChatApi {
  QChatApi({required this.preferences, String? baseUrl})
    : baseUrl = _normalize(baseUrl ?? qchatApiBaseUrl);

  static String _normalize(String url) =>
      url.endsWith('/') ? url.substring(0, url.length - 1) : url;

  final SharedPreferences preferences;
  final String baseUrl;

  final HttpClient _client = HttpClient()
    ..connectionTimeout = const Duration(seconds: 12);
  final HttpClient _uploadClient = HttpClient()
    ..connectionTimeout = const Duration(seconds: 20);

  static const _accessKey = 'qchat.desktop.accessToken';
  static const _refreshKey = 'qchat.desktop.refreshToken';
  static const _userKey = 'qchat.desktop.userId';
  static const _deviceName = 'QChat Desktop';

  String? _accessToken;
  String? _refreshToken;
  String? _userId;
  Future<void>? _refreshing;

  String? get userId => _userId;
  String? get accessToken => _accessToken;
  bool get signedIn => _accessToken != null && _userId != null;

  /// Restores the stored session. A missing or revoked refresh token returns
  /// false so the caller shows the login screen instead of an empty inbox.
  Future<bool> restore() async {
    _refreshToken = preferences.getString(_refreshKey);
    _userId = preferences.getString(_userKey);
    _accessToken = preferences.getString(_accessKey);
    if ((_refreshToken ?? '').length < 32) {
      await clear();
      return false;
    }
    if ((_accessToken ?? '').isEmpty) {
      try {
        await _refresh();
      } on QChatApiException {
        await clear();
        return false;
      }
    }
    return signedIn;
  }

  Future<void> signIn({
    required String identifier,
    required String password,
  }) async {
    final data = await _request(
      'POST',
      '/auth/login',
      body: {
        'identifier': identifier.trim(),
        'password': password,
        'deviceName': _deviceName,
      },
      auth: false,
      retry: false,
    );
    if (data is! Map) {
      throw const QChatApiException(500, 'SERVICE_ERROR');
    }
    await _save(Map<String, dynamic>.from(data));
  }

  Future<void> register({
    required String qchatId,
    required String email,
    required String nickname,
    required String password,
  }) async {
    final data = await _request(
      'POST',
      '/auth/register',
      body: {
        'qchatId': qchatId.trim(),
        'email': email.trim(),
        'nickname': nickname.trim(),
        'password': password,
        'deviceName': _deviceName,
      },
      auth: false,
      retry: false,
    );
    if (data is! Map) {
      throw const QChatApiException(500, 'SERVICE_ERROR');
    }
    await _save(Map<String, dynamic>.from(data));
  }

  Future<void> signOut() async {
    if (_accessToken != null) {
      try {
        await _request('POST', '/auth/logout', body: {'all': false});
      } on QChatApiException {
        // The session is being discarded either way.
      }
    }
    await clear();
  }

  Future<void> clear() async {
    _accessToken = null;
    _refreshToken = null;
    _userId = null;
    await preferences.remove(_accessKey);
    await preferences.remove(_refreshKey);
    await preferences.remove(_userKey);
  }

  // ---------------------------------------------------------------- account

  Future<Map<String, dynamic>?> me() async {
    final data = await _request('GET', '/users/me');
    return data is Map ? Map<String, dynamic>.from(data) : null;
  }

  Future<Map<String, dynamic>> updateMe(Map<String, dynamic> patch) async {
    final data = await _request('PATCH', '/users/me', body: patch);
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  Future<Map<String, dynamic>> uploadAvatar(String mediaId) async {
    final data = await _request(
      'POST',
      '/users/me/avatar',
      body: {'mediaId': mediaId},
    );
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  Future<void> changePassword({
    required String currentPassword,
    required String password,
  }) async {
    await _request(
      'POST',
      '/users/me/password',
      body: {'currentPassword': currentPassword, 'password': password},
    );
  }

  Future<String> exportAccount() async {
    final data = await _request('GET', '/users/me/export');
    return data is String ? data : jsonEncode(data);
  }

  Future<List<Map<String, dynamic>>> sessions() async =>
      _rows(await _request('GET', '/auth/sessions'));

  Future<void> revokeSession(String id) async {
    await _request('DELETE', '/auth/sessions/${Uri.encodeComponent(id)}');
  }

  // ---------------------------------------------------------------- friends

  Future<List<Map<String, dynamic>>> friends() async {
    final data = await _request('GET', '/friends');
    return _rows(data);
  }

  Future<List<Map<String, dynamic>>> searchUsers(String query) async {
    final data = await _request(
      'GET',
      '/users/search?q=${Uri.encodeQueryComponent(query)}',
    );
    return _rows(data);
  }

  Future<Map<String, dynamic>?> user(String id) async {
    final data = await _request('GET', '/users/${Uri.encodeComponent(id)}');
    return data is Map ? Map<String, dynamic>.from(data) : null;
  }

  Future<List<Map<String, dynamic>>> friendRequests() async =>
      _rows(await _request('GET', '/friends/requests'));

  Future<void> sendFriendRequest(String recipientId) async {
    await _request(
      'POST',
      '/friends/requests',
      body: {'recipientId': recipientId},
    );
  }

  Future<void> respondFriendRequest(String id, bool accept) async {
    await _request(
      'PATCH',
      '/friends/requests/${Uri.encodeComponent(id)}',
      body: {'accept': accept},
    );
  }

  Future<void> setRemark(String userId, String remark) async {
    await _request(
      'PATCH',
      '/friends/${Uri.encodeComponent(userId)}',
      body: {'remark': remark},
    );
  }

  Future<void> deleteFriend(String userId) async {
    await _request('DELETE', '/friends/${Uri.encodeComponent(userId)}');
  }

  Future<List<Map<String, dynamic>>> blocks() async =>
      _rows(await _request('GET', '/blocks'));

  Future<void> block(String targetId) async {
    await _request('POST', '/blocks', body: {'targetId': targetId});
  }

  Future<void> unblock(String userId) async {
    await _request('DELETE', '/blocks/${Uri.encodeComponent(userId)}');
  }

  // ----------------------------------------------------------- conversations

  Future<List<Map<String, dynamic>>> conversations() async {
    final data = await _request('GET', '/conversations');
    return _rows(data);
  }

  Future<Map<String, dynamic>> conversation(String id) async {
    final data = await _request(
      'GET',
      '/conversations/${Uri.encodeComponent(id)}',
    );
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  /// Finds or creates a conversation. Without [kind] the server returns the
  /// direct chat between the two accounts.
  Future<Map<String, dynamic>> createConversation({
    required List<String> memberIds,
    String? title,
    String kind = 'DIRECT',
  }) async {
    final data = await _request(
      'POST',
      '/conversations',
      body: {
        'memberIds': memberIds,
        if (kind == 'GROUP') 'kind': 'GROUP',
        if (title != null && title.trim().isNotEmpty) 'title': title.trim(),
      },
    );
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  Future<Map<String, dynamic>> directConversation(String memberId) =>
      createConversation(memberIds: [memberId]);

  Future<void> renameConversation(String id, String title) async {
    await _request(
      'PATCH',
      '/conversations/${Uri.encodeComponent(id)}',
      body: {'title': title},
    );
  }

  Future<void> dissolveConversation(String id) async {
    await _request('DELETE', '/conversations/${Uri.encodeComponent(id)}');
  }

  Future<void> setConversationState(
    String id, {
    bool? pinned,
    bool? muted,
    bool? hidden,
    bool? markedUnread,
  }) async {
    await _request(
      'PATCH',
      '/conversations/${Uri.encodeComponent(id)}/state',
      body: {
        'pinned': ?pinned,
        'muted': ?muted,
        'hidden': ?hidden,
        'markedUnread': ?markedUnread,
      },
    );
  }

  Future<void> setWallpaper(String id, {String? color, String? mediaId}) async {
    // The server validates the body with a strict schema, so both keys are
    // always sent: a null clears the field. Sending only the colour left the
    // old image in place and made the PATCH fail validation.
    await _request(
      'PATCH',
      '/conversations/${Uri.encodeComponent(id)}/wallpaper',
      body: {'wallpaperColor': color, 'wallpaperMediaId': mediaId},
    );
  }

  Future<void> addMember(String id, String userId) async {
    await _request(
      'POST',
      '/conversations/${Uri.encodeComponent(id)}/members',
      body: {'userId': userId},
    );
  }

  Future<void> removeMember(String id, String userId) async {
    await _request(
      'DELETE',
      '/conversations/${Uri.encodeComponent(id)}/members/'
          '${Uri.encodeComponent(userId)}',
    );
  }

  Future<void> setMemberRole(String id, String userId, String role) async {
    await _request(
      'PATCH',
      '/conversations/${Uri.encodeComponent(id)}/members/'
          '${Uri.encodeComponent(userId)}',
      body: {'role': role},
    );
  }

  Future<List<Map<String, dynamic>>> messages(
    String conversationId, {
    int? after,
    int? before,
    String? query,
  }) async {
    final values = <String, String>{
      if (after != null) 'after': '$after',
      if (before != null) 'before': '$before',
      if (query != null && query.isNotEmpty) 'q': query,
    };
    final suffix = values.isEmpty
        ? ''
        : '?${values.entries.map((e) => '${e.key}=${Uri.encodeComponent(e.value)}').join('&')}';
    final data = await _request(
      'GET',
      '/conversations/${Uri.encodeComponent(conversationId)}/messages$suffix',
    );
    return _rows(data);
  }

  Future<Map<String, dynamic>> sendMessage({
    required String conversationId,
    required String clientId,
    required String text,
    String kind = 'TEXT',
    String? mediaId,
    String? replyToId,
  }) async {
    final data = await _request(
      'POST',
      '/conversations/${Uri.encodeComponent(conversationId)}/messages',
      body: {
        'conversationId': conversationId,
        'clientId': clientId,
        'kind': kind,
        'text': text,
        if (mediaId != null && mediaId.isNotEmpty) 'mediaId': mediaId,
        if (replyToId != null && replyToId.isNotEmpty) 'replyToId': replyToId,
      },
    );
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  Future<void> markRead(String conversationId, int sequence) async {
    if (sequence <= 0) return;
    await _request(
      'POST',
      '/conversations/${Uri.encodeComponent(conversationId)}/read',
      body: {'sequence': sequence},
    );
  }

  Future<void> markDelivered(String conversationId, int sequence) async {
    if (sequence <= 0) return;
    await _request(
      'POST',
      '/conversations/${Uri.encodeComponent(conversationId)}/delivered',
      body: {'sequence': sequence},
    );
  }

  Future<void> clearHistory(String conversationId, {bool hide = false}) async {
    await _request(
      'DELETE',
      '/conversations/${Uri.encodeComponent(conversationId)}/history',
      body: {'hide': hide},
    );
  }

  Future<Map<String, dynamic>> forwardMessage({
    required String messageId,
    required String conversationId,
    required String clientId,
  }) async {
    final data = await _request(
      'POST',
      '/messages/${Uri.encodeComponent(messageId)}/forward',
      body: {'conversationId': conversationId, 'clientId': clientId},
    );
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  Future<void> deleteMessage(String messageId) async {
    await _request('DELETE', '/messages/${Uri.encodeComponent(messageId)}');
  }

  Future<void> recallMessage(String messageId) async {
    await _request(
      'POST',
      '/messages/${Uri.encodeComponent(messageId)}/recall',
      body: const <String, dynamic>{},
    );
  }

  Future<void> favoriteMessage(String messageId, bool favorite) async {
    await _request(
      'PATCH',
      '/messages/${Uri.encodeComponent(messageId)}/favorite',
      body: {'favorite': favorite},
    );
  }

  Future<List<Map<String, dynamic>>> favorites() async =>
      _rows(await _request('GET', '/favorites'));

  Future<Map<String, dynamic>> claimMessage(String messageId) async {
    final data = await _request(
      'POST',
      '/messages/${Uri.encodeComponent(messageId)}/claim',
      body: const <String, dynamic>{},
    );
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  Future<Map<String, dynamic>> globalSearch(String query) async {
    final data = await _request(
      'GET',
      '/search?q=${Uri.encodeQueryComponent(query)}',
    );
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  // ------------------------------------------------------------- mini apps

  /// Published Mini Apps from `GET /v1/store/apps`. The endpoint answers
  /// `{items: [...]}` when the store has apps.
  Future<List<Map<String, dynamic>>> storeApps() async {
    final data = await _request('GET', '/v1/store/apps');
    if (data is Map) return _rows(data['items']);
    return _rows(data);
  }

  // ----------------------------------------------------------------- moments

  Future<List<Map<String, dynamic>>> moments({String? authorId}) async {
    final suffix = authorId == null || authorId.isEmpty
        ? ''
        : '?authorId=${Uri.encodeQueryComponent(authorId)}';
    return _rows(await _request('GET', '/moments$suffix'));
  }

  Future<Map<String, dynamic>> postMoment({
    required String text,
    List<String> mediaIds = const [],
    String privacy = 'FRIENDS',
  }) async {
    final data = await _request(
      'POST',
      '/moments',
      body: {'text': text, 'privacy': privacy, 'mediaIds': mediaIds},
    );
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  Future<void> likeMoment(String id) async {
    await _request(
      'POST',
      '/moments/${Uri.encodeComponent(id)}/likes',
      body: const <String, dynamic>{},
    );
  }

  Future<void> unlikeMoment(String id) async {
    await _request('DELETE', '/moments/${Uri.encodeComponent(id)}/likes');
  }

  Future<void> deleteMoment(String id) async {
    await _request('DELETE', '/moments/${Uri.encodeComponent(id)}');
  }

  // ---------------------------------------------------------------- stickers

  /// Owned packs, added packs, the market and recently used stickers.
  Future<Map<String, dynamic>> stickers() async {
    final data = await _request('GET', '/stickers');
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  /// Records a sticker as recently used so it stays at the front of the shelf.
  Future<void> useSticker(String stickerId) async {
    await _request('POST', '/stickers/used', body: {'stickerId': stickerId});
  }

  /// Adds a published pack to this account's library.
  Future<void> addStickerPack(String packId) async {
    await _request(
      'POST',
      '/stickers/packs/${Uri.encodeComponent(packId)}/add',
      body: const <String, dynamic>{},
    );
  }

  // ------------------------------------------------------------------- media

  /// Uploads [bytes] and returns the media id the message references.
  Future<String> uploadMedia({
    required String name,
    required String mime,
    required Uint8List bytes,
  }) async {
    final intent = await _request(
      'POST',
      '/media/upload-intent',
      body: {'name': name, 'mime': mime, 'size': bytes.length},
    );
    if (intent is! Map || intent['id'] is! String || intent['url'] is! String) {
      throw const QChatApiException(500, 'SERVICE_ERROR');
    }
    await _putSignedUrl(intent['url'] as String, mime, bytes);
    await _request('POST', '/media/complete', body: {'mediaId': intent['id']});
    return intent['id'] as String;
  }

  /// Signed download URL plus mime type for a media id.
  Future<Map<String, dynamic>> mediaAccess(String mediaId) async {
    final data = await _request(
      'GET',
      '/media/${Uri.encodeComponent(mediaId)}/access',
    );
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  Future<Uint8List> downloadMedia(String mediaId) async {
    final access = await mediaAccess(mediaId);
    final url = access['url']?.toString() ?? '';
    if (url.isEmpty) throw const QChatApiException(404, 'NOT_FOUND');
    final request = await _client.getUrl(Uri.parse(url));
    final response = await request.close();
    if (response.statusCode != 200) {
      throw QChatApiException(
        response.statusCode,
        'HTTP_${response.statusCode}',
      );
    }
    final builder = BytesBuilder(copy: false);
    await for (final chunk in response) {
      builder.add(chunk);
    }
    return builder.takeBytes();
  }

  Future<List<Map<String, dynamic>>> calls() async =>
      _rows(await _request('GET', '/calls'));

  void dispose() {
    _client.close(force: true);
    _uploadClient.close(force: true);
  }

  Future<void> _putSignedUrl(String url, String mime, Uint8List bytes) async {
    final request = await _uploadClient.putUrl(Uri.parse(url));
    request.headers.contentType = ContentType.parse(mime);
    request.headers.contentLength = bytes.length;
    request.add(bytes);
    final response = await request.close();
    await response.drain<void>();
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw QChatApiException(response.statusCode, 'UPLOAD_FAILED');
    }
  }

  Future<void> _save(Map<String, dynamic> data) async {
    _accessToken = data['accessToken'] as String?;
    _refreshToken = data['refreshToken'] as String?;
    _userId = data['userId'] as String?;
    await _store(_accessKey, _accessToken);
    await _store(_refreshKey, _refreshToken);
    await _store(_userKey, _userId);
  }

  Future<void> _store(String key, String? value) async {
    if (value == null || value.isEmpty) {
      await preferences.remove(key);
    } else {
      await preferences.setString(key, value);
    }
  }

  Future<void> _refresh() async {
    final running = _refreshing;
    if (running != null) return running;
    final future = _doRefresh();
    _refreshing = future;
    try {
      await future;
    } finally {
      _refreshing = null;
    }
  }

  Future<void> _doRefresh() async {
    final token = _refreshToken ?? preferences.getString(_refreshKey);
    if (token == null || token.length < 32) {
      throw const QChatApiException(401, 'SESSION_EXPIRED');
    }
    final data = await _request(
      'POST',
      '/auth/refresh',
      body: {'refreshToken': token},
      auth: false,
      retry: false,
    );
    if (data is! Map) {
      throw const QChatApiException(500, 'SERVICE_ERROR');
    }
    await _save(Map<String, dynamic>.from(data));
  }

  Future<dynamic> _request(
    String method,
    String path, {
    Object? body,
    bool auth = true,
    bool retry = true,
  }) async {
    try {
      final request = await _client
          .openUrl(method, Uri.parse('$baseUrl$path'))
          .timeout(const Duration(seconds: 15));
      request.headers.set(HttpHeaders.acceptHeader, 'application/json');
      request.headers.set(
        HttpHeaders.userAgentHeader,
        'QChatDesktop/1.0.6 (Windows)',
      );
      if (auth && _accessToken != null) {
        request.headers.set(
          HttpHeaders.authorizationHeader,
          'Bearer $_accessToken',
        );
      }
      if (body != null) {
        final bytes = utf8.encode(jsonEncode(body));
        request.headers.contentType = ContentType.json;
        request.headers.contentLength = bytes.length;
        request.add(bytes);
      }
      final response = await request.close().timeout(
        const Duration(seconds: 25),
      );
      final text = await response.transform(utf8.decoder).join();
      final status = response.statusCode;

      if (status == 401 && auth && retry) {
        await _refresh();
        return await _request(
          method,
          path,
          body: body,
          auth: auth,
          retry: false,
        );
      }
      if (status < 200 || status >= 300) {
        var code = 'HTTP_$status';
        try {
          final decoded = jsonDecode(text);
          if (decoded is Map && decoded['error'] is String) {
            code = decoded['error'] as String;
          }
        } catch (_) {}
        if (status == 401) await clear();
        throw QChatApiException(status, code);
      }
      if (text.isEmpty) return null;
      return jsonDecode(text);
    } on QChatApiException {
      rethrow;
    } on Object {
      throw const QChatApiException(0, 'OFFLINE');
    }
  }

  static List<Map<String, dynamic>> _rows(dynamic data) {
    if (data is! List) return const [];
    return [
      for (final row in data)
        if (row is Map) Map<String, dynamic>.from(row),
    ];
  }

  /// RFC 4122 version 4 id for the message idempotency key.
  static String newClientId() {
    final random = Random.secure();
    final bytes = List<int>.generate(16, (_) => random.nextInt(256));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
    return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-'
        '${hex.substring(12, 16)}-${hex.substring(16, 20)}-'
        '${hex.substring(20)}';
  }
}
