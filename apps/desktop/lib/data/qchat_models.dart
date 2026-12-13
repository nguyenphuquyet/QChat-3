import 'dart:convert' show jsonDecode;
import 'dart:ui' show PlatformDispatcher;

import 'package:flutter/widgets.dart' show Color;

enum AppSection { chats, contacts, favorites, discover }

enum DiscoverSection { miniPrograms, moments, channels, search, game }

enum QChatAppearance { automatic, light, dark }

enum QChatLanguage { automatic, english, vietnamese, chinese }

extension QChatLanguageCode on QChatLanguage {
  /// UI language code used by `tr(context, ...)`.
  String get code => switch (this) {
    QChatLanguage.vietnamese => 'vi',
    QChatLanguage.chinese => 'zh',
    QChatLanguage.english => 'en',
    QChatLanguage.automatic =>
      switch (PlatformDispatcher.instance.locale.languageCode) {
        'zh' => 'zh',
        // The desktop client ships Vietnamese and Chinese only, so an English
        // (or any other) system locale falls back to Vietnamese instead.
        _ => 'vi',
      },
  };
}

/// The payload a finished call leaves as the text of a `CALL` message, like
/// mobile's `CallRecord`: `{callId, kind, status, duration}`.
class QChatCallRecord {
  const QChatCallRecord({
    required this.video,
    required this.status,
    required this.duration,
  });

  final bool video;

  /// `ENDED`, `MISSED`, `REJECTED`, `CANCELED`, `BUSY` or `FAILED`.
  final String status;
  final Duration duration;

  bool get missed => switch (status) {
    'MISSED' || 'REJECTED' || 'BUSY' || 'FAILED' => true,
    _ => false,
  };

  static QChatCallRecord? parse(Object? text) {
    if (text is! String || text.trim().isEmpty) return null;
    try {
      final raw = jsonDecode(text);
      if (raw is! Map) return null;
      return QChatCallRecord(
        video: raw['kind']?.toString() == 'VIDEO',
        status: (raw['status']?.toString() ?? 'ENDED').toUpperCase(),
        duration: Duration(
          seconds: ((raw['duration'] as num?)?.toInt() ?? 0)
              .clamp(0, 86400)
              .toInt(),
        ),
      );
    } on Object {
      return null;
    }
  }
}

class QChatMessage {
  QChatMessage({
    required this.id,
    required this.text,
    required this.outgoing,
    required this.time,
    this.sender = '',
    this.kind = QChatMessageKind.text,
    this.clientId = '',
    this.senderId = '',
    this.sequence = 0,
    this.mediaId = '',
    this.call,
    this.replyToId = '',
    this.replyText = '',
    this.recalled = false,
    this.favorite = false,
    this.status = QChatMessageStatus.sent,
    this.createdAt = '',
  });

  final String id;
  String text;
  final bool outgoing;
  final String time;
  final String sender;
  final QChatMessageKind kind;
  final String clientId;
  final String senderId;
  final int sequence;
  final String mediaId;

  /// Parsed payload of a `CALL` message; its raw JSON stays in [text] so it
  /// can be re-sent and searched unchanged.
  final QChatCallRecord? call;
  final String replyToId;
  final String replyText;
  bool recalled;
  bool favorite;
  QChatMessageStatus status;
  final String createdAt;
}

enum QChatMessageStatus { sending, sent, delivered, read, failed }

enum QChatMessageKind {
  text,
  system,
  image,
  file,
  voice,
  call,
  video,
  sticker,
  money,
}

class QChatMember {
  const QChatMember({
    required this.id,
    required this.name,
    this.role = 'MEMBER',
    this.avatarId = '',
  });

  final String id;
  final String name;
  final String role;
  final String avatarId;

  bool get isAdmin => role == 'OWNER' || role == 'ADMIN';
}

class QChatConversation {
  QChatConversation({
    required this.id,
    required this.title,
    required this.preview,
    required this.time,
    this.avatar = '',
    this.avatarId = '',
    this.icon = '',
    List<QChatMessage>? messages,
    this.unread = 0,
    this.verified = false,
    this.muted = false,
    this.kind = QChatConversationKind.normal,
    this.sequence = 0,
    this.pinned = false,
    this.hidden = false,
    List<QChatMember>? members,
    this.wallpaperColor = '',
    this.wallpaperMediaId = '',
    this.callPreview,
  }) : messages = messages ?? <QChatMessage>[],
       members = members ?? <QChatMember>[];

