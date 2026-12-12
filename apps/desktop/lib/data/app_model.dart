import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'demo_data.dart';
import 'qchat_api.dart';
import 'qchat_models.dart';

/// The desktop client's view state.
///
/// With no [api] the model keeps the bundled demo inbox (used by tests and
/// screenshots). With an [api] every chat, contact and message comes from the
/// QChat server, the same one the mobile app talks to.
class AppModel extends ChangeNotifier {
  AppModel({
    required QChatSettings settings,
    required this.preferences,
    List<QChatConversation>? conversations,
    this.api,
  }) : conversations =
           conversations ??
           (api == null
               ? QChatDemoData.conversations()
               : <QChatConversation>[]),
       contacts = api == null ? QChatDemoData.contacts() : <QChatContact>[],
       favorites = QChatDemoData.favorites() {
    _settings = settings;
  }

  late QChatSettings _settings;

  final SharedPreferences preferences;
  final QChatApi? api;
  final List<QChatConversation> conversations;
  final List<QChatContact> contacts;
  final List<QChatFavorite> favorites;

  /// Signed-in profile from `/users/me`, when the server is connected.
  QChatContact? _me;

  /// Name handed to a settings window in its open payload. That window has no
  /// API session of its own, but it still shows the account it belongs to.
  String? profileName;

  AppSection section = AppSection.chats;
  DiscoverSection discoverSection = DiscoverSection.miniPrograms;
  String favoritesTab = 'all';
  String selectedChatId = 'love';
  String selectedContactId = 'love';
  String chatQuery = '';
  String contactQuery = '';
  String favoriteQuery = '';
  String discoverQuery = '';

  /// Panel the Settings window opens on: `account`, `general`, `shortcuts`,
  /// `notifications`, `plugin` or `about`.
  String settingsPanel = 'account';
  bool locked = false;
  bool transferOnly = false;

  bool syncing = false;
  String? authError;
  String? lastError;
  bool sessionExpired = false;

  QChatSettings get settings => _settings;

  static const _settingsKey = 'qchat.desktop.settings';
  static const _loggedInKey = 'qchat.desktop.loggedIn';

  Timer? _syncTimer;
  bool _refreshing = false;
  bool _sending = false;
  int _ticks = 0;

  /// Highest message sequence loaded per conversation, so polling asks for
  /// new messages only and the initial load fetches the latest page.
  final Map<String, int> _lastSequence = {};

  bool get isRemote => api != null;

  String get selfName =>
      _me?.name ?? profileName ?? (api == null ? qchatSelfName : 'QChat user');

  String get selfQChatId => _me?.wechatId ?? '';

  bool get isDark {
    if (_settings.appearance == QChatAppearance.dark) return true;
    if (_settings.appearance == QChatAppearance.light) return false;
    return PlatformDispatcher.instance.platformBrightness == Brightness.dark;
  }

  QChatConversation? get selectedConversation {
    if (conversations.isEmpty) return null;
    return conversations.firstWhere(
      (c) => c.id == selectedChatId,
      orElse: () => conversations.first,
    );
  }

  QChatContact? get selectedContact {
    if (contacts.isEmpty) return null;
    return contacts.firstWhere(
      (c) => c.id == selectedContactId,
      orElse: () => contacts.first,
    );
  }

  List<QChatConversation> get filteredConversations {
    final q = chatQuery.trim().toLowerCase();
    if (q.isEmpty) return conversations;
    return conversations
        .where(
          (c) =>
              c.title.toLowerCase().contains(q) ||
              c.preview.toLowerCase().contains(q),
        )
        .toList(growable: false);
  }

  List<QChatContact> get filteredContacts {
    final q = contactQuery.trim().toLowerCase();
    if (q.isEmpty) return contacts;
    return contacts
        .where(
          (c) =>
              c.name.toLowerCase().contains(q) ||
              c.wechatId.toLowerCase().contains(q),
        )
        .toList(growable: false);
  }

  Map<String, List<QChatContact>> get groupedContacts {
    final map = <String, List<QChatContact>>{};
    for (final contact in filteredContacts) {
      final letter = contact.letter.isEmpty ? '#' : contact.letter;
      map.putIfAbsent(letter, () => []).add(contact);
    }
    return map;
  }

  List<QChatFavorite> get filteredFavorites {
    final q = favoriteQuery.trim().toLowerCase();
    if (q.isEmpty) return favorites;
    return favorites
        .where(
          (f) =>
              f.title.toLowerCase().contains(q) ||
              f.source.toLowerCase().contains(q),
        )
        .toList(growable: false);
  }

