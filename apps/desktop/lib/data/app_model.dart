import 'dart:async';
import 'dart:convert';
import 'dart:io' show File;
import 'dart:math' show max;

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'demo_data.dart';
import 'qchat_api.dart';
import 'qchat_models.dart';
import 'qchat_socket.dart';

/// The desktop client's view state.
///
/// With no [api] the model keeps the bundled demo inbox (used by tests and
/// screenshots). With an [api] every chat, contact, message, moment and
/// favourite comes from the QChat server, the same one the mobile app talks
/// to, and a socket.io connection pushes changes in realtime.
class AppModel extends ChangeNotifier {
  AppModel({
    required QChatSettings settings,
    required this.preferences,
    List<QChatConversation>? conversations,
    this.api,
    this.socket,
  }) : conversations =
           conversations ??
           (api == null
               ? QChatDemoData.conversations()
               : <QChatConversation>[]),
       contacts = api == null ? QChatDemoData.contacts() : <QChatContact>[],
       favorites = api == null ? QChatDemoData.favorites() : <QChatFavorite>[],
       moments = api == null ? QChatDemoData.moments() : <QChatMoment>[] {
    _settings = settings;
  }

  late QChatSettings _settings;

  final SharedPreferences preferences;
  final QChatApi? api;
  final QChatSocket? socket;
  final List<QChatConversation> conversations;
  final List<QChatContact> contacts;
  final List<QChatFavorite> favorites;
  final List<QChatMoment> moments;
  final List<QChatFriendRequest> friendRequests = [];
  final List<QChatContact> blockedContacts = [];
  final List<QChatSession> sessions = [];
  final List<QChatStoreApp> storeApps = [];
  final List<QChatStickerPack> stickerPacks = [];
  final List<QChatStickerPack> stickerMarket = [];
  final List<QChatSticker> recentStickers = [];
  final List<Map<String, dynamic>> callHistory = [];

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
  bool realtimeConnected = false;
  String? authError;
  String? lastError;
  bool sessionExpired = false;

  /// Mini App store state from `/v1/store/apps`.
  bool storeLoading = false;
  String? storeError;

  /// Sticker shelf state from `/stickers`.
  bool stickersLoading = false;
  String? stickersError;

  QChatSettings get settings => _settings;

  static const _settingsKey = 'qchat.desktop.settings';
  static const _loggedInKey = 'qchat.desktop.loggedIn';

  Timer? _syncTimer;
  bool _refreshing = false;
  bool _sending = false;
  int _ticks = 0;
  int _lastFriendsRefresh = 0;
  bool _socketBound = false;

  /// Highest message sequence loaded per conversation, so polling asks for
  /// new messages only and the initial load fetches the latest page.
  final Map<String, int> _lastSequence = {};

  /// Highest sequence the desktop acknowledged to the server.
  final Map<String, int> _deliveredSequence = {};

  /// Highest sequence read by the other member, per conversation.
  final Map<String, int> _readByOthers = {};

  /// Decoded media, keyed by media id, so an image bubble loads once.
  final Map<String, Uint8List> _mediaBytes = {};

  bool get isRemote => api != null;

  /// Display fallbacks the model builds itself, in the window's language.
  /// Server-provided names always win; these only appear when a payload has
  /// no nickname, so they must not leak English into the chat list.
  String _fallback(String key) {
    final zh = settings.language.code == 'zh';
    return switch (key) {
      'user' => zh ? 'QChat 用户' : 'Người dùng QChat',
      'saved' => zh ? '收藏的消息' : 'Tin nhắn đã lưu',
      'message' => zh ? '消息' : 'Tin nhắn',
      'stickerPack' => zh ? '贴纸专辑' : 'Bộ nhãn dán',
      'conversation' => zh ? '聊天' : 'Cuộc trò chuyện',
      _ => key,
    };
  }

  String get selfName =>
      _me?.name ??
      profileName ??
      (api == null ? qchatSelfName : _fallback('user'));

  String get selfQChatId => _me?.wechatId ?? '';

  /// The signed-in account's own picture, used beside outgoing bubbles. The
  /// demo build has no server profile, so it falls back to the bundled one.
  String get selfAvatarId => _me?.avatarId ?? '';
  String get selfAvatarAsset =>
      _me?.avatar ?? (isRemote ? '' : qchatSelfAvatar);

  QChatContact? get me => _me;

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
    final visible = conversations.where((c) => !c.hidden).toList();
    if (q.isEmpty) return visible;
    return visible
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

  Uint8List? mediaBytes(String mediaId) =>
      mediaId.isEmpty ? null : _mediaBytes[mediaId];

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
            avatarId: contact.avatarId,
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

  // --------------------------------------------------------------- messaging

  void sendMessage(
    String chatId,
    String text, {
    String kind = 'TEXT',
    String mediaId = '',
    String replyToId = '',
  }) {
    final value = text.trim();
    if (value.isEmpty && mediaId.isEmpty) return;
    final index = conversations.indexWhere((c) => c.id == chatId);
    if (index < 0) return;
    final chat = conversations[index];
    final now = DateTime.now();
    final time = _clock(now);
    final client = api;
    final clientId = client == null
        ? 'local-${now.microsecondsSinceEpoch}'
        : QChatApi.newClientId();
    final reply = chat.messages.where((m) => m.id == replyToId).firstOrNull;
    final message = QChatMessage(
      id: 'local-$clientId',
      text: value,
      outgoing: true,
      time: time,
      kind: _messageKind(kind),
      clientId: clientId,
      mediaId: mediaId,
      replyToId: replyToId,
      replyText: reply?.text ?? '',
      status: client == null
          ? QChatMessageStatus.sent
          : QChatMessageStatus.sending,
      createdAt: now.toUtc().toIso8601String(),
    );
    chat.messages.add(message);
    chat.callPreview = null;
    chat.preview = _previewOfKind(kind, value);
    chat.time = time;
    selectedChatId = chatId;
    section = AppSection.chats;
    notifyListeners();
    if (client != null) {
      unawaited(_sendRemote(chat, message, clientId));
    }
  }

