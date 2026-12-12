import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'demo_data.dart';
import 'qchat_models.dart';

/// The desktop client's view state and demo inbox.
///
/// The UI is deliberately independent from the network layer: every screen
/// reads this model, so replacing [QChatDemoData] with a repository is the only
/// step needed to connect a real account. Messages and settings are already
/// persisted locally, so the window behaves like a real client today.
class AppModel extends ChangeNotifier {
  AppModel({
    required QChatSettings settings,
    required this.preferences,
    List<QChatConversation>? conversations,
  }) : conversations = conversations ?? QChatDemoData.conversations(),
       contacts = QChatDemoData.contacts(),
       favorites = QChatDemoData.favorites() {
    _settings = settings;
  }

  late QChatSettings _settings;

  final SharedPreferences preferences;
  final List<QChatConversation> conversations;
  final List<QChatContact> contacts;
  final List<QChatFavorite> favorites;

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

  QChatSettings get settings => _settings;

  static const _settingsKey = 'qchat.desktop.settings';
  static const _loggedInKey = 'qchat.desktop.loggedIn';

  bool get isDark {
    if (_settings.appearance == QChatAppearance.dark) return true;
    if (_settings.appearance == QChatAppearance.light) return false;
    return PlatformDispatcher.instance.platformBrightness == Brightness.dark;
  }

  QChatConversation get selectedConversation {
    return conversations.firstWhere(
      (c) => c.id == selectedChatId,
      orElse: () => conversations.first,
    );
  }

  QChatContact get selectedContact {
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
    QChatConversation? chat;
    for (final candidate in conversations) {
      if (candidate.id == id) {
        chat = candidate;
        break;
      }
    }
    if (chat != null) {
      // Selecting a chat clears its badge in this demo client.
      if (chat.unread > 0) {
        final index = conversations.indexOf(chat);
        conversations[index] = QChatConversation(
          id: chat.id,
          title: chat.title,
          preview: chat.preview,
          time: chat.time,
          avatar: chat.avatar,
          icon: chat.icon,
          messages: chat.messages,
          verified: chat.verified,
          muted: chat.muted,
          kind: chat.kind,
        );
      }
    }
    notifyListeners();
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
    final time =
        '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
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
    notifyListeners();
  }

  Future<void> setLoggedIn(bool value) =>
      preferences.setBool(_loggedInKey, value);

  static bool loggedInFrom(SharedPreferences preferences) =>
      preferences.getBool(_loggedInKey) ?? true;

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
}
