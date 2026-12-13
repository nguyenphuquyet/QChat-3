import 'dart:ui' show ImageFilter;

import 'package:flutter/widgets.dart';

import '../../app/qchat_app.dart';
import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../core/window/qchat_window_service.dart';
import '../../data/app_model.dart';
import '../../data/demo_data.dart';
import '../../data/qchat_models.dart';
import '../chats/chats_page.dart';
import '../contacts/contacts_page.dart';
import '../discover/discover_page.dart';
import '../favorites/favorites_page.dart';
import '../../core/localization/strings.dart';
import 'nav_rail.dart';

class MainShell extends StatefulWidget {
  const MainShell({
    super.key,
    required this.onLogout,
    required this.onOpenSettings,
  });

  final VoidCallback onLogout;
  final ValueChanged<String> onOpenSettings;

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  Future<void> _bottomMenu(BuildContext context) async {
    final model = QChatAppScope.read(context);
    final screen = MediaQuery.sizeOf(context);
    final value = await showQChatMenuAt<String>(
      context,
      position: Offset(50, screen.height - 252),
      width: 198,
      itemHeight: 36,
      items: [
        QChatMenuItem(label: tr(context, 'Chat Files'), value: 'files'),
        QChatMenuItem(
          label: tr(context, 'Manage Chat History'),
          value: 'history',
        ),
        QChatMenuItem(label: tr(context, 'Lock'), value: 'lock', icon: 'lock'),
        QChatMenuItem(label: tr(context, 'Feedback'), value: 'feedback'),
        QChatMenuItem(
          label: tr(context, 'Settings'),
          value: 'settings',
          icon: 'settings',
        ),
        QChatMenuItem(
          label: tr(context, 'Log Out'),
          value: 'logout',
          danger: true,
        ),
      ],
    );
    if (!context.mounted) return;
    switch (value) {
      case 'files':
        await _showChatFiles(context);
      case 'history':
        await _showHistory(context, model);
      case 'lock':
        model.setLocked(true);
      case 'feedback':
        await showQChatDialog<void>(
          context,
          title: tr(context, 'Send Feedback'),
          message: tr(
            context,
            'Tell us what happened and include the steps to reproduce it. Diagnostics are attached without your message contents.',
          ),
          actions: [
            QChatDialogAction(label: tr(context, 'Cancel'), value: null),
            QChatDialogAction(
              label: tr(context, 'Send'),
              value: null,
              primary: true,
            ),
          ],
        );
      case 'settings':
        widget.onOpenSettings('general');
      case 'logout':
        widget.onLogout();
    }
  }

  Future<void> _showChatFiles(BuildContext context) {
    final items = [
      ('QChat-Setup-1.0.0.exe', '82.4 MB', '昨天'),
      ('Sticker sheet.png', '1.8 MB', '19:42'),
      ('Voice message.m4a', '318 KB', '17:05'),
    ];
    return showQChatDialog<void>(
      context,
      title: tr(context, 'Chat Files'),
      message: tr(context, 'Files exchanged in your conversations'),
      width: 420,
      content: Column(
        children: [
          for (final item in items)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 7),
              child: Row(
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      color: qchatFill(context),
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Center(
                      child: QChatIcon(
                        'file',
                        size: 17,
                        color: qchatSecondary(context),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          item.$1,
                          style: TextStyle(
                            color: qchatInk(context),
                            fontSize: 13,
                          ),
                        ),
                        Text(
                          item.$2,
                          style: TextStyle(
                            color: qchatMuted(context),
                            fontSize: 11,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    item.$3,
                    style: TextStyle(color: qchatMuted(context), fontSize: 11),
                  ),
                ],
              ),
            ),
        ],
      ),
      actions: [
        QChatDialogAction(label: tr(context, 'Open Folder'), value: null),
        QChatDialogAction(
          label: tr(context, 'Done'),
          value: null,
          primary: true,
        ),
      ],
    );
  }

  Future<void> _showHistory(BuildContext context, AppModel model) async {
    final clear = await showQChatConfirm(
      context,
      title: tr(context, 'Manage Chat History'),
      message: tr(
        context,
        'Chat history is stored on this PC. Clearing it removes every local message from this demo client.',
      ),
      confirmLabel: tr(context, 'Clear All Chats'),
      danger: true,
    );
    if (clear && context.mounted) {
      model.clearAllChats();
      showQChatToast(context, tr(context, 'Chat history cleared'));
    }
  }

  @override
  Widget build(BuildContext context) {
    final model = QChatAppScope.of(context);
    final dark = qchatDark(context);
    final mica = QChatWindowService.instance.micaActive;
    return Stack(
      children: [
        Positioned.fill(
          child: mica
              ? DecoratedBox(
                  decoration: BoxDecoration(
                    color: dark
                        ? const Color(0xff1b1b1b)
                        : const Color(0xfffafafa),
                    gradient: LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: dark
                          ? const [
                              Color(0x18151c2b),
                              Color(0x0affffff),
                              Color(0x121a2533),
                            ]
                          : const [
                              Color(0x22dfeaff),
                              Color(0x08ffffff),
                              Color(0x18ffd9ea),
                            ],
                    ),
                  ),
                )
              : QChatWallpaper(dark: dark),
        ),
        Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            QChatNavRail(
              onOpenSettings: widget.onOpenSettings,
              onLock: () => model.setLocked(true),
              onLogout: widget.onLogout,
              onOpenMenu: () => _bottomMenu(context),
            ),
            _SidebarSurface(child: _sidebar(model)),
            _ContentSurface(
              child: Column(
                children: [
                  if (model.sessionExpired)
                    _SessionBanner(onSignIn: widget.onLogout),
                  const QChatTitleBar(),
                  Expanded(child: _content(model)),
                ],
              ),
            ),
          ],
        ),
        if (model.locked) _LockOverlay(onUnlock: () => model.setLocked(false)),
      ],
    );
  }

  Widget _sidebar(AppModel model) => switch (model.section) {
    AppSection.chats => ChatsSidebar(model: model),
    AppSection.contacts => ContactsSidebar(model: model),
    AppSection.favorites => FavoritesSidebar(model: model),
    AppSection.discover => DiscoverSidebar(model: model),
  };

  Widget _content(AppModel model) => switch (model.section) {
    AppSection.chats => ChatPane(model: model),
    AppSection.contacts => ContactPane(model: model),
    AppSection.favorites => FavoritesPane(model: model),
    AppSection.discover => DiscoverPane(model: model),
  };
}