  /// Uploads [bytes] and sends a media message (image, video, file, voice).
  Future<String?> sendMedia({
    required String chatId,
    required Uint8List bytes,
    required String name,
    required String mime,
    required String kind,
    String text = '',
    String replyToId = '',
  }) async {
    final client = api;
    if (client == null) return 'This build is not connected to a server.';
    try {
      syncing = true;
      notifyListeners();
      final mediaId = await client.uploadMedia(
        name: name,
        mime: mime,
        bytes: bytes,
      );
      sendMessage(
        chatId,
        text.isEmpty ? name : text,
        kind: kind,
        mediaId: mediaId,
        replyToId: replyToId,
      );
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      return error.message;
    } finally {
      syncing = false;
      notifyListeners();
    }
  }

  Future<void> _sendRemote(
    QChatConversation chat,
    QChatMessage message,
    String clientId,
  ) async {
    _sending = true;
    try {
      final sent = await api!.sendMessage(
        conversationId: chat.id,
        clientId: clientId,
        text: message.text,
        kind: _kindWire(message.kind),
        mediaId: message.mediaId,
        replyToId: message.replyToId,
      );
      final sequence = sent['sequence'];
      if (sequence is int) _lastSequence[chat.id] = sequence;
      _replaceLocal(chat, clientId, sent);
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

  void _replaceLocal(
    QChatConversation chat,
    String clientId,
    Map<String, dynamic> row,
  ) {
    final index = chat.messages.indexWhere((m) => m.clientId == clientId);
    final mapped = _messageFrom(row);
    if (mapped == null) return;
    if (index >= 0) {
      chat.messages[index] = mapped;
    } else if (!chat.messages.any((m) => m.id == mapped.id)) {
      chat.messages.add(mapped);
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
      chat.messages.sort((a, b) => a.sequence.compareTo(b.sequence));
      _applyReadStatuses(chat);
      notifyListeners();
      if (highest > 0) {
        final delivered = _deliveredSequence[conversationId] ?? 0;
        if (highest > delivered) {
          _deliveredSequence[conversationId] = highest;
          unawaited(
            client
                .markDelivered(conversationId, highest)
                .catchError((Object _) {}),
          );
        }
      }
    } on QChatApiException catch (error) {
      lastError = error.message;
      if (error.isUnauthorized) {
        sessionExpired = true;
        authError = error.message;
      }
      notifyListeners();
    }
  }

  /// Searches one conversation's history on the server.
  Future<List<QChatMessage>> searchMessages(
    String conversationId,
    String query,
  ) async {
    final client = api;
    if (client == null || query.trim().isEmpty) return const [];
    try {
      final rows = await client.messages(conversationId, query: query.trim());
      return [for (final row in rows) ?_messageFrom(row)];
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
      return const [];
    }
  }

  Future<void> recallMessage(String chatId, String messageId) async {
    final client = api;
    if (client == null) return;
    try {
      await client.recallMessage(messageId);
      _markRecalled(chatId, messageId);
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> deleteMessage(String chatId, String messageId) async {
    final client = api;
    if (client == null) return;
    try {
      await client.deleteMessage(messageId);
      final chat = conversations.where((c) => c.id == chatId).firstOrNull;
      chat?.messages.removeWhere((m) => m.id == messageId);
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> forwardMessage(String messageId, String targetChatId) async {
    final client = api;
    if (client == null) return;
    final clientId = QChatApi.newClientId();
    try {
      await client.forwardMessage(
        messageId: messageId,
        conversationId: targetChatId,
        clientId: clientId,
      );
      await loadMessages(targetChatId);
      await refreshConversations();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> favoriteMessage(String messageId, bool favorite) async {
    final client = api;
    if (client == null) return;
    try {
      await client.favoriteMessage(messageId, favorite);
      for (final chat in conversations) {
        final message = chat.messages
            .where((m) => m.id == messageId)
            .firstOrNull;
        message?.favorite = favorite;
      }
      await loadFavorites();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  void _markRecalled(String chatId, String messageId) {
    final chat = conversations.where((c) => c.id == chatId).firstOrNull;
    final message = chat?.messages.where((m) => m.id == messageId).firstOrNull;
    if (message != null) {
      message.recalled = true;
      message.text = '[Message recalled]';
    }
    notifyListeners();
  }

  // ---------------------------------------------------------- conversations

  void markChatRead(String chatId) {
    final chat = conversations.where((c) => c.id == chatId).firstOrNull;
    if (chat == null) return;
    chat.unread = 0;
    final sequence = _lastSequence[chatId] ?? chat.sequence;
    if (api != null && sequence > 0) {
      unawaited(api!.markRead(chatId, sequence).catchError((Object _) {}));
      unawaited(
        api!
            .setConversationState(chatId, markedUnread: false)
            .catchError((Object _) {}),
      );
    }
    notifyListeners();
  }

  Future<void> markChatUnread(String chatId) async {
    final chat = conversations.where((c) => c.id == chatId).firstOrNull;
    if (chat == null) return;
    chat.unread = chat.unread == 0 ? 1 : chat.unread;
    notifyListeners();
    if (api != null) {
      try {
        await api!.setConversationState(chatId, markedUnread: true);
      } on QChatApiException catch (error) {
        lastError = error.message;
        notifyListeners();
      }
    }
  }

  Future<void> setChatPinned(String chatId, bool pinned) async {
    final chat = conversations.where((c) => c.id == chatId).firstOrNull;
    if (chat == null) return;
    chat.pinned = pinned;
    notifyListeners();
    if (api != null) {
      try {
        await api!.setConversationState(chatId, pinned: pinned);
        await refreshConversations();
      } on QChatApiException catch (error) {
        lastError = error.message;
        notifyListeners();
      }
    }
  }

  Future<void> setChatMuted(String chatId, bool muted) async {
    final chat = conversations.where((c) => c.id == chatId).firstOrNull;
    if (chat == null) return;
    chat.muted = muted;
    notifyListeners();
    if (api != null) {
      try {
        await api!.setConversationState(chatId, muted: muted);
      } on QChatApiException catch (error) {
        lastError = error.message;
        notifyListeners();
      }
    }
  }

  Future<void> setChatWallpaper(String chatId, String color) async {
    final chat = conversations.where((c) => c.id == chatId).firstOrNull;
    if (chat == null) return;
    chat.wallpaperColor = color;
    chat.wallpaperMediaId = '';
    notifyListeners();
    if (api != null) {
      try {
        await api!.setWallpaper(chatId, color: color);
      } on QChatApiException catch (error) {
        lastError = error.message;
        notifyListeners();
      }
    }
  }

  /// Uploads [bytes] as a conversation wallpaper and stores the media id.
  ///
  /// Mobile sets image wallpapers the same way: upload, then PATCH the
  /// conversation with `wallpaperMediaId` and no colour. Returns null on
  /// success, otherwise the error message to show.
  Future<String?> setChatWallpaperImage(
    String chatId, {
    required Uint8List bytes,
    required String name,
    required String mime,
  }) async {
    final chat = conversations.where((c) => c.id == chatId).firstOrNull;
    if (chat == null) return null;
    final client = api;
    if (client == null) return 'This build is not connected to a server.';
    try {
      syncing = true;
      notifyListeners();
      final mediaId = await client.uploadMedia(
        name: name,
        mime: mime,
        bytes: bytes,
      );
      await client.setWallpaper(chatId, mediaId: mediaId);
      chat.wallpaperMediaId = mediaId;
      chat.wallpaperColor = '';
      lastError = null;
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      return error.message;
    } finally {
      syncing = false;
      notifyListeners();
    }
  }

  Future<void> hideChat(String chatId) async {
    final chat = conversations.where((c) => c.id == chatId).firstOrNull;
    if (chat == null) return;
    chat.hidden = true;
    notifyListeners();
    if (api != null) {
      try {
        await api!.setConversationState(chatId, hidden: true);
      } on QChatApiException catch (error) {
        lastError = error.message;
        notifyListeners();
      }
    }
  }

  Future<void> deleteChat(String chatId) async {
    conversations.removeWhere((c) => c.id == chatId);
    _lastSequence.remove(chatId);
    if (selectedChatId == chatId) {
      selectedChatId = conversations.isEmpty ? '' : conversations.first.id;
    }
    notifyListeners();
    if (api != null) {
      try {
        await api!.clearHistory(chatId, hide: true);
        await refreshConversations();
      } on QChatApiException catch (error) {
        lastError = error.message;
        notifyListeners();
      }
    }
  }

  Future<String?> createGroup(String title, List<String> memberIds) async {
    final client = api;
    if (client == null) return 'This build is not connected to a server.';
    try {
      final conversation = await client.createConversation(
        memberIds: memberIds,
        title: title,
        kind: 'GROUP',
      );
      await refreshConversations();
      final id = conversation['id']?.toString();
      if (id != null && id.isNotEmpty) selectChat(id);
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
      return error.message;
    }
  }

  Future<String?> renameConversation(String chatId, String title) async {
    final client = api;
    if (client == null) return null;
    try {
      await client.renameConversation(chatId, title);
      await refreshConversations();
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
      return error.message;
    }
  }

  Future<String?> addGroupMember(String chatId, String userId) async {
    final client = api;
    if (client == null) return null;
    try {
      await client.addMember(chatId, userId);
      await loadConversation(chatId);
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
      return error.message;
    }
  }

  Future<String?> removeGroupMember(String chatId, String userId) async {
    final client = api;
    if (client == null) return null;
    try {
      await client.removeMember(chatId, userId);
      await loadConversation(chatId);
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
      return error.message;
    }
  }

  Future<void> loadConversation(String chatId) async {
    final client = api;
    if (client == null) return;
    try {
      final row = await client.conversation(chatId);
      _mergeConversation(row);
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  // ---------------------------------------------------------------- account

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
      await _bootstrapRemote();
      return null;
    } on QChatApiException catch (error) {
      authError = error.message;
      return error.message;
    } finally {
      syncing = false;
      notifyListeners();
    }
  }

  Future<String?> register({
    required String qchatId,
    required String email,
    required String nickname,
    required String password,
  }) async {
    final client = api;
    if (client == null) return 'This build is not connected to a server.';
    authError = null;
    lastError = null;
    syncing = true;
    notifyListeners();
    try {
      await client.register(
        qchatId: qchatId,
        email: email,
        nickname: nickname,
        password: password,
      );
      await _bootstrapRemote();
      return null;
    } on QChatApiException catch (error) {
      authError = error.message;
      return error.message;
    } finally {
      syncing = false;
      notifyListeners();
    }
  }

  Future<void> _bootstrapRemote() async {
    conversations.clear();
    contacts.clear();
    friendRequests.clear();
    moments.clear();
    favorites.clear();
    _lastSequence.clear();
    _deliveredSequence.clear();
    _readByOthers.clear();
    selectedChatId = '';
    selectedContactId = '';
    await refreshFromServer();
    await setLoggedIn(true);
    startSync();
  }

  /// Signs out, clears the cached account and stops polling.
  Future<void> signOut() async {
    stopSync();
    await api?.signOut();
    conversations.clear();
    contacts.clear();
    friendRequests.clear();
    blockedContacts.clear();
    sessions.clear();
    moments.clear();
    favorites.clear();
    _lastSequence.clear();
    _deliveredSequence.clear();
    _readByOthers.clear();
    _mediaBytes.clear();
    _me = null;
    selectedChatId = '';
    selectedContactId = '';
    sessionExpired = false;
    authError = null;
    lastError = null;
    realtimeConnected = false;
    await setLoggedIn(false);
    notifyListeners();
  }

  /// Pulls the profile, friends, requests and conversation list from the
  /// server.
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
      // Chats first: an inbox that fails to load hides a working account, while
      // a missing contacts endpoint must not keep the conversations empty.
      await refreshConversations();
      try {
        final friends = await client.friends();
        contacts
          ..clear()
          ..addAll(friends.map(_friendFrom));
        final requests = await client.friendRequests();
        friendRequests
          ..clear()
          ..addAll(
            requests.map(
              (row) => QChatFriendRequest(
                id: row['id']?.toString() ?? '',
                user: _contactFrom(
                  row['sender'] is Map
                      ? Map<String, dynamic>.from(row['sender'] as Map)
                      : row,
                ),
                message: row['message']?.toString() ?? '',
              ),
            ),
          );
      } on QChatApiException catch (error) {
        lastError = error.message;
      }
      await loadFavorites();
      await loadMoments();
      _lastFriendsRefresh = _ticks;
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
          ..muted = remote.muted
          ..pinned = remote.pinned
          ..hidden = remote.hidden
          ..sequence = remote.sequence
          ..wallpaperColor = remote.wallpaperColor
          ..wallpaperMediaId = remote.wallpaperMediaId
          ..callPreview = remote.callPreview;
        existing.members
          ..clear()
          ..addAll(remote.members);
        ordered.add(existing);
      }
    }
    conversations
      ..clear()
      ..addAll(ordered);
    conversations.sort((a, b) {
      if (a.pinned != b.pinned) return a.pinned ? -1 : 1;
      return b.sequence.compareTo(a.sequence);
    });
    if (selectedConversation == null && conversations.isNotEmpty) {
      selectedChatId = conversations.first.id;
    }
  }

  void _mergeConversation(Map<String, dynamic> row) {
    final remote = _conversationFrom(row);
    final existing = conversations.where((c) => c.id == remote.id).firstOrNull;
    if (existing == null) {
      conversations.add(remote);
      return;
    }
    existing
      ..title = remote.title
      ..preview = remote.preview
      ..time = remote.time
      ..unread = remote.unread
      ..muted = remote.muted
      ..pinned = remote.pinned
      ..hidden = remote.hidden
      ..sequence = remote.sequence
      ..wallpaperColor = remote.wallpaperColor
      ..wallpaperMediaId = remote.wallpaperMediaId
      ..callPreview = remote.callPreview;
    existing.members
      ..clear()
      ..addAll(remote.members);
  }

  // ---------------------------------------------------------------- moments

  Future<void> loadMoments({String? authorId}) async {
    final client = api;
    if (client == null || !client.signedIn) return;
    try {
      final rows = await client.moments(authorId: authorId);
      moments
        ..clear()
        ..addAll(rows.map(_momentFrom));
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<String?> postMoment({
    required String text,
    List<Uint8List> images = const [],
    String privacy = 'FRIENDS',
  }) async {
    final client = api;
    if (client == null) return 'This build is not connected to a server.';
    syncing = true;
    notifyListeners();
    try {
      final mediaIds = <String>[];
      for (var i = 0; i < images.length; i++) {
        mediaIds.add(
          await client.uploadMedia(
            name: 'moment-${DateTime.now().millisecondsSinceEpoch}-$i.jpg',
            mime: 'image/jpeg',
            bytes: images[i],
          ),
        );
      }
      await client.postMoment(text: text, mediaIds: mediaIds, privacy: privacy);
      await loadMoments();
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      return error.message;
    } finally {
      syncing = false;
      notifyListeners();
    }
  }

  Future<void> toggleMomentLike(QChatMoment moment) async {
    final client = api;
    if (client == null) return;
    try {
      if (moment.liked) {
        await client.unlikeMoment(moment.id);
      } else {
        await client.likeMoment(moment.id);
      }
      await loadMoments();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> deleteMoment(QChatMoment moment) async {
    final client = api;
    if (client == null) return;
    try {
      await client.deleteMoment(moment.id);
      moments.removeWhere((m) => m.id == moment.id);
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> loadFavorites() async {
    final client = api;
    if (client == null || !client.signedIn) return;
    try {
      final rows = await client.favorites();
      favorites
        ..clear()
        ..addAll(rows.map(_favoriteFrom));
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  // -------------------------------------------------------------- contacts

  Future<String?> addFriend(String userId) async {
    final client = api;
    if (client == null) return null;
    try {
      await client.sendFriendRequest(userId);
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
      return error.message;
    }
  }

  Future<void> respondFriendRequest(
    QChatFriendRequest request,
    bool accept,
  ) async {
    final client = api;
    if (client == null) return;
    try {
      await client.respondFriendRequest(request.id, accept);
      friendRequests.removeWhere((r) => r.id == request.id);
      if (accept) await refreshFromServer();
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> setContactRemark(String userId, String remark) async {
    final client = api;
    if (client == null) return;
    try {
      await client.setRemark(userId, remark);
      await refreshFromServer();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> deleteContact(String userId) async {
    final client = api;
    if (client == null) return;
    try {
      await client.deleteFriend(userId);
      contacts.removeWhere((c) => c.id == userId);
      if (selectedContactId == userId) {
        selectedContactId = contacts.isEmpty ? '' : contacts.first.id;
      }
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> blockContact(String userId) async {
    final client = api;
    if (client == null) return;
    try {
      await client.block(userId);
      await loadBlocks();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> unblockContact(String userId) async {
    final client = api;
    if (client == null) return;
    try {
      await client.unblock(userId);
      await loadBlocks();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> loadBlocks() async {
    final client = api;
    if (client == null || !client.signedIn) return;
    try {
      final rows = await client.blocks();
      blockedContacts
        ..clear()
        ..addAll(
          rows.map(
            (row) => _contactFrom(
              row['target'] is Map
                  ? Map<String, dynamic>.from(row['target'] as Map)
                  : row,
            ),
          ),
        );
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<List<QChatContact>> searchUsers(String query) async {
    final client = api;
    if (client == null || query.trim().length < 2) return const [];
    try {
      final rows = await client.searchUsers(query.trim());
      return rows.map(_contactFrom).toList(growable: false);
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
      return const [];
    }
  }

  Future<Map<String, dynamic>> globalSearch(String query) async {
    final client = api;
    if (client == null || query.trim().isEmpty) return const {};
    try {
      return await client.globalSearch(query.trim());
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
      return const {};
    }
  }

  // -------------------------------------------------------------- mini apps

  /// Published Mini Apps, loaded once per session from `/v1/store/apps`.
  Future<void> loadStoreApps({bool force = false}) async {
    final client = api;
    if (client == null || !client.signedIn) return;
    if (storeLoading || (!force && storeApps.isNotEmpty)) return;
    storeLoading = true;
    storeError = null;
    notifyListeners();
    try {
      final rows = await client.storeApps();
      storeApps
        ..clear()
        ..addAll(
          rows.map(
            (row) => QChatStoreApp(
              appId: row['appId']?.toString() ?? '',
              name: row['name']?.toString() ?? 'Mini App',
              description: row['description']?.toString() ?? '',
              category: row['category']?.toString() ?? '',
              developerName: row['developerName']?.toString() ?? '',
              version: row['version']?.toString() ?? '',
              updatedAt: row['updatedAt']?.toString() ?? '',
              iconUrl: row['iconUrl']?.toString() ?? '',
              permissions: [
                for (final value
                    in (row['permissions'] is List
                        ? row['permissions'] as List
                        : const []))
                  if (value is String) value,
              ],
            ),
          ),
        );
    } on QChatApiException catch (error) {
      storeError = error.message;
    } finally {
      storeLoading = false;
      notifyListeners();
    }
  }

  // --------------------------------------------------------------- stickers

  /// Loads the sticker shelf (owned + added packs, market, recent stickers).
  Future<void> loadStickers({bool force = false}) async {
    final client = api;
    if (client == null || !client.signedIn) return;
    if (stickersLoading || (!force && stickerPacks.isNotEmpty)) return;
    stickersLoading = true;
    stickersError = null;
    notifyListeners();
    try {
      final data = await client.stickers();
      stickerPacks
        ..clear()
        ..addAll(_packsFrom(data['packs']));
      stickerMarket
        ..clear()
        ..addAll(_packsFrom(data['market']));
      recentStickers
        ..clear()
        ..addAll(_stickersFrom(data['recent']));
    } on QChatApiException catch (error) {
      stickersError = error.message;
    } finally {
      stickersLoading = false;
      notifyListeners();
    }
  }

  /// Sends [sticker] to [chatId] as a `STICKER` message and records its use.
  void sendSticker(String chatId, QChatSticker sticker) {
    if (sticker.mediaId.isEmpty) return;
    sendMessage(
      chatId,
      sticker.label.isEmpty ? '[Sticker]' : '[${sticker.label}]',
      kind: 'STICKER',
      mediaId: sticker.mediaId,
    );
    final client = api;
    if (client == null) return;
    unawaited(
      client
          .useSticker(sticker.id)
          .catchError((Object _) {})
          .whenComplete(() => loadStickers(force: true)),
    );
  }

  /// Adds a market pack to the library, then reloads the shelf.
  Future<String?> addStickerPack(QChatStickerPack pack) async {
    final client = api;
    if (client == null) return 'This build is not connected to a server.';
    try {
      await client.addStickerPack(pack.id);
      await loadStickers(force: true);
      return null;
    } on QChatApiException catch (error) {
      stickersError = error.message;
      notifyListeners();
      return error.message;
    }
  }

  List<QChatStickerPack> _packsFrom(Object? rows) => [
    if (rows is List)
      for (final row in rows)
        if (row is Map)
          QChatStickerPack(
            id: row['id']?.toString() ?? '',
            name: row['name']?.toString() ?? _fallback('stickerPack'),
            description: row['description']?.toString() ?? '',
            coverMediaId: row['coverMediaId']?.toString() ?? '',
            mine: row['mine'] == true,
            added: row['added'] == true,
            ownerName: row['ownerName']?.toString() ?? '',
            stickers: _stickersFrom(row['stickers']),
          ),
  ];

  List<QChatSticker> _stickersFrom(Object? rows) => [
    if (rows is List)
      for (final row in rows)
        if (row is Map)
          QChatSticker(
            id: row['id']?.toString() ?? '',
            mediaId: row['mediaId']?.toString() ?? '',
            label: row['label']?.toString() ?? '',
            animated: row['animated'] == true,
            packId: row['packId']?.toString() ?? '',
            packName: row['packName']?.toString() ?? '',
          ),
  ];

  // -------------------------------------------------------------- profile

  Future<String?> updateProfile(Map<String, dynamic> patch) async {
    final client = api;
    if (client == null) return null;
    try {
      final profile = await client.updateMe(patch);
      if (profile.isNotEmpty) _me = _contactFrom(profile);
      notifyListeners();
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
      return error.message;
    }
  }

  Future<String?> updateAvatar(Uint8List bytes, String mime) async {
    final client = api;
    if (client == null) return null;
    try {
      syncing = true;
      notifyListeners();
      final mediaId = await client.uploadMedia(
        name: 'avatar-${DateTime.now().millisecondsSinceEpoch}.jpg',
        mime: mime,
        bytes: bytes,
      );
      final profile = await client.uploadAvatar(mediaId);
      if (profile.isNotEmpty) _me = _contactFrom(profile);
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      return error.message;
    } finally {
      syncing = false;
      notifyListeners();
    }
  }

  Future<String?> changePassword(
    String currentPassword,
    String password,
  ) async {
    final client = api;
    if (client == null) return null;
    try {
      await client.changePassword(
        currentPassword: currentPassword,
        password: password,
      );
      return null;
    } on QChatApiException catch (error) {
      lastError = error.message;
      return error.message;
    }
  }

  Future<void> loadSessions() async {
    final client = api;
    if (client == null || !client.signedIn) return;
    try {
      final rows = await client.sessions();
      sessions
        ..clear()
        ..addAll(
          rows.map(
            (row) => QChatSession(
              id: row['id']?.toString() ?? '',
              deviceName: row['deviceName']?.toString() ?? 'QChat',
              current: row['current'] == true,
              createdAt: _clockFrom(row['createdAt']),
            ),
          ),
        );
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  Future<void> revokeSession(String id) async {
    final client = api;
    if (client == null) return;
    try {
      await client.revokeSession(id);
      sessions.removeWhere((s) => s.id == id);
      notifyListeners();
    } on QChatApiException catch (error) {
      lastError = error.message;
      notifyListeners();
    }
  }

  // -------------------------------------------------- settings window bridge

  /// Answers a request from a Settings window. The Settings window runs in its
  /// own engine without an API session, so profile edits, password changes,
  /// device sessions and blocked contacts all funnel through the main window.
  Future<Map<String, dynamic>> settingsCall(
    String action,
    Map<String, dynamic> args,
  ) async {
    switch (action) {
      case 'profile':
        final me = _me;
        return <String, dynamic>{
          'ok': true,
          'signedIn': api?.signedIn ?? false,
          'nickname': me?.name ?? selfName,
          'qchatId': me?.wechatId ?? '',
          'region': me?.region ?? '',
          'bio': me?.whatsUp ?? '',
          'avatarId': me?.avatarId ?? '',
        };
      case 'media':
        final bytes = await loadMedia(args['id']?.toString() ?? '');
        return bytes == null
            ? const {'ok': false}
            : <String, dynamic>{'ok': true, 'base64': base64Encode(bytes)};
      case 'profile.update':
        final patch = <String, dynamic>{};
        for (final key in const ['nickname', 'bio', 'region']) {
          final value = args[key];
          if (value is String) patch[key] = value.trim();
        }
        if (patch.isEmpty) return const {'ok': true};
        final error = await updateProfile(patch);
        return error == null
            ? <String, dynamic>{'ok': true}
            : <String, dynamic>{'ok': false, 'error': error};
      case 'avatar':
        final path = args['path']?.toString() ?? '';
        if (path.isEmpty) {
          return const {'ok': false, 'error': 'No image selected.'};
        }
        try {
          final bytes = await File(path).readAsBytes();
          final error = await updateAvatar(bytes, _mimeForName(path));
          return error == null
              ? <String, dynamic>{'ok': true}
              : <String, dynamic>{'ok': false, 'error': error};
        } catch (_) {
          return const {'ok': false, 'error': 'That file could not be read.'};
        }
      case 'password':
        final current = args['current']?.toString() ?? '';
        final next = args['password']?.toString() ?? '';
        if (next.length < 6) {
          return const {
            'ok': false,
            'error': 'The new password needs at least 6 characters.',
          };
        }
        final error = await changePassword(current, next);
        return error == null
            ? <String, dynamic>{'ok': true}
            : <String, dynamic>{'ok': false, 'error': error};
      case 'sessions':
        await loadSessions();
        return <String, dynamic>{
          'ok': true,
          'sessions': [
            for (final session in sessions)
              {
                'id': session.id,
                'deviceName': session.deviceName,
                'current': session.current,
                'createdAt': session.createdAt,
              },
          ],
        };
      case 'session.revoke':
        await revokeSession(args['id']?.toString() ?? '');
        return const {'ok': true};
      case 'blocks':
        await loadBlocks();
        return <String, dynamic>{
          'ok': true,
          'blocks': [
            for (final contact in blockedContacts)
              {
                'id': contact.id,
                'name': contact.name,
                'qchatId': contact.wechatId,
              },
          ],
        };
      case 'unblock':
        await unblockContact(args['id']?.toString() ?? '');
        return const {'ok': true};
    }
    return const {'ok': false, 'error': 'Unknown request.'};
  }

  static String _mimeForName(String name) {
    final lower = name.toLowerCase();
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  }

  // ----------------------------------------------------------------- media

  Future<Uint8List?> loadMedia(String mediaId) async {
    if (mediaId.isEmpty) return null;
    final cached = _mediaBytes[mediaId];
    if (cached != null) return cached;
    final client = api;
    if (client == null) return null;
    try {
      final bytes = await client.downloadMedia(mediaId);
      _mediaBytes[mediaId] = bytes;
      return bytes;
    } on QChatApiException {
      // A missing avatar is not a banner-worthy error: the avatar widget falls
      // back to the tinted initial instead.
      return null;
    } catch (_) {
      return null;
    }
  }

  // ------------------------------------------------------------------ sync

  void startSync() {
    if (api == null || _syncTimer != null) return;
    _connectSocket();
    _syncTimer = Timer.periodic(
      const Duration(seconds: 5),
      (_) => unawaited(_tick()),
    );
    unawaited(_tick());
  }

  void stopSync() {
    _syncTimer?.cancel();
    _syncTimer = null;
    socket?.disconnect();
    realtimeConnected = false;
  }

  void _connectSocket() {
    final realtime = socket;
    final client = api;
    if (realtime == null || client == null || !client.signedIn) return;
    if (!_socketBound) {
      _socketBound = true;
      realtime.connection.listen((connected) {
        realtimeConnected = connected;
        notifyListeners();
        if (connected) unawaited(_tick());
      });
      realtime.messages.listen(_onSocketMessage);
      realtime.receipts.listen(_onSocketReceipt);
      realtime.recalls.listen((row) {
        final conversationId = row['conversationId']?.toString() ?? '';
        final id = row['id']?.toString() ?? '';
        if (conversationId.isNotEmpty && id.isNotEmpty) {
          _markRecalled(conversationId, id);
        }
      });
      realtime.conversations.listen((event) {
        if (event.deleted) {
          conversations.removeWhere((c) => c.id == event.id);
          if (selectedChatId == event.id) {
            selectedChatId = conversations.isEmpty
                ? ''
                : conversations.first.id;
          }
          notifyListeners();
        } else {
          unawaited(refreshConversations().catchError((Object _) {}));
        }
      });
    }
    realtime.connect(url: qchatRealtimeUrl, token: client.accessToken ?? '');
  }

  void _onSocketMessage(Map<String, dynamic> row) {
    final conversationId = row['conversationId']?.toString() ?? '';
    if (conversationId.isEmpty) return;
    final message = _messageFrom(row);
    if (message == null) return;
    final chat = conversations.where((c) => c.id == conversationId).firstOrNull;
    if (chat == null) {
      unawaited(refreshConversations().catchError((Object _) {}));
      return;
    }
    var added = false;
    final byClient = chat.messages
        .where((m) => (m.clientId.isNotEmpty && m.clientId == message.clientId))
        .firstOrNull;
    if (byClient != null) {
      final index = chat.messages.indexOf(byClient);
      chat.messages[index] = message;
      added = true;
    } else if (!chat.messages.any((m) => m.id == message.id)) {
      chat.messages.add(message);
      added = true;
    }
    chat.messages.sort((a, b) => a.sequence.compareTo(b.sequence));
    if (message.sequence > 0) {
      _lastSequence[conversationId] = max(
        _lastSequence[conversationId] ?? 0,
        message.sequence,
      );
    }
    if (selectedChatId == conversationId && !message.outgoing) {
      unawaited(
        api!
            .markRead(conversationId, message.sequence)
            .catchError((Object _) {}),
      );
    } else if (!message.outgoing) {
      chat.unread += 1;
    }
    chat.preview = _previewOfKind(_kindWire(message.kind), message.text);
    chat.callPreview = message.kind == QChatMessageKind.call
        ? message.call
        : null;
    chat.time = message.time;
    if (added) notifyListeners();
  }

  void _onSocketReceipt(QChatReceipt receipt) {
    if (receipt.read) {
      final current = _readByOthers[receipt.conversationId] ?? 0;
      if (receipt.sequence > current) {
        _readByOthers[receipt.conversationId] = receipt.sequence;
      }
    }
    final chat = conversations
        .where((c) => c.id == receipt.conversationId)
        .firstOrNull;
    if (chat != null) {
      _applyReadStatuses(chat);
      notifyListeners();
    }
  }

  void _applyReadStatuses(QChatConversation chat) {
    final read = _readByOthers[chat.id] ?? 0;
    for (var i = 0; i < chat.messages.length; i++) {
      final message = chat.messages[i];
      if (!message.outgoing) continue;
      if (message.status == QChatMessageStatus.failed) continue;
      if (message.status == QChatMessageStatus.sending) continue;
      final status = read > 0 && message.sequence <= read
          ? QChatMessageStatus.read
          : QChatMessageStatus.sent;
      if (message.status != status) {
        chat.messages[i] = _copyWithStatus(message, status);
      }
    }
  }

  Future<void> _tick() async {
    final client = api;
    if (client == null || !client.signedIn || _sending) return;
    try {
      await refreshConversations();
      _ticks++;
      if (_ticks - _lastFriendsRefresh >= 12) {
        final profile = await client.me();
        if (profile != null) _me = _contactFrom(profile);
        final friends = await client.friends();
        contacts
          ..clear()
          ..addAll(friends.map(_friendFrom));
        _lastFriendsRefresh = _ticks;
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

  // -------------------------------------------------------------- mapping

  QChatConversation _conversationFrom(Map<String, dynamic> json) {
    final id = json['id']?.toString() ?? '';
    final group = json['kind'] == 'GROUP';
    final members = <QChatMember>[];
    var meRead = 0;
    var mePinned = false;
    var meMuted = false;
    var meHidden = false;
    final rawMembers = json['members'];
    if (rawMembers is List) {
      for (final member in rawMembers) {
        if (member is! Map) continue;
        final userId = member['userId']?.toString() ?? '';
        final user = member['user'];
        final name = user is Map
            ? (user['nickname']?.toString() ?? '').trim()
            : '';
        members.add(
          QChatMember(
            id: userId,
            name: name.isEmpty ? _fallback('user') : name,
            role: member['role']?.toString() ?? 'MEMBER',
            avatarId: user is Map ? (user['avatarId']?.toString() ?? '') : '',
          ),
        );
        if (userId == api?.userId) {
          meRead = member['readSequence'] is int
              ? member['readSequence'] as int
              : 0;
          mePinned = member['pinned'] == true;
          meMuted = member['muted'] == true;
          meHidden = member['hidden'] == true;
        }
      }
    }
    final others = members
        .where((m) => m.id != api?.userId)
        .toList(growable: false);
    String nameOf(String userId) =>
        members.where((m) => m.id == userId).firstOrNull?.name ?? '';
    final rawTitle = (json['title']?.toString() ?? '').trim();
    final title = group
        ? (rawTitle.isNotEmpty
              ? rawTitle
              : others.map((m) => m.name).where((n) => n.isNotEmpty).join(', '))
        : (others.isEmpty ? _fallback('saved') : nameOf(others.first.id));
    final messages = <Map<String, dynamic>>[];
    final rawMessages = json['messages'];
    if (rawMessages is List) {
      for (final message in rawMessages) {
        if (message is Map) messages.add(Map<String, dynamic>.from(message));
      }
    }
    final last = messages.isEmpty ? null : messages.first;
    final lastCall = last == null || last['kind']?.toString() != 'CALL'
        ? null
        : QChatCallRecord.parse(last['text']);
    final lastSequence = last?['sequence'] is int
        ? last!['sequence'] as int
        : 0;
    final sequence = json['sequence'] is int
        ? json['sequence'] as int
        : lastSequence;
    // Direct chats borrow the other member's photo; groups use their own
    // avatar or the one stored in the announcement JSON, like mobile does.
    var avatarId = json['avatarId']?.toString() ?? '';
    if (avatarId.isEmpty) {
      final announcement = json['announcement']?.toString() ?? '';
      if (announcement.startsWith('{')) {
        try {
          final decoded = jsonDecode(announcement);
          if (decoded is Map && decoded['avatarId'] != null) {
            avatarId = decoded['avatarId'].toString();
          }
        } catch (_) {}
      }
    }
    if (avatarId.isEmpty && !group) {
      avatarId = others.isEmpty ? '' : others.first.avatarId;
    } else if (avatarId.isEmpty && group && others.length == 1) {
      avatarId = others.first.avatarId;
    }
    return QChatConversation(
      id: id,
      title: title.trim().isEmpty ? _fallback('conversation') : title,
      preview: last == null ? '' : _previewOf(last),
      time: last == null ? '' : _clockFrom(last['createdAt']),
      avatarId: avatarId,
      unread: sequence > meRead ? sequence - meRead : 0,
      muted: meMuted,
      pinned: mePinned,
      hidden: meHidden,
      sequence: sequence,
      kind: group ? QChatConversationKind.group : QChatConversationKind.normal,
      verified: true,
      members: members,
      wallpaperColor: json['wallpaperColor']?.toString() ?? '',
      wallpaperMediaId: json['wallpaperMediaId']?.toString() ?? '',
      callPreview: lastCall,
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
    final sequence = json['sequence'] is int ? json['sequence'] as int : 0;
    final outgoing = senderId != null && senderId == api?.userId;
    final replyToId = json['replyToId']?.toString() ?? '';
    return QChatMessage(
      id: id,
      text: text,
      outgoing: outgoing,
      time: _clockFrom(json['createdAt']),
      sender: sender is Map ? (sender['nickname']?.toString() ?? '') : '',
      kind: _messageKind(kind),
      clientId: json['clientId']?.toString() ?? '',
      senderId: senderId ?? '',
      sequence: sequence,
      mediaId: json['mediaId']?.toString() ?? '',
      call: kind == 'CALL' ? QChatCallRecord.parse(json['text']) : null,
      replyToId: replyToId,
      recalled: recalled,
      favorite: json['favorite'] == true,
      status: outgoing ? QChatMessageStatus.sent : QChatMessageStatus.sent,
      createdAt: json['createdAt']?.toString() ?? '',
    );
  }

  QChatContact _contactFrom(Map<String, dynamic> json) {
    final nickname = (json['nickname']?.toString() ?? '').trim();
    final qchatId = json['qchatId']?.toString() ?? '';
    final name = nickname.isEmpty ? qchatId : nickname;
    return QChatContact(
      id: json['id']?.toString() ?? '',
      name: name.isEmpty ? _fallback('user') : name,
      avatar: '',
      avatarId: json['avatarId']?.toString() ?? '',
      wechatId: qchatId,
      region: json['region']?.toString() ?? '',
      remark: json['remark']?.toString() ?? '',
      whatsUp: json['bio']?.toString() ?? '',
      letter: _letter(name),
    );
  }

  QChatContact _friendFrom(Map<String, dynamic> row) {
    final friend = row['friend'];
    final base = _contactFrom(
      friend is Map ? Map<String, dynamic>.from(friend) : row,
    );
    final remark = (row['remark']?.toString() ?? '').trim();
    if (remark.isEmpty) return base;
    return QChatContact(
      id: base.id,
      name: remark,
      avatar: base.avatar,
      avatarId: base.avatarId,
      wechatId: base.wechatId,
      region: base.region,
      remark: remark,
      whatsUp: base.whatsUp,
      source: base.source,
      addTime: base.addTime,
      letter: _letter(remark),
      verified: base.verified,
      isOfficial: base.isOfficial,
    );
  }

  QChatMoment _momentFrom(Map<String, dynamic> row) {
    final author = row['author'];
    final likes = row['likes'];
    final media = row['media'];
    final mediaIds = <String>[];
    if (media is List) {
      for (final entry in media) {
        if (entry is Map) {
          final mediaId = entry['mediaId']?.toString();
          if (mediaId != null && mediaId.isNotEmpty) mediaIds.add(mediaId);
        }
      }
    }
    final likeList = likes is List ? likes : const [];
    final liked = likeList.any(
      (like) => like is Map && like['userId']?.toString() == api?.userId,
    );
    final authorId = row['authorId']?.toString() ?? '';
    return QChatMoment(
      id: row['id']?.toString() ?? '',
      author: author is Map
          ? (author['nickname']?.toString() ?? _fallback('user'))
          : _fallback('user'),
      authorId: authorId,
      text: row['text']?.toString() ?? '',
      time: _clockFrom(row['createdAt']),
      avatar: '',
      avatarId: author is Map ? (author['avatarId']?.toString() ?? '') : '',
      mediaIds: mediaIds,
      likes: likeList.length,
      liked: liked,
      mine: authorId == api?.userId,
      privacy: row['privacy']?.toString() ?? 'FRIENDS',
    );
  }

  QChatFavorite _favoriteFrom(Map<String, dynamic> row) {
    final message = row['message'] is Map
        ? Map<String, dynamic>.from(row['message'] as Map)
        : row;
    final sender = message['sender'];
    final senderName = sender is Map
        ? (sender['nickname']?.toString() ?? '')
        : '';
    return QChatFavorite(
      title: senderName.isEmpty ? _fallback('message') : senderName,
      source: _kindLabel(message['kind']?.toString() ?? 'TEXT'),
      date: _clockFrom(message['createdAt'] ?? row['createdAt']),
      messageId: message['id']?.toString() ?? '',
      conversationId: message['conversationId']?.toString() ?? '',
      text: message['text']?.toString() ?? '',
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
    final kind = message['kind']?.toString() ?? 'TEXT';
    // Calls are drawn from the parsed record, never from their JSON payload.
    if (kind == 'CALL') return '';
    final text = (message['text']?.toString() ?? '').trim();
    if (text.isNotEmpty) return text.replaceAll('\n', ' ');
    return _kindLabel(kind);
  }

  static String _previewOfKind(String kind, String text) {
    if (kind == 'CALL') return '';
    final trimmed = text.trim();
    if (kind == 'TEXT') return trimmed.replaceAll('\n', ' ');
    if (trimmed.isNotEmpty && kind == 'FILE') return trimmed;
    return _kindLabel(kind);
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
    'CALL' => '[Call]',
    _ => '[Message]',
  };

  static QChatMessageKind _messageKind(String kind) => switch (kind) {
    'IMAGE' => QChatMessageKind.image,
    'VIDEO' => QChatMessageKind.video,
    'GIF' || 'STICKER' => QChatMessageKind.sticker,
    'FILE' => QChatMessageKind.file,
    'AUDIO' => QChatMessageKind.voice,
    'CALL' => QChatMessageKind.call,
    'TRANSFER' || 'RED_PACKET' => QChatMessageKind.money,
    _ => QChatMessageKind.text,
  };

  static String _kindWire(QChatMessageKind kind) => switch (kind) {
    QChatMessageKind.image => 'IMAGE',
    QChatMessageKind.video => 'VIDEO',
    QChatMessageKind.sticker => 'STICKER',
    QChatMessageKind.file => 'FILE',
    QChatMessageKind.voice => 'AUDIO',
    QChatMessageKind.call => 'CALL',
    QChatMessageKind.money => 'TRANSFER',
    QChatMessageKind.system => 'SYSTEM',
    QChatMessageKind.text => 'TEXT',
  };

  static QChatMessage _copyWithStatus(
    QChatMessage message,
    QChatMessageStatus status,
  ) => QChatMessage(
    id: message.id,
    text: message.text,
    outgoing: message.outgoing,
    time: message.time,
    sender: message.sender,
    kind: message.kind,
    clientId: message.clientId,
    senderId: message.senderId,
    sequence: message.sequence,
    mediaId: message.mediaId,
    call: message.call,
    replyToId: message.replyToId,
    replyText: message.replyText,
    recalled: message.recalled,
    favorite: message.favorite,
    status: status,
    createdAt: message.createdAt,
  );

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
