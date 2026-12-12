import 'dart:async';
import 'dart:ui' show PlatformDispatcher;

import 'package:flutter/cupertino.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../core/window/qchat_window_service.dart';
import '../../data/demo_data.dart';
import '../../data/qchat_models.dart';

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
  late QChatSettings _settings = widget.settings;
  late String _panel = widget.initialPanel;
  final _scroll = ScrollController();

  bool get _dark {
    if (_settings.appearance == QChatAppearance.dark) return true;
    if (_settings.appearance == QChatAppearance.light) return false;
    return PlatformDispatcher.instance.platformBrightness == Brightness.dark;
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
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
      child: ClipRRect(
        borderRadius: BorderRadius.circular(9),
        child: ColoredBox(
          color: qchatSurface(context),
          child: Stack(
            children: [
              Row(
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
                    child: Stack(
                      children: [
                        CupertinoScrollbar(
                          controller: _scroll,
                          thumbVisibility: true,
                          child: SingleChildScrollView(
                            controller: _scroll,
                            padding: const EdgeInsets.fromLTRB(32, 48, 30, 26),
                            child: ConstrainedBox(
                              constraints: const BoxConstraints(maxWidth: 520),
                              child: _panelBody(),
                            ),
                          ),
                        ),
                        Positioned(
                          right: 14,
                          top: 12,
                          child: QChatIconButton(
                            icon: 'close',
                            tooltip: 'Close',
                            iconSize: 17,
                            onTap: QChatWindowService.instance.close,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              Positioned(
                left: 0,
                top: 0,
                right: 52,
                height: 34,
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onPanStart: (_) =>
                      QChatWindowService.instance.startDragging(),
                  child: const SizedBox.expand(),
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
      const _SettingsTitle('Account'),
      const SizedBox(height: 12),
      Row(
        children: [
          QChatAvatar(
            size: 36,
            asset: qchatSelfAvatar,
            label: widget.userName,
            radius: 4,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  widget.userName,
                  style: TextStyle(
                    color: qchatInk(context),
                    fontSize: 13.5,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                Text(
                  'quyetguic',
                  style: TextStyle(color: qchatMuted(context), fontSize: 11.5),
                ),
              ],
            ),
          ),
          QChatButton(
            text: 'Log Out',
            onTap: () async {
              await QChatSettingsChannel.requestLogout();
              await QChatWindowService.instance.close();
            },
          ),
        ],
      ),
      const SizedBox(height: 16),
      _SettingsRow(
        label: 'Save chat history',
        trailing: QChatSwitch(
          value: _settings.saveChatHistory,
          onChanged: (v) => _update(_settings.copyWith(saveChatHistory: v)),
        ),
      ),
      const SizedBox(height: 22),
      const _SettingsSection('Storage'),
      _SettingsRow(
        label: 'Manage storage',
        trailing: QChatButton(
          text: 'Manage',
          onTap: () => showQChatToast(context, 'Storage manager is ready.'),
        ),
      ),
      _SettingsRow(
        label: 'Storage location',
        subtitle: r'C:\Users\QuyetGuic\Documents\QChat',
        subtitleMuted: true,
        trailing: QChatButton(
          text: 'Change',
          onTap: () =>
              showQChatToast(context, 'Choose a new QChat data folder.'),
        ),
      ),
      _SettingsRow(
        label: 'Auto download file less than',
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            QChatDropdown<int>(
              value: _settings.downloadSizeMb,
              width: 72,
              height: 27,
              items: const [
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
        label: 'Automatically download content viewed on other devices',
        subtitle: 'Content includes images, videos, and files.',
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
          text: 'Clear All Chats',
          onTap: () async {
            final ok = await showQChatConfirm(
              context,
              title: 'Clear All Chats',
              message:
                  'This removes all local chat history from this PC. The action '
                  'cannot be undone.',
              confirmLabel: 'Clear All Chats',
              danger: true,
            );
            if (ok) {
              await QChatSettingsChannel.requestClearChats();
              if (mounted) showQChatToast(context, 'All chats cleared');
            }
          },
        ),
      ),
    ],
  );

  // -------------------------------------------------------------------------
  // General
  // -------------------------------------------------------------------------

  Widget _general() => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      const _SettingsTitle('Interface and Display'),
      _SettingsRow(
        label: 'Appearance',
        trailing: QChatDropdown<QChatAppearance>(
          value: _settings.appearance,
          width: 128,
          items: const [
            QChatMenuItem(label: 'Automatic', value: QChatAppearance.automatic),
            QChatMenuItem(label: 'Light', value: QChatAppearance.light),
            QChatMenuItem(label: 'Dark', value: QChatAppearance.dark),
          ],
          onChanged: (v) => _update(_settings.copyWith(appearance: v)),
        ),
      ),
      _SettingsRow(
        label: 'Font Size',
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
                    'Small',
                    style: TextStyle(color: qchatMuted(context), fontSize: 10),
                  ),
                  Text(
                    'Default',
                    style: TextStyle(color: qchatMuted(context), fontSize: 10),
                  ),
                  Text(
                    'Large',
                    style: TextStyle(color: qchatMuted(context), fontSize: 10),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
      _SettingsRow(
        label: 'Language',
        trailing: QChatDropdown<QChatLanguage>(
          value: _settings.language,
          width: 128,
          items: const [
            QChatMenuItem(label: 'Automatic', value: QChatLanguage.automatic),
            QChatMenuItem(label: 'English', value: QChatLanguage.english),
            QChatMenuItem(label: 'Tiếng Việt', value: QChatLanguage.vietnamese),
            QChatMenuItem(label: '简体中文', value: QChatLanguage.chinese),
          ],
          onChanged: (v) => _update(_settings.copyWith(language: v)),
        ),
      ),
      _SettingsRow(
        label: 'Translate text to',
        subtitle:
            'Text in chats, web pages, and images will be translated into the '
            'selected language on QChat.',
        stack: true,
        trailing: QChatDropdown<QChatLanguage>(
          value: _settings.translateTo,
          width: 152,
          items: const [
            QChatMenuItem(
              label: 'Current langua...',
              value: QChatLanguage.automatic,
            ),
            QChatMenuItem(label: 'English', value: QChatLanguage.english),
            QChatMenuItem(label: 'Tiếng Việt', value: QChatLanguage.vietnamese),
            QChatMenuItem(label: '简体中文', value: QChatLanguage.chinese),
          ],
          onChanged: (v) => _update(_settings.copyWith(translateTo: v)),
        ),
      ),
      _SettingsRow(
        label: 'Auto translate messages received in chats',
        subtitle:
            'After enabling, all incoming chat messages will be automatically '
            'translated.',
        trailing: QChatSwitch(
          value: _settings.autoTranslate,
          onChanged: (v) => _update(_settings.copyWith(autoTranslate: v)),
        ),
      ),
      const SizedBox(height: 22),
      const _SettingsSection('Features'),
      _SettingsRow(
        label: 'Open chat files in read-only mode',
        subtitle: 'Enable to protect chat files from being modified.',
        trailing: QChatSwitch(
          value: _settings.readOnlyChatFiles,
          onChanged: (v) => _update(_settings.copyWith(readOnlyChatFiles: v)),
        ),
      ),
      _SettingsRow(
        label: 'Show web search history',
        trailing: QChatSwitch(
          value: _settings.showWebSearchHistory,
          onChanged: (v) =>
              _update(_settings.copyWith(showWebSearchHistory: v)),
        ),
      ),
      _SettingsRow(
        label: 'Auto-convert voice messages to text',
        trailing: QChatSwitch(
          value: _settings.autoConvertVoice,
          onChanged: (v) => _update(_settings.copyWith(autoConvertVoice: v)),
        ),
      ),
      _SettingsRow(
        label: 'Open third-party webpage using the default browser',
        stack: true,
        trailing: QChatSwitch(
          value: _settings.openThirdPartyInBrowser,
          onChanged: (v) =>
              _update(_settings.copyWith(openThirdPartyInBrowser: v)),
        ),
      ),
      _SettingsRow(
        label: 'Keep current window when clicking the screenshot button',
        stack: true,
        trailing: QChatSwitch(
          value: _settings.keepWindowOnScreenshot,
          onChanged: (v) =>
              _update(_settings.copyWith(keepWindowOnScreenshot: v)),
        ),
      ),
      _SettingsRow(
        label: 'Hide QChat main window during demonstration',
        subtitle:
            "When it is enabled, QChat's main window won't appear during screen "
            'sharing, screen mirroring, or screenshots via other apps.',
        stack: true,
        trailing: QChatSwitch(
          value: _settings.hideWindowDuringDemo,
          onChanged: (v) =>
              _update(_settings.copyWith(hideWindowDuringDemo: v)),
        ),
      ),
      const SizedBox(height: 22),
      const _SettingsSection('More'),
      _SettingsRow(
        label: 'Auto-Update QChat',
        trailing: QChatSwitch(
          value: _settings.autoUpdate,
          onChanged: (v) => _update(_settings.copyWith(autoUpdate: v)),
        ),
      ),
      _SettingsRow(
        label: 'Run QChat When PC Boots',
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
      _SettingsRow(label: 'Send Message', trailing: const _Keycap('Enter')),
      _SettingsRow(
        label: 'Send Voice Message',
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: const [
            Text(
              'Hold',
              style: TextStyle(color: QChatColors.muted, fontSize: 12),
            ),
            SizedBox(width: 8),
            _Keycap('Right Alt'),
          ],
        ),
      ),
      _SettingsRow(
        label: 'Voice Input',
        subtitle: 'Press to start. Press again to end.',
        stack: true,
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: const [
            Text(
              'Hold',
              style: TextStyle(color: QChatColors.muted, fontSize: 12),
            ),
            SizedBox(width: 8),
            _Keycap('Ctrl+Win'),
            SizedBox(width: 7),
            _Keycap('Ctrl+Win+Shift'),
          ],
        ),
      ),
      _SettingsRow(label: 'Screenshot', trailing: const _Keycap('Alt+A')),
      _SettingsRow(label: 'Lock', trailing: const _Keycap('Ctrl+L')),
      _SettingsRow(
        label: 'Show/Hide QChat Window',
        trailing: const _Keycap('Ctrl+Alt+W'),
      ),
      _SettingsRow(
        label: 'Visibility scope',
        trailing: QChatDropdown<String>(
          value: 'chat',
          width: 140,
          items: const [
            QChatMenuItem(label: 'Chat Windows Only', value: 'chat'),
            QChatMenuItem(label: 'All Windows', value: 'all'),
          ],
          onChanged: (_) =>
              showQChatToast(context, 'Visibility scope updated.'),
        ),
      ),
      const SizedBox(height: 16),
      Align(
        alignment: Alignment.centerRight,
        child: QChatButton(
          text: 'Restore Defaults',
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
        label: 'When QChat opens',
        trailing: QChatDropdown<String>(
          value: 'chats',
          width: 132,
          items: const [
            QChatMenuItem(label: 'Open chats', value: 'chats'),
            QChatMenuItem(label: 'Open last page', value: 'last'),
            QChatMenuItem(label: 'Stay in tray', value: 'tray'),
          ],
          onChanged: (_) {},
        ),
      ),
      _SettingsRow(
        label: 'New Message Alert Sound',
        trailing: QChatSwitch(
          value: _settings.newMessageSound,
          onChanged: (v) => _update(_settings.copyWith(newMessageSound: v)),
        ),
      ),
      _SettingsRow(
        label: 'Voice and Video Calls Alert Sound',
        trailing: QChatSwitch(
          value: _settings.callSound,
          onChanged: (v) => _update(_settings.copyWith(callSound: v)),
        ),
      ),
      const SizedBox(height: 24),
      const _SettingsSection(
        'Manage Discover',
        description:
            'After it is enabled, a flag will appear next to the feature on '
            'Discover when there is an update.',
      ),
      _SettingsRow(
        label: 'Moments',
        leading: const _SettingsGlyph('moments'),
        trailing: QChatSwitch(
          value: _settings.discoverMoments,
          onChanged: (v) => _update(_settings.copyWith(discoverMoments: v)),
        ),
      ),
      _SettingsRow(
        label: 'Channels',
        leading: const _SettingsGlyph('channels'),
        trailing: QChatSwitch(
          value: _settings.discoverChannels,
          onChanged: (v) => _update(_settings.copyWith(discoverChannels: v)),
        ),
      ),
      _SettingsRow(
        label: 'Game',
        leading: const _SettingsGlyph('game'),
        trailing: QChatSwitch(
          value: _settings.discoverGame,
          onChanged: (v) => _update(_settings.copyWith(discoverGame: v)),
        ),
      ),
      const SizedBox(height: 24),
      const _SettingsSection('Moments Update Notifications'),
      _SettingsRow(
        label: 'Only notify me about interactions from friends',
        subtitle:
            "After it is enabled, you'll not receive notifications of new likes "
            'from strangers.',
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
      const _SettingsTitle('Plug-ins'),
      const SizedBox(height: 4),
      _PluginRow(
        icon: 'wechat',
        title: 'QChat Assistant',
        subtitle: 'Quick replies, chat summaries, and smart search.',
        value: _settings.pluginEnabled,
        onChanged: (v) => _update(_settings.copyWith(pluginEnabled: v)),
      ),
      _PluginRow(
        icon: 'miniProgram',
        title: 'Mini Programs',
        subtitle: 'Run trusted Mini Programs in a separate window.',
        value: true,
        onChanged: (_) {},
      ),
      _PluginRow(
        icon: 'transfer',
        title: 'File Transfer',
        subtitle: 'Send files to yourself across phone and PC.',
        value: true,
        onChanged: (_) {},
      ),
      _PluginRow(
        icon: 'monitor',
        title: 'Screen Capture',
        subtitle: 'Capture a window or region and paste it into a chat.',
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
          label: 'Version',
          subtitle: '4.2.1.52',
          subtitleMuted: true,
          trailing: QChatButton(
            text: 'Update',
            onTap: () => showQChatToast(context, 'QChat is up to date.'),
          ),
        ),
        _SettingsRow(
          label: 'QChat Help',
          trailing: QChatButton(
            text: 'Help',
            onTap: () => showQChatDialog<void>(
              context,
              title: 'QChat Help',
              message:
                  'Visit the QChat help center for guides, account recovery, '
                  'and privacy tools.',
              actions: const [
                QChatDialogAction(label: 'Close', value: null, primary: true),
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
                    'Terms of Service',
                    'Privacy Policy',
                    'Send Feedback',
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
                text: 'Upload Log',
                fontSize: 11.5,
                onTap: () =>
                    showQChatToast(context, 'Diagnostic log ready to upload.'),
              ),
              const SizedBox(height: 18),
              Text(
                'QChat. All Rights Reserved.\n'
                'Copyright © 2026 QChat. All Rights Reserved.',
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
    color: qchatDark(context)
        ? const Color(0xff1f1f1f)
        : const Color(0xfff6f6f6),
    padding: const EdgeInsets.only(top: 46),
    child: Column(
      children: [
        for (final item in _items)
          _SettingsNavItem(
            icon: item.$3,
            label: item.$2,
            selected: panel == item.$1,
            onTap: () => onChanged(item.$1),
          ),
        const Spacer(),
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
              : _hover
              ? qchatHover(context)
              : QChatColors.transparent,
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
    return QChatPressable(
      hoverColor: qchatHover(context).withValues(alpha: .4),
      child: content,
    );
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