class _SessionBanner extends StatelessWidget {
  const _SessionBanner({required this.onSignIn});
  final VoidCallback onSignIn;

  @override
  Widget build(BuildContext context) => Container(
    height: 34,
    color: const Color(0xfffff4e5),
    padding: const EdgeInsets.symmetric(horizontal: 14),
    child: Row(
      children: [
        const QChatIcon('info', size: 14, color: Color(0xffb26a00)),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            tr(context, 'Your session expired. Sign in again to keep syncing.'),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(color: Color(0xff8a5200), fontSize: 11.5),
          ),
        ),
        GestureDetector(
          onTap: onSignIn,
          child: Text(
            tr(context, 'Sign In'),
            style: TextStyle(
              color: QChatColors.green,
              fontSize: 11.5,
              fontWeight: FontWeight.w500,
            ),
          ),
        ),
      ],
    ),
  );
}

class _SidebarSurface extends StatelessWidget {
  const _SidebarSurface({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final dark = qchatDark(context);
    return Container(
      width: 250,
      decoration: BoxDecoration(
        // Opaque on purpose: a translucent surface let the desktop show
        // through the conversation list on machines where DWM skipped the
        // Mica backdrop.
        color: dark ? const Color(0xff232323) : const Color(0xfff7f7f8),
        border: Border(
          right: BorderSide(
            color: qchatLine(context).withValues(alpha: .7),
            width: .6,
          ),
        ),
      ),
      child: child,
    );
  }
}

class _ContentSurface extends StatelessWidget {
  const _ContentSurface({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final dark = qchatDark(context);
    return Expanded(
      child: Container(
        color: dark ? const Color(0xff1b1b1b) : const Color(0xffffffff),
        child: child,
      ),
    );
  }
}

class _LockOverlay extends StatelessWidget {
  const _LockOverlay({required this.onUnlock});
  final VoidCallback onUnlock;

  @override
  Widget build(BuildContext context) {
    final dark = qchatDark(context);
    return Positioned.fill(
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
        child: Container(
          color: dark
              ? QChatColors.black.withValues(alpha: .55)
              : QChatColors.white.withValues(alpha: .55),
          child: Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                QChatAvatar(
                  size: 64,
                  asset: qchatSelfAvatar,
                  label: qchatSelfName,
                  radius: 8,
                ),
                const SizedBox(height: 14),
                Text(
                  tr(context, 'QChat is locked'),
                  style: TextStyle(
                    color: qchatInk(context),
                    fontSize: 18,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  tr(context, 'Your conversations stay on this PC.'),
                  style: TextStyle(color: qchatMuted(context), fontSize: 13),
                ),
                const SizedBox(height: 20),
                QChatButton(
                  text: tr(context, 'Unlock'),
                  primary: true,
                  padding: const EdgeInsets.symmetric(horizontal: 34),
                  height: 36,
                  onTap: onUnlock,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