  final String id;
  String title;
  String preview;
  String time;
  final String avatar;
  final String avatarId;
  final String icon;
  final List<QChatMessage> messages;
  int unread;
  final bool verified;
  bool muted;
  final QChatConversationKind kind;
  int sequence;
  bool pinned;
  bool hidden;
  final List<QChatMember> members;
  String wallpaperColor;

  /// Image wallpaper uploaded from mobile (or from this window). It wins over
  /// [wallpaperColor] when both are set, exactly like mobile's chat screen.
  String wallpaperMediaId;

  /// When the last message is a call, [preview] stays empty and the sidebar
  /// draws a localized "Video call · Cancelled" line from this record instead
  /// of the raw JSON payload.
  QChatCallRecord? callPreview;
}

enum QChatConversationKind {
  normal,
  selfFileTransfer,
  service,
  official,
  group,
}

class QChatContact {
  const QChatContact({
    required this.id,
    required this.name,
    required this.avatar,
    required this.wechatId,
    required this.region,
    this.avatarId = '',
    this.remark = '',
    this.whatsUp = '',
    this.source = '',
    this.addTime = '',
    this.letter = '',
    this.verified = true,
    this.isOfficial = false,
  });

  final String id;
  final String name;
  final String avatar;
  final String avatarId;
  final String wechatId;
  final String region;
  final String remark;
  final String whatsUp;
  final String source;
  final String addTime;
  final String letter;
  final bool verified;
  final bool isOfficial;
}

class QChatMoment {
  const QChatMoment({
    required this.id,
    required this.author,
    required this.text,
    required this.time,
    required this.avatar,
    this.avatarId = '',
    this.images = const [],
    this.likes = 0,
    this.comments = 0,
    this.gradient = const [0xff7bdff2, 0xffb8c0ff],
    this.authorId = '',
    this.mediaIds = const [],
    this.liked = false,
    this.mine = false,
    this.privacy = 'FRIENDS',
  });

  final String id;
  final String author;
  final String text;
  final String time;
  final String avatar;
  final String avatarId;
  final List<List<int>> images;
  final int likes;
  final int comments;
  final List<int> gradient;
  final String authorId;
  final List<String> mediaIds;
  final bool liked;
  final bool mine;
  final String privacy;

  List<Color> get gradientColors =>
      gradient.map((e) => Color(e)).toList(growable: false);
}

class QChatMiniProgram {
  const QChatMiniProgram({
    required this.name,
    required this.colors,
    this.glyph = 'miniProgram',
    this.label = '',
  });

  final String name;
  final List<int> colors;
  final String glyph;
  final String label;

  List<Color> get gradientColors =>
      colors.map((e) => Color(e)).toList(growable: false);
}

/// One published Mini App from `GET /v1/store/apps`.
class QChatStoreApp {
  const QChatStoreApp({
    required this.appId,
    required this.name,
    this.description = '',
    this.category = '',
    this.developerName = '',
    this.version = '',
    this.updatedAt = '',
    this.permissions = const [],
    this.iconUrl = '',
  });

  final String appId;
  final String name;
  final String description;
  final String category;
  final String developerName;
  final String version;
  final String updatedAt;
  final List<String> permissions;
  final String iconUrl;
}

/// One sticker picture inside a pack.
class QChatSticker {
  const QChatSticker({
    required this.id,
    required this.mediaId,
    this.label = '',
    this.animated = false,
    this.packId = '',
    this.packName = '',
  });

  final String id;
  final String mediaId;
  final String label;
  final bool animated;
  final String packId;
  final String packName;
}

/// A sticker pack from `GET /stickers`, either owned, added to the library,
/// or published by someone else in the market.
class QChatStickerPack {
  const QChatStickerPack({
    required this.id,
    required this.name,
    this.description = '',
    this.coverMediaId = '',
    this.mine = false,
    this.added = false,
    this.ownerName = '',
    this.stickers = const [],
  });

  final String id;
  final String name;
  final String description;
  final String coverMediaId;
  final bool mine;
  final bool added;
  final String ownerName;
  final List<QChatSticker> stickers;

  String get label => name.isEmpty ? '?' : name.substring(0, 1);
}

class QChatFavorite {
  const QChatFavorite({
    required this.title,
    required this.source,
    required this.date,
    this.gradient = const [0xffdcecff, 0xffe8f3ff],
    this.messageId = '',
    this.conversationId = '',
    this.text = '',
  });

  final String title;
  final String source;
  final String date;
  final List<int> gradient;
  final String messageId;
  final String conversationId;
  final String text;

  List<Color> get gradientColors =>
      gradient.map((e) => Color(e)).toList(growable: false);
}

class QChatSession {
  const QChatSession({
    required this.id,
    required this.deviceName,
    this.current = false,
    this.createdAt = '',
  });

