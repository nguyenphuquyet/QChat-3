import 'dart:async';
import 'dart:ui' show PlatformDispatcher;

import 'package:file_selector/file_selector.dart';
import 'package:flutter/cupertino.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../core/window/qchat_window_service.dart';
import '../../data/demo_data.dart';
import '../../data/qchat_models.dart';
import '../../core/localization/strings.dart';

class SettingsWindow extends StatefulWidget {
  const SettingsWindow({
    super.key,
    required this.settings,
    required this.userName,
    this.dark = false,
    this.initialPanel = 'account',
  });

  final QChatSettings settings;
  final String userName;
  final bool dark;
  final String initialPanel;

  @override
  State<SettingsWindow> createState() => _SettingsWindowState();
}

class _SettingsWindowState extends State<SettingsWindow> {
  late QChatSettings _settings = _onlyVietnameseOrChinese(widget.settings);
  late String _panel = widget.initialPanel;
  final _scroll = ScrollController();

  /// The desktop client ships Vietnamese and Chinese only. A settings file
  /// saved before that rule (or by an English system locale) is mapped onto
  /// Vietnamese so no window can end up in English.
  static QChatSettings _onlyVietnameseOrChinese(QChatSettings value) {
    QChatLanguage pick(QChatLanguage language) =>
        language == QChatLanguage.chinese
        ? QChatLanguage.chinese
        : language == QChatLanguage.english
        ? QChatLanguage.vietnamese
        : language;
    return value.copyWith(
      language: pick(value.language),
      translateTo: pick(value.translateTo),
    );
  }

  /// Account data answered by the main window over [QChatSettingsChannel].
  Map<String, dynamic> _profile = const {};
  bool _profileBusy = false;

  bool get _dark {
    if (_settings.appearance == QChatAppearance.dark) return true;
    if (_settings.appearance == QChatAppearance.light) return false;
    return PlatformDispatcher.instance.platformBrightness == Brightness.dark;
  }

  String get _name {
    final value = _profile['nickname']?.toString().trim() ?? '';
    return value.isEmpty ? widget.userName : value;
  }

  String get _qchatId => _profile['qchatId']?.toString() ?? '';

  String get _profileAvatarId => _profile['avatarId']?.toString() ?? '';

