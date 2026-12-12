import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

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
    'OFFLINE' => 'Cannot reach the QChat server. Check your connection.',
    'SERVICE_ERROR' => 'The server could not complete the request.',
    _ => 'Request failed ($code).',
  };

  @override
  String toString() => 'QChatApiException($statusCode, $code)';
}

/// Thin `dart:io` client for the QChat REST API.
///
/// It mirrors what the mobile app sends: `POST /auth/login` with an
/// identifier and password, a bearer token on every request, and the refresh
/// token kept so the desktop can restore a session after a restart.
class QChatApi {
  QChatApi({required this.preferences, String? baseUrl})
    : baseUrl = _normalize(baseUrl ?? qchatApiBaseUrl);

  static String _normalize(String url) =>
      url.endsWith('/') ? url.substring(0, url.length - 1) : url;

  final SharedPreferences preferences;
  final String baseUrl;

  final HttpClient _client = HttpClient()
    ..connectionTimeout = const Duration(seconds: 12);

  static const _accessKey = 'qchat.desktop.accessToken';
  static const _refreshKey = 'qchat.desktop.refreshToken';
  static const _userKey = 'qchat.desktop.userId';
  static const _deviceName = 'QChat Desktop';

  String? _accessToken;
  String? _refreshToken;
  String? _userId;
  Future<void>? _refreshing;

  String? get userId => _userId;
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

  Future<Map<String, dynamic>?> me() async {
    final data = await _request('GET', '/users/me');
    return data is Map ? Map<String, dynamic>.from(data) : null;
  }

  Future<List<Map<String, dynamic>>> friends() async {
    final data = await _request('GET', '/friends');
    return _rows(data);
  }

  Future<List<Map<String, dynamic>>> conversations() async {
    final data = await _request('GET', '/conversations');
    return _rows(data);
  }

  /// Finds or creates the direct conversation with [memberId].
  Future<Map<String, dynamic>> directConversation(String memberId) async {
    final data = await _request(
      'POST',
      '/conversations',
      body: {
        'memberIds': [memberId],
        'kind': 'DIRECT',
      },
    );
    return data is Map ? Map<String, dynamic>.from(data) : const {};
  }

  Future<List<Map<String, dynamic>>> messages(
    String conversationId, {
    int? after,
    int? before,
  }) async {
    final query = <String, String>{
      if (after != null) 'after': '$after',
      if (before != null) 'before': '$before',
    };
    final suffix = query.isEmpty
        ? ''
        : '?${query.entries.map((e) => '${e.key}=${e.value}').join('&')}';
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
  }) async {
    final data = await _request(
      'POST',
      '/conversations/${Uri.encodeComponent(conversationId)}/messages',
      body: {
        'conversationId': conversationId,
        'clientId': clientId,
        'kind': 'TEXT',
        'text': text,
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

  Future<void> clearHistory(String conversationId) async {
    await _request(
      'DELETE',
      '/conversations/${Uri.encodeComponent(conversationId)}/history',
    );
  }

  void dispose() {
    _client.close(force: true);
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