  final String id;
  final String deviceName;
  final bool current;
  final String createdAt;
}

class QChatFriendRequest {
  const QChatFriendRequest({
    required this.id,
    required this.user,
    this.message = '',
  });

  final String id;
  final QChatContact user;
  final String message;
}

class QChatGame {
  const QChatGame({
    required this.name,
    required this.tag,
    this.gradient = const [0xff69b7ff, 0xff8dd6ff],
  });

  final String name;
  final String tag;
  final List<int> gradient;

  List<Color> get gradientColors =>
      gradient.map((e) => Color(e)).toList(growable: false);
}

class QChatChannel {
  const QChatChannel({
    required this.title,
    required this.author,
    required this.views,
    this.gradient = const [0xff8ec5fc, 0xffe0c3fc],
  });

  final String title;
  final String author;
  final String views;
  final List<int> gradient;

  List<Color> get gradientColors =>
      gradient.map((e) => Color(e)).toList(growable: false);
}

class QChatSettings {
  const QChatSettings({
    this.appearance = QChatAppearance.automatic,
    this.fontStep = 2,
    this.language = QChatLanguage.automatic,
    this.translateTo = QChatLanguage.automatic,
    this.autoTranslate = false,
    this.readOnlyChatFiles = true,
    this.webSearchHistory = true,
    this.autoConvertVoice = false,
    this.openThirdPartyInBrowser = false,
    this.keepWindowOnScreenshot = true,
    this.hideWindowDuringDemo = false,
    this.autoUpdate = true,
    this.runOnBoot = false,
    this.saveChatHistory = true,
    this.downloadSizeMb = 20,
    this.autoDownloadOtherDevices = true,
    this.newMessageSound = true,
    this.callSound = true,
    this.discoverMoments = true,
    this.discoverChannels = true,
    this.discoverGame = true,
    this.onlyFriendInteractions = false,
    this.showWebSearchHistory = true,
    this.pluginEnabled = true,
  });

  final QChatAppearance appearance;
  final int fontStep;
  final QChatLanguage language;
  final QChatLanguage translateTo;
  final bool autoTranslate;
  final bool readOnlyChatFiles;
  final bool webSearchHistory;
  final bool autoConvertVoice;
  final bool openThirdPartyInBrowser;
  final bool keepWindowOnScreenshot;
  final bool hideWindowDuringDemo;
  final bool autoUpdate;
  final bool runOnBoot;
  final bool saveChatHistory;
  final int downloadSizeMb;
  final bool autoDownloadOtherDevices;
  final bool newMessageSound;
  final bool callSound;
  final bool discoverMoments;
  final bool discoverChannels;
  final bool discoverGame;
  final bool onlyFriendInteractions;
  final bool showWebSearchHistory;
  final bool pluginEnabled;

  double get fontScale => switch (fontStep) {
    0 => .86,
    1 => .93,
    2 => 1,
    3 => 1.08,
    4 => 1.15,
    5 => 1.24,
    _ => 1.32,
  };

  QChatSettings copyWith({
    QChatAppearance? appearance,
    int? fontStep,
    QChatLanguage? language,
    QChatLanguage? translateTo,
    bool? autoTranslate,
    bool? readOnlyChatFiles,
    bool? webSearchHistory,
    bool? autoConvertVoice,
    bool? openThirdPartyInBrowser,
    bool? keepWindowOnScreenshot,
    bool? hideWindowDuringDemo,
    bool? autoUpdate,
    bool? runOnBoot,
    bool? saveChatHistory,
    int? downloadSizeMb,
    bool? autoDownloadOtherDevices,
    bool? newMessageSound,
    bool? callSound,
    bool? discoverMoments,
    bool? discoverChannels,
    bool? discoverGame,
    bool? onlyFriendInteractions,
    bool? showWebSearchHistory,
    bool? pluginEnabled,
  }) => QChatSettings(
    appearance: appearance ?? this.appearance,
    fontStep: fontStep ?? this.fontStep,
    language: language ?? this.language,
    translateTo: translateTo ?? this.translateTo,
    autoTranslate: autoTranslate ?? this.autoTranslate,
    readOnlyChatFiles: readOnlyChatFiles ?? this.readOnlyChatFiles,
    webSearchHistory: webSearchHistory ?? this.webSearchHistory,
    autoConvertVoice: autoConvertVoice ?? this.autoConvertVoice,
    openThirdPartyInBrowser:
        openThirdPartyInBrowser ?? this.openThirdPartyInBrowser,
    keepWindowOnScreenshot:
        keepWindowOnScreenshot ?? this.keepWindowOnScreenshot,
    hideWindowDuringDemo: hideWindowDuringDemo ?? this.hideWindowDuringDemo,
    autoUpdate: autoUpdate ?? this.autoUpdate,
    runOnBoot: runOnBoot ?? this.runOnBoot,
    saveChatHistory: saveChatHistory ?? this.saveChatHistory,
    downloadSizeMb: downloadSizeMb ?? this.downloadSizeMb,
    autoDownloadOtherDevices:
        autoDownloadOtherDevices ?? this.autoDownloadOtherDevices,
    newMessageSound: newMessageSound ?? this.newMessageSound,
    callSound: callSound ?? this.callSound,
    discoverMoments: discoverMoments ?? this.discoverMoments,
    discoverChannels: discoverChannels ?? this.discoverChannels,
    discoverGame: discoverGame ?? this.discoverGame,
    onlyFriendInteractions:
        onlyFriendInteractions ?? this.onlyFriendInteractions,
    showWebSearchHistory: showWebSearchHistory ?? this.showWebSearchHistory,
    pluginEnabled: pluginEnabled ?? this.pluginEnabled,
  );