  @override
  void initState() {
    super.initState();
    unawaited(_loadProfile());
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _loadProfile() async {
    final profile = await QChatSettingsChannel.call('profile');
    if (!mounted) return;
    setState(() => _profile = profile);
  }

  void _update(QChatSettings value) {
    final before = _dark;
    setState(() => _settings = value);
    unawaited(QChatSettingsChannel.apply(value.toJson()));
    if (before != _dark) {
      unawaited(QChatWindowService.instance.applyTheme(_dark));
    }
  }

  @override
  Widget build(BuildContext context) {
    return QChatTheme(
      dark: _dark,
      fontScale: _settings.fontScale,
      language: _settings.language.code,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(9),
        child: ColoredBox(
          color: qchatSurface(context),
          child: Column(
            children: [
              _SettingsHeader(onClose: QChatWindowService.instance.close),
              Expanded(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _SettingsNav(
                      panel: _panel,
                      onChanged: (value) {
                        setState(() => _panel = value);
                        if (_scroll.hasClients) _scroll.jumpTo(0);
                      },
                    ),
                    Expanded(
                      child: CupertinoScrollbar(
                        controller: _scroll,
                        thumbVisibility: true,
                        child: SingleChildScrollView(
                          controller: _scroll,
                          padding: const EdgeInsets.fromLTRB(30, 20, 28, 26),
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 520),
                            child: _panelBody(),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _panelBody() => switch (_panel) {
    'general' => _general(),
    'shortcuts' => _shortcuts(),
    'notifications' => _notifications(),
    'plugin' => _plugins(),
    'about' => _about(),
    _ => _account(),
  };

  // -------------------------------------------------------------------------
  // My Account
  // -------------------------------------------------------------------------

  Widget _account() => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      _SettingsTitle(tr(context, 'Account')),
      const SizedBox(height: 12),
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Stack(
            clipBehavior: Clip.none,
            children: [
              QChatAvatar(
                size: 46,
                asset: _profileAvatarId.isEmpty ? qchatSelfAvatar : null,
                mediaId: _profileAvatarId,
                label: _name,
                radius: 5,
              ),
              Positioned(
                right: -3,
                bottom: -3,
                child: QChatPressable(
                  borderRadius: BorderRadius.circular(9),
                  onTap: _profileBusy ? null : _changeAvatar,
                  child: Container(
                    width: 18,
                    height: 18,
                    decoration: BoxDecoration(
                      color: QChatColors.green,
                      shape: BoxShape.circle,
                      border: Border.all(
                        color: qchatSurface(context),
                        width: 1.4,
                      ),
                    ),
                    child: const Center(
                      child: QChatIcon(
                        'camera',
                        size: 9,
                        color: QChatColors.white,
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  _name,
                  style: TextStyle(
                    color: qchatInk(context),
                    fontSize: 13.5,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                const SizedBox(height: 1),
                Text(
                  _qchatId.isEmpty
                      ? tr(context, 'QChat ID: —')
                      : trf(context, 'QChat ID: {id}', {'id': _qchatId}),
                  style: TextStyle(color: qchatMuted(context), fontSize: 11.5),
                ),
                if ((_profile['bio']?.toString() ?? '').isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(
                      _profile['bio'].toString(),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: qchatMuted(context),
                        fontSize: 11,
                        height: 1.4,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          QChatButton(
            text: tr(context, 'Log Out'),
            onTap: () async {
              await QChatSettingsChannel.requestLogout();
              await QChatWindowService.instance.close();
            },
          ),
        ],
      ),
      const SizedBox(height: 18),
      _SettingsSection(tr(context, 'Account Security')),
      _SettingsRow(
        label: tr(context, 'Profile'),
        subtitle: tr(context, 'Name, region and what friends see.'),
        trailing: QChatButton(
          text: tr(context, 'Edit'),
          onTap: _profileBusy ? null : _editProfile,
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Password'),
        subtitle: tr(context, 'The same password as the mobile app.'),
        trailing: QChatButton(
          text: tr(context, 'Change'),
          onTap: _profileBusy ? null : _changePassword,
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Signed-in Devices'),
        subtitle: tr(context, 'Sessions that can read this account.'),
        trailing: QChatButton(
          text: tr(context, 'Manage'),
          onTap: _profileBusy ? null : _showDevices,
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Blocked Contacts'),
        subtitle: tr(context, 'People who cannot message this account.'),
        trailing: QChatButton(
          text: tr(context, 'View'),
          onTap: _profileBusy ? null : _showBlocked,
        ),
      ),
      const SizedBox(height: 20),
      _SettingsSection(tr(context, 'Storage')),
      _SettingsRow(
        label: tr(context, 'Save chat history'),
        trailing: QChatSwitch(
          value: _settings.saveChatHistory,
          onChanged: (v) => _update(_settings.copyWith(saveChatHistory: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Manage storage'),
        trailing: QChatButton(
          text: tr(context, 'Manage'),
          onTap: () =>
              showQChatToast(context, tr(context, 'Storage manager is ready.')),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Storage location'),
        subtitle: r'C:\Users\QuyetGuic\Documents\QChat',
        subtitleMuted: true,
        trailing: QChatButton(
          text: tr(context, 'Change'),
          onTap: () => showQChatToast(
            context,
            tr(context, 'Choose a new QChat data folder.'),
          ),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Auto download file less than'),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            QChatDropdown<int>(
              value: _settings.downloadSizeMb,
              width: 72,
              height: 27,
              items: [
                QChatMenuItem(label: '5', value: 5),
                QChatMenuItem(label: '10', value: 10),
                QChatMenuItem(label: '20', value: 20),
                QChatMenuItem(label: '50', value: 50),
                QChatMenuItem(label: '100', value: 100),
              ],
              onChanged: (v) => _update(_settings.copyWith(downloadSizeMb: v)),
            ),
            const SizedBox(width: 6),
            Text(
              'MB',
              style: TextStyle(color: qchatSecondary(context), fontSize: 12),
            ),
            const SizedBox(width: 12),
            QChatSwitch(
              value: _settings.autoDownloadOtherDevices,
              onChanged: (v) =>
                  _update(_settings.copyWith(autoDownloadOtherDevices: v)),
            ),
          ],
        ),
      ),
      _SettingsRow(
        label: tr(
          context,
          'Automatically download content viewed on other devices',
        ),
        subtitle: tr(context, 'Content includes images, videos, and files.'),
        trailing: QChatSwitch(
          value: _settings.autoDownloadOtherDevices,
          onChanged: (v) =>
              _update(_settings.copyWith(autoDownloadOtherDevices: v)),
        ),
      ),
      const SizedBox(height: 12),
      Align(
        alignment: Alignment.centerRight,
        child: QChatButton(
          text: tr(context, 'Clear All Chats'),
          onTap: () async {
            final ok = await showQChatConfirm(
              context,
              title: tr(context, 'Clear All Chats'),
              message: tr(
                context,
                'This removes all local chat history from this PC. The action cannot be undone.',
              ),
              confirmLabel: tr(context, 'Clear All Chats'),
              danger: true,
            );
            if (ok) {
              await QChatSettingsChannel.requestClearChats();
              if (mounted) {
                showQChatToast(context, tr(context, 'All chats cleared'));
              }
            }
          },
        ),
      ),
    ],
  );

  // ------------------------------------------------------------ account actions

  Future<void> _changeAvatar() async {
    final file = await openFile(
      acceptedTypeGroups: [
        XTypeGroup(
          label: tr(context, 'Images'),
          extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'],
        ),
      ],
    );
    if (file == null) return;
    setState(() => _profileBusy = true);
    final result = await QChatSettingsChannel.call('avatar', {
      'path': file.path,
    });
    if (!mounted) return;
    setState(() => _profileBusy = false);
    if (result['ok'] == true) {
      await _loadProfile();
      if (mounted) {
        showQChatToast(context, tr(context, 'Profile photo updated.'));
      }
      return;
    }
    final error = result['error']?.toString() ?? '';
    showQChatToast(
      context,
      error.isEmpty ? tr(context, 'The photo could not be uploaded.') : error,
    );
  }

  Future<void> _editProfile() async {
    await showQChatDialog<void>(
      context,
      title: tr(context, 'Edit Profile'),
      width: 380,
      content: _ProfileEditor(
        nickname: _profile['nickname']?.toString() ?? _name,
        bio: _profile['bio']?.toString() ?? '',
        region: _profile['region']?.toString() ?? '',
        onSaved: _loadProfile,
      ),
      actions: [
        QChatDialogAction<String>(label: tr(context, 'Close'), value: 'close'),
      ],
    );
  }

  Future<void> _changePassword() async {
    await showQChatDialog<void>(
      context,
      title: tr(context, 'Change Password'),
      width: 360,
      content: const _PasswordChanger(),
      actions: [
        QChatDialogAction<String>(label: tr(context, 'Close'), value: 'close'),
      ],
    );
  }

  Future<void> _showDevices() async {
    await showQChatDialog<void>(
      context,
      title: tr(context, 'Signed-in Devices'),
      width: 420,
      content: const _DevicesList(),
      actions: [
        QChatDialogAction<String>(
          label: tr(context, 'Done'),
          value: 'done',
          primary: true,
        ),
      ],
    );
  }

  Future<void> _showBlocked() async {
    await showQChatDialog<void>(
      context,
      title: tr(context, 'Blocked Contacts'),
      width: 420,
      content: const _BlockedList(),
      actions: [
        QChatDialogAction<String>(
          label: tr(context, 'Done'),
          value: 'done',
          primary: true,
        ),
      ],
    );
  }

  // -------------------------------------------------------------------------
  // General
  // -------------------------------------------------------------------------

  Widget _general() => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      _SettingsTitle(tr(context, 'Interface and Display')),
      _SettingsRow(
        label: tr(context, 'Appearance'),
        trailing: QChatDropdown<QChatAppearance>(
          value: _settings.appearance,
          width: 128,
          items: [
            QChatMenuItem(
              label: tr(context, 'Automatic'),
              value: QChatAppearance.automatic,
            ),
            QChatMenuItem(
              label: tr(context, 'Light'),
              value: QChatAppearance.light,
            ),
            QChatMenuItem(
              label: tr(context, 'Dark'),
              value: QChatAppearance.dark,
            ),
          ],
          onChanged: (v) => _update(_settings.copyWith(appearance: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Font Size'),
        stack: true,
        trailing: SizedBox(
          width: 250,
          child: Column(
            children: [
              QChatSlider(
                value: _settings.fontStep / 6,
                divisions: 6,
                onChanged: (v) => _update(
                  _settings.copyWith(fontStep: (v * 6).round().clamp(0, 6)),
                ),
              ),
              const SizedBox(height: 1),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    tr(context, 'Small'),
                    style: TextStyle(color: qchatMuted(context), fontSize: 10),
                  ),
                  Text(
                    tr(context, 'Default'),
                    style: TextStyle(color: qchatMuted(context), fontSize: 10),
                  ),
                  Text(
                    tr(context, 'Large'),
                    style: TextStyle(color: qchatMuted(context), fontSize: 10),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Language'),
        trailing: QChatDropdown<QChatLanguage>(
          value: _settings.language,
          width: 128,
          items: [
            QChatMenuItem(
              label: tr(context, 'Automatic'),
              value: QChatLanguage.automatic,
            ),
            QChatMenuItem(
              label: tr(context, 'Tiếng Việt'),
              value: QChatLanguage.vietnamese,
            ),
            QChatMenuItem(
              label: tr(context, '简体中文'),
              value: QChatLanguage.chinese,
            ),
          ],
          onChanged: (v) => _update(_settings.copyWith(language: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Translate text to'),
        subtitle: tr(
          context,
          'Text in chats, web pages, and images will be translated into the selected language on QChat.',
        ),
        stack: true,
        trailing: QChatDropdown<QChatLanguage>(
          value: _settings.translateTo,
          width: 152,
          items: [
            QChatMenuItem(
              label: tr(context, 'Current language'),
              value: QChatLanguage.automatic,
            ),
            QChatMenuItem(
              label: tr(context, 'Tiếng Việt'),
              value: QChatLanguage.vietnamese,
            ),
            QChatMenuItem(
              label: tr(context, '简体中文'),
              value: QChatLanguage.chinese,
            ),
          ],
          onChanged: (v) => _update(_settings.copyWith(translateTo: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Auto translate messages received in chats'),
        subtitle: tr(
          context,
          'After enabling, all incoming chat messages will be automatically translated.',
        ),
        trailing: QChatSwitch(
          value: _settings.autoTranslate,
          onChanged: (v) => _update(_settings.copyWith(autoTranslate: v)),
        ),
      ),
      const SizedBox(height: 22),
      _SettingsSection(tr(context, 'Features')),
      _SettingsRow(
        label: tr(context, 'Open chat files in read-only mode'),
        subtitle: tr(
          context,
          'Enable to protect chat files from being modified.',
        ),
        trailing: QChatSwitch(
          value: _settings.readOnlyChatFiles,
          onChanged: (v) => _update(_settings.copyWith(readOnlyChatFiles: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Show web search history'),
        trailing: QChatSwitch(
          value: _settings.showWebSearchHistory,
          onChanged: (v) =>
              _update(_settings.copyWith(showWebSearchHistory: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Auto-convert voice messages to text'),
        trailing: QChatSwitch(
          value: _settings.autoConvertVoice,
          onChanged: (v) => _update(_settings.copyWith(autoConvertVoice: v)),
        ),
      ),
      _SettingsRow(
        label: tr(
          context,
          'Open third-party webpage using the default browser',
        ),
        stack: true,
        trailing: QChatSwitch(
          value: _settings.openThirdPartyInBrowser,
          onChanged: (v) =>
              _update(_settings.copyWith(openThirdPartyInBrowser: v)),
        ),
      ),
      _SettingsRow(
        label: tr(
          context,
          'Keep current window when clicking the screenshot button',
        ),
        stack: true,
        trailing: QChatSwitch(
          value: _settings.keepWindowOnScreenshot,
          onChanged: (v) =>
              _update(_settings.copyWith(keepWindowOnScreenshot: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Hide QChat main window during demonstration'),
        subtitle: tr(
          context,
          "When it is enabled, QChat's main window won't appear during screen sharing, screen mirroring, or screenshots via other apps.",
        ),
        stack: true,
        trailing: QChatSwitch(
          value: _settings.hideWindowDuringDemo,
          onChanged: (v) =>
              _update(_settings.copyWith(hideWindowDuringDemo: v)),
        ),
      ),
      const SizedBox(height: 22),
      _SettingsSection(tr(context, 'More')),
      _SettingsRow(
        label: tr(context, 'Auto-Update QChat'),
        trailing: QChatSwitch(
          value: _settings.autoUpdate,
          onChanged: (v) => _update(_settings.copyWith(autoUpdate: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Run QChat When PC Boots'),
        trailing: QChatSwitch(
          value: _settings.runOnBoot,
          onChanged: (v) => _update(_settings.copyWith(runOnBoot: v)),
        ),
      ),
    ],
  );

  // -------------------------------------------------------------------------
  // Shortcuts
  // -------------------------------------------------------------------------

  Widget _shortcuts() => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      _SettingsRow(
        label: tr(context, 'Send Message'),
        trailing: const _Keycap('Enter'),
      ),
      _SettingsRow(
        label: tr(context, 'Send Voice Message'),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              tr(context, 'Hold'),
              style: TextStyle(color: QChatColors.muted, fontSize: 12),
            ),
            SizedBox(width: 8),
            _Keycap('Right Alt'),
          ],
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Voice Input'),
        subtitle: tr(context, 'Press to start. Press again to end.'),
        stack: true,
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              tr(context, 'Hold'),
              style: TextStyle(color: QChatColors.muted, fontSize: 12),
            ),
            SizedBox(width: 8),
            _Keycap('Ctrl+Win'),
            SizedBox(width: 7),
            _Keycap('Ctrl+Win+Shift'),
          ],
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Screenshot'),
        trailing: const _Keycap('Alt+A'),
      ),
      _SettingsRow(
        label: tr(context, 'Lock'),
        trailing: const _Keycap('Ctrl+L'),
      ),
      _SettingsRow(
        label: tr(context, 'Show/Hide QChat Window'),
        trailing: const _Keycap('Ctrl+Alt+W'),
      ),
      _SettingsRow(
        label: tr(context, 'Visibility scope'),
        trailing: QChatDropdown<String>(
          value: 'chat',
          width: 140,
          items: [
            QChatMenuItem(
              label: tr(context, 'Chat Windows Only'),
              value: 'chat',
            ),
            QChatMenuItem(label: tr(context, 'All Windows'), value: 'all'),
          ],
          onChanged: (_) =>
              showQChatToast(context, tr(context, 'Visibility scope updated.')),
        ),
      ),
      const SizedBox(height: 16),
      Align(
        alignment: Alignment.centerRight,
        child: QChatButton(
          text: tr(context, 'Restore Defaults'),
          onTap: () => _update(const QChatSettings()),
        ),
      ),
    ],
  );

  // -------------------------------------------------------------------------
  // Notifications
  // -------------------------------------------------------------------------

  Widget _notifications() => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      _SettingsRow(
        label: tr(context, 'When QChat opens'),
        trailing: QChatDropdown<String>(
          value: 'chats',
          width: 132,
          items: [
            QChatMenuItem(label: tr(context, 'Open chats'), value: 'chats'),
            QChatMenuItem(label: tr(context, 'Open last page'), value: 'last'),
            QChatMenuItem(label: tr(context, 'Stay in tray'), value: 'tray'),
          ],
          onChanged: (_) {},
        ),
      ),
      _SettingsRow(
        label: tr(context, 'New Message Alert Sound'),
        trailing: QChatSwitch(
          value: _settings.newMessageSound,
          onChanged: (v) => _update(_settings.copyWith(newMessageSound: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Voice and Video Calls Alert Sound'),
        trailing: QChatSwitch(
          value: _settings.callSound,
          onChanged: (v) => _update(_settings.copyWith(callSound: v)),
        ),
      ),
      const SizedBox(height: 24),
      _SettingsSection(
        tr(context, 'Manage Discover'),
        description: tr(
          context,
          'After it is enabled, a flag will appear next to the feature on Discover when there is an update.',
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Moments'),
        leading: const _SettingsGlyph('moments'),
        trailing: QChatSwitch(
          value: _settings.discoverMoments,
          onChanged: (v) => _update(_settings.copyWith(discoverMoments: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Channels'),
        leading: const _SettingsGlyph('channels'),
        trailing: QChatSwitch(
          value: _settings.discoverChannels,
          onChanged: (v) => _update(_settings.copyWith(discoverChannels: v)),
        ),
      ),
      _SettingsRow(
        label: tr(context, 'Game'),
        leading: const _SettingsGlyph('game'),
        trailing: QChatSwitch(
          value: _settings.discoverGame,
          onChanged: (v) => _update(_settings.copyWith(discoverGame: v)),
        ),
      ),
      const SizedBox(height: 24),
      _SettingsSection(tr(context, 'Moments Update Notifications')),
      _SettingsRow(
        label: tr(context, 'Only notify me about interactions from friends'),
        subtitle: tr(
          context,
          "After it is enabled, you'll not receive notifications of new likes from strangers.",
        ),
        stack: true,
        trailing: QChatSwitch(
          value: _settings.onlyFriendInteractions,
          onChanged: (v) =>
              _update(_settings.copyWith(onlyFriendInteractions: v)),
        ),
      ),
    ],
  );

  // -------------------------------------------------------------------------
  // Plug-in
  // -------------------------------------------------------------------------

  Widget _plugins() => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      _SettingsTitle(tr(context, 'Plug-ins')),
      const SizedBox(height: 4),
      _PluginRow(
        icon: 'wechat',
        title: tr(context, 'QChat Assistant'),
        subtitle: tr(
          context,
          'Quick replies, chat summaries, and smart search.',
        ),
        value: _settings.pluginEnabled,
        onChanged: (v) => _update(_settings.copyWith(pluginEnabled: v)),
      ),
      _PluginRow(
        icon: 'miniProgram',
        title: tr(context, 'Mini Programs'),
        subtitle: tr(
          context,
          'Run trusted Mini Programs in a separate window.',
        ),
        value: true,
        onChanged: (_) {},
      ),
      _PluginRow(
        icon: 'transfer',
        title: tr(context, 'File Transfer'),
        subtitle: tr(context, 'Send files to yourself across phone and PC.'),
        value: true,
        onChanged: (_) {},
      ),
      _PluginRow(
        icon: 'monitor',
        title: tr(context, 'Screen Capture'),
        subtitle: tr(
          context,
          'Capture a window or region and paste it into a chat.',
        ),
        value: _settings.keepWindowOnScreenshot,
        onChanged: (v) =>
            _update(_settings.copyWith(keepWindowOnScreenshot: v)),
      ),
    ],
  );

  // -------------------------------------------------------------------------
  // About
  // -------------------------------------------------------------------------

  Widget _about() => SizedBox(
    height: 560,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _SettingsRow(
          label: tr(context, 'Version'),
          subtitle: '4.2.1.52',
          subtitleMuted: true,
          trailing: QChatButton(
            text: tr(context, 'Update'),
            onTap: () =>
                showQChatToast(context, tr(context, 'QChat is up to date.')),
          ),
        ),
        _SettingsRow(
          label: tr(context, 'QChat Help'),
          trailing: QChatButton(
            text: tr(context, 'Help'),
            onTap: () => showQChatDialog<void>(
              context,
              title: tr(context, 'QChat Help'),
              message: tr(
                context,
                'Visit the QChat help center for guides, account recovery, and privacy tools.',
              ),
              actions: [
                QChatDialogAction(
                  label: tr(context, 'Close'),
                  value: null,
                  primary: true,
                ),
              ],
            ),
          ),
        ),
        const Spacer(),
        Center(
          child: Column(
            children: [
              Wrap(
                alignment: WrapAlignment.center,
                spacing: 22,
                children: [
                  for (final label in [
                    tr(context, 'Terms of Service'),
                    tr(context, 'Privacy Policy'),
                    tr(context, 'Send Feedback'),
                  ])
                    QtLinkText(
                      text: label,
                      fontSize: 11.5,
                      onTap: () => showQChatToast(context, label),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              QtLinkText(
                text: tr(context, 'Upload Log'),
                fontSize: 11.5,
                onTap: () => showQChatToast(
                  context,
                  tr(context, 'Diagnostic log ready to upload.'),
                ),
              ),
              const SizedBox(height: 18),
              Text(
                tr(
                  context,
                  'QChat. All Rights Reserved.\nCopyright © 2026 QChat. All Rights Reserved.',
                ),
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: qchatMuted(context).withValues(alpha: .7),
                  fontSize: 10.5,
                  height: 1.55,
                ),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}

// ---------------------------------------------------------------------------
// Account dialogs
// ---------------------------------------------------------------------------

class _SettingsField extends StatelessWidget {
  const _SettingsField({
    required this.controller,
    required this.hint,
    this.obscure = false,
    this.enabled = true,
    this.onSubmitted,
  });

  final TextEditingController controller;
  final String hint;
  final bool obscure;
  final bool enabled;
  final ValueChanged<String>? onSubmitted;

  @override
  Widget build(BuildContext context) => Opacity(
    opacity: enabled ? 1 : .55,
    child: CupertinoTextField(
      controller: controller,
      enabled: enabled,
      obscureText: obscure,
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 8),
      placeholder: hint,
      style: TextStyle(color: qchatInk(context), fontSize: 12.5),
      placeholderStyle: TextStyle(color: qchatMuted(context), fontSize: 12),
      cursorColor: QChatColors.green,
      onSubmitted: onSubmitted,
      decoration: BoxDecoration(
        color: qchatFill(context),
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: qchatLine(context), width: .6),
      ),
    ),
  );
}

class _ProfileEditor extends StatefulWidget {
  const _ProfileEditor({
    required this.nickname,
    required this.bio,
    required this.region,
    required this.onSaved,
  });

  final String nickname;
  final String bio;
  final String region;
  final Future<void> Function() onSaved;

  @override
  State<_ProfileEditor> createState() => _ProfileEditorState();
}

class _ProfileEditorState extends State<_ProfileEditor> {
  late final _nickname = TextEditingController(text: widget.nickname);
  late final _bio = TextEditingController(text: widget.bio);
  late final _region = TextEditingController(text: widget.region);
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _nickname.dispose();
    _bio.dispose();
    _region.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_busy) return;
    final nickname = _nickname.text.trim();
    if (nickname.isEmpty) {
      setState(() => _error = 'Your display name cannot be empty.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final result = await QChatSettingsChannel.call('profile.update', {
      'nickname': nickname,
      'bio': _bio.text.trim(),
      'region': _region.text.trim(),
    });
    if (!mounted) return;
    if (result['ok'] != true) {
      setState(() {
        _busy = false;
        _error = result['error']?.toString().isNotEmpty == true
            ? result['error'].toString()
            : 'The profile could not be saved.';
      });
      return;
    }
    await widget.onSaved();
    if (!mounted) return;
    Navigator.of(context).pop();
    showQChatToast(context, tr(context, 'Profile updated.'));
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _ProfileLabel('Display name'),
        const SizedBox(height: 5),
        _SettingsField(
          controller: _nickname,
          hint: tr(context, 'How friends see you'),
          enabled: !_busy,
        ),
        const SizedBox(height: 10),
        _ProfileLabel(tr(context, 'About me')),
        const SizedBox(height: 5),
        _SettingsField(
          controller: _bio,
          hint: tr(context, 'A short status'),
          enabled: !_busy,
        ),
        const SizedBox(height: 10),
        _ProfileLabel(tr(context, 'Region')),
        const SizedBox(height: 5),
        _SettingsField(
          controller: _region,
          hint: tr(context, 'City or region'),
          enabled: !_busy,
        ),
        if (_error != null) ...[
          const SizedBox(height: 9),
          Text(
            tr(context, _error!),
            style: const TextStyle(color: QChatColors.red, fontSize: 11.5),
          ),
        ],
        const SizedBox(height: 14),
        Align(
          alignment: Alignment.centerRight,
          child: QChatButton(
            text: _busy ? tr(context, 'Saving…') : tr(context, 'Save'),
            primary: true,
            enabled: !_busy,
            onTap: _save,
          ),
        ),
      ],
    );
  }
}

class _ProfileLabel extends StatelessWidget {
  const _ProfileLabel(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Text(
    text,
    style: TextStyle(color: qchatSecondary(context), fontSize: 11.5),
  );
}

class _PasswordChanger extends StatefulWidget {
  const _PasswordChanger();

  @override
  State<_PasswordChanger> createState() => _PasswordChangerState();
}

class _PasswordChangerState extends State<_PasswordChanger> {
  final _current = TextEditingController();
  final _next = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_busy) return;
    if (_current.text.isEmpty) {
      setState(() => _error = 'Enter your current password.');
      return;
    }
    if (_next.text.length < 6) {
      setState(() => _error = 'Use at least 6 characters.');
      return;
    }
    if (_next.text != _confirm.text) {
      setState(() => _error = 'The new passwords do not match.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final result = await QChatSettingsChannel.call('password', {
      'current': _current.text,
      'password': _next.text,
    });
    if (!mounted) return;
    if (result['ok'] != true) {
      setState(() {
        _busy = false;
        _error = result['error']?.toString().isNotEmpty == true
            ? result['error'].toString()
            : 'The password could not be changed.';
      });
      return;
    }
    Navigator.of(context).pop();
    showQChatToast(context, tr(context, 'Password changed.'));
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _ProfileLabel('Current password'),
        const SizedBox(height: 5),
        _SettingsField(
          controller: _current,
          hint: tr(context, 'Current password'),
          obscure: true,
          enabled: !_busy,
        ),
        const SizedBox(height: 10),
        _ProfileLabel('New password'),
        const SizedBox(height: 5),
        _SettingsField(
          controller: _next,
          hint: tr(context, 'At least 6 characters'),
          obscure: true,
          enabled: !_busy,
        ),
        const SizedBox(height: 10),
        _ProfileLabel('Repeat the new password'),
        const SizedBox(height: 5),
        _SettingsField(
          controller: _confirm,
          hint: tr(context, 'Repeat the new password'),
          obscure: true,
          enabled: !_busy,
          onSubmitted: (_) => _save(),
        ),
        if (_error != null) ...[
          const SizedBox(height: 9),
          Text(
            tr(context, _error!),
            style: const TextStyle(color: QChatColors.red, fontSize: 11.5),
          ),
        ],
        const SizedBox(height: 14),
        Align(
          alignment: Alignment.centerRight,
          child: QChatButton(
            text: _busy
                ? tr(context, 'Saving…')
                : tr(context, 'Change Password'),
            primary: true,
            enabled: !_busy,
            onTap: _save,
          ),
        ),
      ],
    );
  }
}

class _DevicesList extends StatefulWidget {
  const _DevicesList();

  @override
  State<_DevicesList> createState() => _DevicesListState();
}

class _DevicesListState extends State<_DevicesList> {
  List<Map<String, dynamic>> _rows = const [];
  bool _busy = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final result = await QChatSettingsChannel.call('sessions');
    if (!mounted) return;
    final rows = result['sessions'];
    setState(() {
      _busy = false;
      _rows = rows is List
          ? [
              for (final row in rows)
                if (row is Map) Map<String, dynamic>.from(row),
            ]
          : const [];
      if (result['ok'] != true) {
        _error = 'Signed-in devices need the main QChat window.';
      }
    });
  }

  Future<void> _revoke(Map<String, dynamic> row) async {
    await QChatSettingsChannel.call('session.revoke', {
      'id': row['id']?.toString() ?? '',
    });
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    if (_busy) {
      return const SizedBox(
        height: 120,
        child: Center(child: QChatSpinner(size: 18)),
      );
    }
    if (_rows.isEmpty) {
      return Text(
        tr(context, _error ?? 'No other devices are signed in.'),
        style: TextStyle(color: qchatMuted(context), fontSize: 12.5),
      );
    }
    return SizedBox(
      height: 260,
      child: ListView.builder(
        padding: EdgeInsets.zero,
        itemCount: _rows.length,
        itemBuilder: (context, index) {
          final row = _rows[index];
          final current = row['current'] == true;
          return Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              children: [
                QChatAvatar(
                  size: 32,
                  label: row['deviceName']?.toString() ?? 'QChat',
                  radius: 4,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        row['deviceName']?.toString() ?? 'QChat',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: qchatInk(context),
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                      Text(
                        current
                            ? tr(context, 'This device')
                            : trf(context, 'Signed in {date}', {
                                'date': row['createdAt']?.toString() ?? '',
                              }),
                        style: TextStyle(
                          color: qchatMuted(context),
                          fontSize: 10.5,
                        ),
                      ),
                    ],
                  ),
                ),
                if (!current)
                  QChatButton(
                    text: tr(context, 'Sign Out'),
                    height: 26,
                    width: 70,
                    padding: EdgeInsets.zero,
                    onTap: () => _revoke(row),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _BlockedList extends StatefulWidget {
  const _BlockedList();

  @override
  State<_BlockedList> createState() => _BlockedListState();
}

class _BlockedListState extends State<_BlockedList> {
  List<Map<String, dynamic>> _rows = const [];
  bool _busy = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final result = await QChatSettingsChannel.call('blocks');
    if (!mounted) return;
    final rows = result['blocks'];
    setState(() {
      _busy = false;
      _rows = rows is List
          ? [
              for (final row in rows)
                if (row is Map) Map<String, dynamic>.from(row),
            ]
          : const [];
      if (result['ok'] != true) {
        _error = 'Blocked contacts need the main QChat window.';
      }
    });
  }

  Future<void> _unblock(Map<String, dynamic> row) async {
    await QChatSettingsChannel.call('unblock', {
      'id': row['id']?.toString() ?? '',
    });
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    if (_busy) {
      return const SizedBox(
        height: 120,
        child: Center(child: QChatSpinner(size: 18)),
      );
    }
    if (_rows.isEmpty) {
      return Text(
        tr(context, _error ?? 'Nobody is blocked.'),
        style: TextStyle(color: qchatMuted(context), fontSize: 12.5),
      );
    }
    return SizedBox(
      height: 260,
      child: ListView.builder(
        padding: EdgeInsets.zero,
        itemCount: _rows.length,
        itemBuilder: (context, index) {
          final row = _rows[index];
          final name = row['name']?.toString() ?? tr(context, 'Contact');
          return Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              children: [
                QChatAvatar(size: 32, label: name, radius: 4),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: qchatInk(context),
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                      if ((row['qchatId']?.toString() ?? '').isNotEmpty)
                        Text(
                          trf(context, 'QChat ID: {id}', {
                            'id': row['qchatId'],
                          }),
                          style: TextStyle(
                            color: qchatMuted(context),
                            fontSize: 10.5,
                          ),
                        ),
                    ],
                  ),
                ),
                QChatButton(
                  text: tr(context, 'Unblock'),
                  height: 26,
                  width: 74,
                  padding: EdgeInsets.zero,
                  onTap: () => _unblock(row),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Shared settings widgets
// ---------------------------------------------------------------------------

class _SettingsNav extends StatelessWidget {
  const _SettingsNav({required this.panel, required this.onChanged});
  final String panel;
  final ValueChanged<String> onChanged;

  static const _items = [
    ('account', 'My Account', 'user'),
    ('general', 'General', 'settings'),
    ('shortcuts', 'Shortcuts', 'keyboard'),
    ('notifications', 'Notifications', 'bell'),
    ('plugin', 'Plug-in', 'plugin'),
    ('about', 'About', 'info'),
  ];

  @override
  Widget build(BuildContext context) => Container(
    width: 198,
    decoration: BoxDecoration(
      color: qchatDark(context)
          ? const Color(0xff1f1f1f)
          : const Color(0xfff6f6f6),
      border: Border(
        right: BorderSide(
          color: qchatLine(context).withValues(alpha: .7),
          width: .6,
        ),
      ),
    ),
    padding: const EdgeInsets.only(top: 8),
    child: Column(
      children: [
        for (final item in _items)
          _SettingsNavItem(
            icon: item.$3,
            label: tr(context, item.$2),
            selected: panel == item.$1,
            onTap: () => onChanged(item.$1),
          ),
        const Spacer(),
      ],
    ),
  );
}

/// Window header: title, drag handle and the close button. The settings window
/// is a native window without a system caption (`TitleBarStyle.hidden`), so
/// without this bar it had nothing at the top to identify or move it.
class _SettingsHeader extends StatelessWidget {
  const _SettingsHeader({required this.onClose});

  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) => Container(
    height: 46,
    padding: const EdgeInsets.only(left: 20, right: 8),
    decoration: BoxDecoration(
      border: Border(
        bottom: BorderSide(
          color: qchatLine(context).withValues(alpha: .7),
          width: .6,
        ),
      ),
    ),
    child: Row(
      children: [
        Expanded(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onPanStart: (_) => QChatWindowService.instance.startDragging(),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Text(
                tr(context, 'Settings'),
                style: TextStyle(
                  color: qchatInk(context),
                  fontSize: 13.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
        ),
        QChatIconButton(icon: 'close', iconSize: 16, size: 30, onTap: onClose),
      ],
    ),
  );
}

class _SettingsNavItem extends StatefulWidget {
  const _SettingsNavItem({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_SettingsNavItem> createState() => _SettingsNavItemState();
}

class _SettingsNavItemState extends State<_SettingsNavItem> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final selected = widget.selected;
    final tint = qchatHover(context);
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: widget.onTap,
        behavior: HitTestBehavior.opaque,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 90),
          height: 42,
          color: selected
              ? QChatColors.green
              : (_hover ? tint : tint.withValues(alpha: 0)),
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Row(
            children: [
              QChatIcon(
                widget.icon,
                size: 17,
                color: selected ? QChatColors.white : qchatSecondary(context),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  widget.label,
                  style: TextStyle(
                    color: selected ? QChatColors.white : qchatInk(context),
                    fontSize: 13.5,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SettingsTitle extends StatelessWidget {
  const _SettingsTitle(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Text(
    text,
    style: TextStyle(
      color: qchatInk(context),
      fontSize: 13.5,
      fontWeight: FontWeight.w500,
    ),
  );
}

class _SettingsSection extends StatelessWidget {
  const _SettingsSection(this.title, {this.description});
  final String title;
  final String? description;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 4),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 13.5,
            fontWeight: FontWeight.w500,
          ),
        ),
        if (description != null) ...[
          const SizedBox(height: 3),
          Text(
            description!,
            style: TextStyle(
              color: qchatMuted(context),
              fontSize: 11,
              height: 1.45,
            ),
          ),
        ],
      ],
    ),
  );
}

class _SettingsRow extends StatelessWidget {
  const _SettingsRow({
    required this.label,
    this.subtitle,
    this.trailing,
    this.leading,
    this.stack = false,
    this.subtitleMuted = false,
  });

  final String label;
  final String? subtitle;
  final Widget? trailing;
  final Widget? leading;
  final bool stack;
  final bool subtitleMuted;

  @override
  Widget build(BuildContext context) {
    final content = Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: stack
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    if (leading != null) ...[
                      leading!,
                      const SizedBox(width: 9),
                    ],
                    Expanded(child: _label(context)),
                    ?trailing,
                  ],
                ),
                if (subtitle != null)
                  Padding(
                    padding: EdgeInsets.only(
                      left: leading == null ? 0 : 26,
                      top: 3,
                      right: trailing == null ? 0 : 120,
                    ),
                    child: _subtitle(context),
                  ),
              ],
            )
          : Row(
              children: [
                if (leading != null) ...[leading!, const SizedBox(width: 9)],
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _label(context),
                      if (subtitle != null) ...[
                        const SizedBox(height: 2),
                        _subtitle(context),
                      ],
                    ],
                  ),
                ),
                if (trailing != null) ...[const SizedBox(width: 12), trailing!],
              ],
            ),
    );
    return content;
  }

  Widget _label(BuildContext context) => Text(
    label,
    style: TextStyle(color: qchatInk(context), fontSize: 12.5, height: 1.45),
  );

  Widget _subtitle(BuildContext context) => Text(
    subtitle!,
    style: TextStyle(
      color: subtitleMuted ? qchatMuted(context) : qchatMuted(context),
      fontSize: 10.5,
      height: 1.45,
    ),
  );
}

class _SettingsGlyph extends StatelessWidget {
  const _SettingsGlyph(this.kind);
  final String kind;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 17,
    height: 17,
    child: QChatIcon(
      switch (kind) {
        'moments' => 'camera',
        'channels' => 'play',
        'game' => 'game',
        _ => 'grid',
      },
      size: 16,
      color: qchatSecondary(context),
    ),
  );
}

class _PluginRow extends StatelessWidget {
  const _PluginRow({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.value,
    required this.onChanged,
  });

  final String icon;
  final String title;
  final String subtitle;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Row(
      children: [
        WeChatSquareIcon(
          size: 36,
          kind: switch (icon) {
            'transfer' => 'transfer',
            'miniProgram' => 'miniProgram',
            'monitor' => 'service',
            _ => 'wechat',
          },
        ),
        const SizedBox(width: 11),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(color: qchatInk(context), fontSize: 13),
              ),
              const SizedBox(height: 2),
              Text(
                subtitle,
                style: TextStyle(
                  color: qchatMuted(context),
                  fontSize: 10.5,
                  height: 1.4,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(width: 12),
        QChatSwitch(value: value, onChanged: onChanged),
      ],
    ),
  );
}

class _Keycap extends StatelessWidget {
  const _Keycap(this.label);
  final String label;

  @override
  Widget build(BuildContext context) => Container(
    height: 24,
    padding: const EdgeInsets.symmetric(horizontal: 8),
    margin: const EdgeInsets.only(left: 5),
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: qchatDark(context)
          ? const Color(0xff2c2c2c)
          : const Color(0xfff2f2f2),
      borderRadius: BorderRadius.circular(4),
      border: Border.all(
        color: qchatLine(context).withValues(alpha: .9),
        width: .6,
      ),
    ),
    child: Text(
      label,
      style: TextStyle(color: qchatSecondary(context), fontSize: 11.5),
    ),
  );
}