  void setSection(AppSection value) {
    if (section == value) return;
    section = value;
    notifyListeners();
  }

  void setDiscoverSection(DiscoverSection value) {
    discoverSection = value;
    if (section != AppSection.discover) section = AppSection.discover;
    notifyListeners();
  }

  void setFavoritesTab(String value) {
    favoritesTab = value;
    if (section != AppSection.favorites) section = AppSection.favorites;
    notifyListeners();
  }

  void selectChat(String id) {
    selectedChatId = id;
    section = AppSection.chats;
    final chat = conversations.where((c) => c.id == id).firstOrNull;
    if (chat != null) {
      chat.unread = 0;
      if (isRemote) unawaited(_openRemoteChat(chat));
    }
    notifyListeners();
  }

  Future<void> _openRemoteChat(QChatConversation chat) async {
    await loadMessages(chat.id);
    final sequence = _lastSequence[chat.id] ?? 0;
    if (sequence > 0) {
      try {
        await api!.markRead(chat.id, sequence);
      } on QChatApiException {
        // The next poll retries; a read receipt is not worth a dialog.
      }
    }
    notifyListeners();
  }

  /// Opens the conversation with [contact], creating it on the server when
  /// there is no direct chat yet.
  Future<void> openChatWith(QChatContact contact) async {
    final client = api;
    if (client == null || !client.signedIn) {
      final existing = conversations
          .where((c) => c.id == contact.id)
          .firstOrNull;
      if (existing == null) {
        conversations.insert(
          0,
          QChatConversation(
            id: contact.id,
            title: contact.name,
            preview: '',
            time: '',
            avatar: contact.avatar,
            verified: contact.verified,
          ),
        );
      }
      selectChat(contact.id);
      return;
    }
    try {
      final conversation = await client.directConversation(contact.id);
      final id = conversation['id']?.toString();
      await refreshConversations();
      if (id != null && id.isNotEmpty) {
        selectChat(id);
      }
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  void selectContact(String id) {
    selectedContactId = id;
    section = AppSection.contacts;
    notifyListeners();
  }

  void setQuery({
    String? chats,
    String? contacts,
    String? favorites,
    String? discover,
  }) {
    if (chats != null) chatQuery = chats;
    if (contacts != null) contactQuery = contacts;
    if (favorites != null) favoriteQuery = favorites;
    if (discover != null) discoverQuery = discover;
    notifyListeners();
  }

  void sendMessage(String chatId, String text) {
    final value = text.trim();
    if (value.isEmpty) return;
    final index = conversations.indexWhere((c) => c.id == chatId);
    if (index < 0) return;
    final chat = conversations[index];
    final now = DateTime.now();
    final time = _clock(now);
    final client = api;
    if (client == null) {
      chat.messages.add(
        QChatMessage(
          id: 'local-${now.microsecondsSinceEpoch}',
          text: value,
          outgoing: true,
          time: time,
        ),
      );
      chat.preview = value;
      chat.time = time;
      selectedChatId = chatId;
      section = AppSection.chats;
      notifyListeners();
      return;
    }

    final clientId = QChatApi.newClientId();
    chat.messages.add(
      QChatMessage(
        id: 'local-$clientId',
        text: value,
        outgoing: true,
        time: time,
      ),
    );
    chat.preview = value;
    chat.time = time;
    selectedChatId = chatId;
    section = AppSection.chats;
    notifyListeners();
    unawaited(_sendRemote(chat, value, clientId));
  }

  Future<void> _sendRemote(
    QChatConversation chat,
    String text,
    String clientId,
  ) async {
    _sending = true;
    try {
      final sent = await api!.sendMessage(
        conversationId: chat.id,
        clientId: clientId,
        text: text,
      );
      final sequence = sent['sequence'];
      if (sequence is int) _lastSequence[chat.id] = sequence;
      chat.messages.removeWhere((m) => m.id == 'local-$clientId');
      lastError = null;
      await loadMessages(chat.id);
      await refreshConversations();
    } on QChatApiException catch (error) {
      chat.messages.removeWhere((m) => m.id == 'local-$clientId');
      lastError = error.message;
      if (error.isUnauthorized) {
        sessionExpired = true;
        authError = error.message;
      }
    } finally {
      _sending = false;
      notifyListeners();
    }
  }

  /// Loads the newest page the first time and only new messages afterwards.
  Future<void> loadMessages(String conversationId) async {
    final client = api;
    if (client == null || !client.signedIn) return;
    final chat = conversations.where((c) => c.id == conversationId).firstOrNull;
    if (chat == null) return;
    final last = _lastSequence[conversationId];
    try {
      final rows = last == null
          ? await client.messages(conversationId, before: 2147483647)
          : await client.messages(conversationId, after: last);
      // A `before` query is ordered newest first; the chat paints oldest first.
      final ordered = last == null ? rows.reversed.toList() : rows;
      if (ordered.isEmpty && last == null) {
        chat.messages.clear();
        return;
      }
      final known = {for (final message in chat.messages) message.id};
      if (last == null) {
        chat.messages.clear();
        known.clear();
      }
      var highest = last ?? 0;
      for (final row in ordered) {
        final sequence = row['sequence'];
        if (sequence is int && sequence > highest) highest = sequence;
        final message = _messageFrom(row);
        if (message != null && known.add(message.id)) {
          chat.messages.add(message);
        }
      }
      if (highest > 0) _lastSequence[conversationId] = highest;
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      if (error.isUnauthorized) {
        sessionExpired = true;
        authError = error.message;
      }
      notifyListeners();
    }
  }

  /// Signs in with the server and replaces the demo inbox with real data.
  /// Returns null on success, or a message for the login form.
  Future<String?> signIn(String identifier, String password) async {
    final client = api;
    if (client == null) return 'This build is not connected to a server.';
    authError = null;
    lastError = null;
    syncing = true;
    notifyListeners();
    try {
      await client.signIn(identifier: identifier, password: password);
      conversations.clear();
      contacts.clear();
      _lastSequence.clear();
      selectedChatId = '';
      selectedContactId = '';
      await refreshFromServer();
      await setLoggedIn(true);
      startSync();
      return null;
    } on QChatApiException catch (error) {
      authError = error.message;
      return error.message;
    } finally {
      syncing = false;
      notifyListeners();
    }
  }

  /// Signs out, clears the cached account and stops polling.
  Future<void> signOut() async {
    stopSync();
    await api?.signOut();
    conversations.clear();
    contacts.clear();
    _lastSequence.clear();
    _me = null;
    selectedChatId = '';
    selectedContactId = '';
    sessionExpired = false;
    authError = null;
    lastError = null;
    await setLoggedIn(false);
    notifyListeners();
  }

  /// Pulls the profile, friends and conversation list from the server.
  Future<void> refreshFromServer() async {
    final client = api;
    if (client == null || !client.signedIn) return;
    if (_refreshing) return;
    _refreshing = true;
    syncing = true;
    notifyListeners();
    try {
      final profile = await client.me();
      if (profile != null) _me = _contactFrom(profile);
      final friends = await client.friends();
      contacts
        ..clear()
        ..addAll(friends.map(_friendFrom));
      await refreshConversations();
      sessionExpired = false;
      lastError = null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      if (error.isUnauthorized) {
        sessionExpired = true;
        authError = error.message;
      }
    } finally {
      _refreshing = false;
      syncing = false;
      notifyListeners();
    }
  }

  Future<void> refreshConversations() async {
    final client = api;
    if (client == null || !client.signedIn) return;
    final rows = await client.conversations();
    _applyConversations(rows);
    if (conversations.isNotEmpty && selectedConversation == null) {
      selectedChatId = conversations.first.id;
    }
    notifyListeners();
  }

  void _applyConversations(List<Map<String, dynamic>> rows) {
    final ordered = <QChatConversation>[];
    for (final row in rows) {
      final remote = _conversationFrom(row);
      final existing = conversations
          .where((c) => c.id == remote.id)
          .firstOrNull;
      if (existing == null) {
        ordered.add(remote);
      } else {
        // Keep the messages already loaded; only server metadata changes.
        existing
          ..title = remote.title
          ..preview = remote.preview
          ..time = remote.time
          ..unread = remote.unread
          ..muted = remote.muted;
        ordered.add(existing);
      }
    }
    conversations
      ..clear()
      ..addAll(ordered);
    if (selectedConversation == null && conversations.isNotEmpty) {
      selectedChatId = conversations.first.id;
    }
  }

  void startSync() {
    if (api == null || _syncTimer != null) return;
    _syncTimer = Timer.periodic(
      const Duration(seconds: 5),
      (_) => unawaited(_tick()),
    );
    unawaited(_tick());
  }

  void stopSync() {
    _syncTimer?.cancel();
    _syncTimer = null;
  }

  Future<void> _tick() async {
    final client = api;
    if (client == null || !client.signedIn || _sending) return;
    try {
      await refreshConversations();
      _ticks++;
      if (_ticks % 12 == 0) {
        final profile = await client.me();
        if (profile != null) _me = _contactFrom(profile);
        final friends = await client.friends();
        contacts
          ..clear()
          ..addAll(friends.map(_friendFrom));
        notifyListeners();
      }
      final chat = selectedConversation;
      if (chat != null && !_sending) await loadMessages(chat.id);
    } on QChatApiException catch (error) {
      if (error.isUnauthorized) {
        sessionExpired = true;
        authError = error.message;
        notifyListeners();
      }
    } catch (_) {
      // A dropped request must not kill the polling timer.
    }
  }

  Future<void> applySettingsJson(Map<String, dynamic> json) async {
    _settings = QChatSettings.fromJson(json);
    await preferences.setString(_settingsKey, jsonEncode(_settings.toJson()));
    notifyListeners();
  }

  Future<void> updateSettings(QChatSettings value) async {
    _settings = value;
    await preferences.setString(_settingsKey, jsonEncode(_settings.toJson()));
    notifyListeners();
  }

  void setLocked(bool value) {
    locked = value;
    notifyListeners();
  }

  void clearAllChats() {
    for (final chat in conversations) {
      chat.messages.clear();
      chat.preview = '';
      chat.time = '';
      _lastSequence.remove(chat.id);
      if (api != null) unawaited(api!.clearHistory(chat.id).catchError((_) {}));
    }
    notifyListeners();
  }

  /// Empties one conversation and tells every window to repaint.
  void clearChat(String chatId) {
    final chat = conversations.where((c) => c.id == chatId).firstOrNull;
    if (chat == null) return;
    chat.messages.clear();
    chat.preview = '';
    chat.time = '';
    _lastSequence.remove(chatId);
    if (api != null) unawaited(api!.clearHistory(chatId).catchError((_) {}));
    notifyListeners();
  }

  Future<void> setLoggedIn(bool value) =>
      preferences.setBool(_loggedInKey, value);

  static bool loggedInFrom(SharedPreferences preferences) =>
      preferences.getBool(_loggedInKey) ?? false;

  static QChatSettings settingsFrom(SharedPreferences preferences) {
    final raw = preferences.getString(_settingsKey);
    if (raw == null || raw.isEmpty) return const QChatSettings();
    try {
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic>) {
        return QChatSettings.fromJson(decoded);
      }
      if (decoded is Map) {
        return QChatSettings.fromJson(decoded.cast<String, dynamic>());
      }
    } catch (_) {}
    return const QChatSettings();
  }

  @override
  void dispose() {
    stopSync();
    super.dispose();
  }

  QChatConversation _conversationFrom(Map<String, dynamic> json) {
    final id = json['id']?.toString() ?? '';
    final group = json['kind'] == 'GROUP';
    final members = <Map<String, dynamic>>[];
    final rawMembers = json['members'];
    if (rawMembers is List) {
      for (final member in rawMembers) {
        if (member is Map) members.add(Map<String, dynamic>.from(member));
      }
    }
    final me = members
        .where((m) => m['userId']?.toString() == api?.userId)
        .firstOrNull;
    final others = members
        .where((m) => m['userId']?.toString() != api?.userId)
        .toList(growable: false);
    String nameOf(Map<String, dynamic> member) {
      final user = member['user'];
      return user is Map ? (user['nickname']?.toString() ?? '').trim() : '';
    }

    final rawTitle = (json['title']?.toString() ?? '').trim();
    final title = group
        ? (rawTitle.isNotEmpty
              ? rawTitle
              : others.map(nameOf).where((name) => name.isNotEmpty).join(', '))
        : (others.isEmpty ? 'Saved messages' : nameOf(others.first));
    final messages = <Map<String, dynamic>>[];
    final rawMessages = json['messages'];
    if (rawMessages is List) {
      for (final message in rawMessages) {
        if (message is Map) messages.add(Map<String, dynamic>.from(message));
      }
    }
    final last = messages.isEmpty ? null : messages.first;
    final readSequence = me?['readSequence'] is int
        ? me!['readSequence'] as int
        : 0;
    final lastSequence = last?['sequence'] is int
        ? last!['sequence'] as int
        : 0;
    return QChatConversation(
      id: id,
      title: title.trim().isEmpty ? 'Conversation' : title,
      preview: last == null ? '' : _previewOf(last),
      time: last == null ? '' : _clockFrom(last['createdAt']),
      unread: lastSequence > readSequence ? 1 : 0,
      muted: me?['muted'] == true,
      kind: group ? QChatConversationKind.group : QChatConversationKind.normal,
      verified: true,
    );
  }

  QChatMessage? _messageFrom(Map<String, dynamic> json) {
    final id = json['id'];
    if (id is! String) return null;
    final sender = json['sender'];
    final senderId =
        json['senderId']?.toString() ??
        (sender is Map ? sender['id']?.toString() : null);
    final kind = json['kind']?.toString() ?? 'TEXT';
    final recalled = json['recalledAt'] != null;
    final raw = (json['text']?.toString() ?? '').trim();
    final text = recalled
        ? '[Message recalled]'
        : (raw.isEmpty ? _kindLabel(kind) : raw);
    return QChatMessage(
      id: id,
      text: text,
      outgoing: senderId != null && senderId == api?.userId,
      time: _clockFrom(json['createdAt']),
      sender: sender is Map ? (sender['nickname']?.toString() ?? '') : '',
      kind: _messageKind(kind),
    );
  }

  QChatContact _contactFrom(Map<String, dynamic> json) {
    final nickname = (json['nickname']?.toString() ?? '').trim();
    final qchatId = json['qchatId']?.toString() ?? '';
    final name = nickname.isEmpty ? qchatId : nickname;
    return QChatContact(
      id: json['id']?.toString() ?? '',
      name: name.isEmpty ? 'QChat user' : name,
      avatar: '',
      wechatId: qchatId,
      region: json['region']?.toString() ?? '',
      whatsUp: json['bio']?.toString() ?? '',
      letter: _letter(name),
    );
  }

  QChatContact _friendFrom(Map<String, dynamic> row) {
    final friend = row['friend'];
    return _contactFrom(
      friend is Map ? Map<String, dynamic>.from(friend) : row,
    );
  }

  static String _letter(String value) {
    final trimmed = value.trim();
    if (trimmed.isEmpty) return '#';
    final first = trimmed.substring(0, 1).toUpperCase();
    return RegExp(r'^[A-Z]$').hasMatch(first) ? first : '#';
  }

  static String _previewOf(Map<String, dynamic> message) {
    if (message['recalledAt'] != null) return '[Message recalled]';
    final text = (message['text']?.toString() ?? '').trim();
    if (text.isNotEmpty) return text.replaceAll('\n', ' ');
    return _kindLabel(message['kind']?.toString() ?? 'TEXT');
  }

  static String _kindLabel(String kind) => switch (kind) {
    'IMAGE' => '[Photo]',
    'VIDEO' => '[Video]',
    'AUDIO' => '[Voice]',
    'FILE' => '[File]',
    'GIF' || 'STICKER' => '[Sticker]',
    'CONTACT' => '[Contact card]',
    'LOCATION' => '[Location]',
    'TRANSFER' || 'RED_PACKET' => '[Transfer]',
    _ => '[Message]',
  };

  static QChatMessageKind _messageKind(String kind) => switch (kind) {
    'IMAGE' || 'GIF' || 'STICKER' => QChatMessageKind.image,
    'VIDEO' || 'FILE' => QChatMessageKind.file,
    'AUDIO' => QChatMessageKind.voice,
    'CALL' => QChatMessageKind.call,
    _ => QChatMessageKind.text,
  };

  static String _clock(DateTime time) =>
      '${time.hour.toString().padLeft(2, '0')}:'
      '${time.minute.toString().padLeft(2, '0')}';

  static String _clockFrom(dynamic value) {
    final raw = value?.toString();
    final time = raw == null ? null : DateTime.tryParse(raw)?.toLocal();
    if (time == null) return '';
    final now = DateTime.now();
    if (time.year == now.year &&
        time.month == now.month &&
        time.day == now.day) {
      return _clock(time);
    }
    if (now.difference(time).inDays < 7) {
      return const [
        'Mon',
        'Tue',
        'Wed',
        'Thu',
        'Fri',
        'Sat',
        'Sun',
      ][time.weekday - 1];
    }
    return '${time.month}/${time.day}';
  }
}