  Map<String, dynamic> toJson() => {
    'appearance': appearance.name,
    'fontStep': fontStep,
    'language': language.name,
    'translateTo': translateTo.name,
    'autoTranslate': autoTranslate,
    'readOnlyChatFiles': readOnlyChatFiles,
    'webSearchHistory': webSearchHistory,
    'autoConvertVoice': autoConvertVoice,
    'openThirdPartyInBrowser': openThirdPartyInBrowser,
    'keepWindowOnScreenshot': keepWindowOnScreenshot,
    'hideWindowDuringDemo': hideWindowDuringDemo,
    'autoUpdate': autoUpdate,
    'runOnBoot': runOnBoot,
    'saveChatHistory': saveChatHistory,
    'downloadSizeMb': downloadSizeMb,
    'autoDownloadOtherDevices': autoDownloadOtherDevices,
    'newMessageSound': newMessageSound,
    'callSound': callSound,
    'discoverMoments': discoverMoments,
    'discoverChannels': discoverChannels,
    'discoverGame': discoverGame,
    'onlyFriendInteractions': onlyFriendInteractions,
    'showWebSearchHistory': showWebSearchHistory,
    'pluginEnabled': pluginEnabled,
  };

  static QChatSettings fromJson(Map<String, dynamic>? json) {
    if (json == null || json.isEmpty) return const QChatSettings();
    T pick<T>(String key, T fallback) {
      final value = json[key];
      return value is T ? value : fallback;
    }

    QChatAppearance appearance = QChatAppearance.automatic;
    for (final value in QChatAppearance.values) {
      if (value.name == json['appearance']) appearance = value;
    }
    QChatLanguage language = QChatLanguage.automatic;
    for (final value in QChatLanguage.values) {
      if (value.name == json['language']) language = value;
    }
    QChatLanguage translateTo = QChatLanguage.automatic;
    for (final value in QChatLanguage.values) {
      if (value.name == json['translateTo']) translateTo = value;
    }
    return QChatSettings(
      appearance: appearance,
      fontStep: pick('fontStep', 2),
      language: language,
      translateTo: translateTo,
      autoTranslate: pick('autoTranslate', false),
      readOnlyChatFiles: pick('readOnlyChatFiles', true),
      webSearchHistory: pick('webSearchHistory', true),
      autoConvertVoice: pick('autoConvertVoice', false),
      openThirdPartyInBrowser: pick('openThirdPartyInBrowser', false),
      keepWindowOnScreenshot: pick('keepWindowOnScreenshot', true),
      hideWindowDuringDemo: pick('hideWindowDuringDemo', false),
      autoUpdate: pick('autoUpdate', true),
      runOnBoot: pick('runOnBoot', false),
      saveChatHistory: pick('saveChatHistory', true),
      downloadSizeMb: pick('downloadSizeMb', 20),
      autoDownloadOtherDevices: pick('autoDownloadOtherDevices', true),
      newMessageSound: pick('newMessageSound', true),
      callSound: pick('callSound', true),
      discoverMoments: pick('discoverMoments', true),
      discoverChannels: pick('discoverChannels', true),
      discoverGame: pick('discoverGame', true),
      onlyFriendInteractions: pick('onlyFriendInteractions', false),
      showWebSearchHistory: pick('showWebSearchHistory', true),
      pluginEnabled: pick('pluginEnabled', true),
    );
  }

  bool get isDark {
    return appearance == QChatAppearance.dark;
  }
}
