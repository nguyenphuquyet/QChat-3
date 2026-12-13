import 'package:flutter/widgets.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../app/qchat_app.dart';
import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../data/demo_data.dart';
import '../../data/qchat_models.dart';
import '../../core/localization/strings.dart';

class QChatNavRail extends StatelessWidget {
  const QChatNavRail({
    super.key,
    required this.onOpenSettings,
    required this.onLock,
    required this.onLogout,
    required this.onOpenMenu,
  });

  final ValueChanged<String> onOpenSettings;
  final VoidCallback onLock;
  final VoidCallback onLogout;
  final VoidCallback onOpenMenu;

  Future<void> _selfMenu(BuildContext context) async {
    final model = QChatAppScope.read(context);
    final origin =
        (context.findRenderObject() as RenderBox?)?.localToGlobal(
          Offset.zero,
        ) ??
        Offset.zero;
    final value = await showQChatMenuAt<String>(
      context,
      position: origin + const Offset(56, 48),
      width: 210,
      itemHeight: 39,
      items: [
        QChatMenuItem(
          label: tr(context, 'My Account'),
          value: 'account',
          icon: 'user',
        ),
        QChatMenuItem(
          label: tr(context, 'Settings'),
          value: 'settings',
          icon: 'settings',
        ),
        QChatMenuItem(label: tr(context, 'Lock'), value: 'lock', icon: 'lock'),
        QChatMenuItem(
          label: tr(context, 'Log Out'),
          value: 'logout',
          icon: 'logout',
          danger: true,
        ),
      ],
    );
    if (!context.mounted) return;
    switch (value) {
      case 'account':
        onOpenSettings('account');
      case 'settings':
        onOpenSettings('general');
      case 'lock':
        model.setLocked(true);
      case 'logout':
        onLogout();
    }
  }

  void _showMobileQr(BuildContext context) {
    final model = QChatAppScope.read(context);
    final id = model.selfQChatId;
    showQChatDialog<void>(
      context,
      title: tr(context, 'QChat for Mobile'),
      message: tr(
        context,
        'Scan this code with QChat on your phone to keep this PC signed in.',
      ),
      width: 330,
      content: SizedBox(
        height: 210,
        child: Center(
          child: Container(
            padding: const EdgeInsets.all(10),
            color: QChatColors.white,
            child: QrImageView(
              data: id.isEmpty
                  ? 'https://chat.nguyenphuquyet.online'
                  : 'qchat://user/$id',
              version: QrVersions.auto,
              size: 180,
              padding: EdgeInsets.zero,
              eyeStyle: const QrEyeStyle(
                eyeShape: QrEyeShape.square,
                color: QChatColors.black,
              ),
              dataModuleStyle: const QrDataModuleStyle(
                dataModuleShape: QrDataModuleShape.square,
                color: QChatColors.black,
              ),
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final model = QChatAppScope.of(context);
    final dark = qchatDark(context);
    final unread = model.conversations.fold<int>(0, (sum, c) => sum + c.unread);
    return Container(
      width: 62,
      decoration: BoxDecoration(
        color: dark ? QChatColors.darkRail : const Color(0xfff2f2f2),
        border: Border(
          right: BorderSide(
            color: qchatLine(context).withValues(alpha: .55),
            width: .6,
          ),
        ),
      ),
      child: Column(
        children: [
          const SizedBox(height: 8),
          QChatTooltip(
            message:
                '${model.selfName}\n'
                '${tr(context, switch (model.settings.appearance) {
                  QChatAppearance.dark => 'Dark',
                  QChatAppearance.light => 'Light',
                  QChatAppearance.automatic => 'Automatic',
                })}',
            placement: TooltipPlacement.right,
            child: QChatPressable(
              borderRadius: BorderRadius.circular(6),
              onTap: () => _selfMenu(context),
              padding: const EdgeInsets.all(4),
              child: QChatAvatar(
                size: 36,
                asset: model.me == null ? qchatSelfAvatar : null,
                mediaId: model.me?.avatarId ?? '',
                label: model.selfName,
                radius: 5,
              ),
            ),
          ),
          const SizedBox(height: 14),
          _RailItem(
            icon: 'chats',
            label: tr(context, 'Chats'),
            selected: model.section == AppSection.chats,
            highlight: unread > 0,
            onTap: () => model.setSection(AppSection.chats),
            badge: unread > 0 ? const QChatUnreadBadge(dot: true) : null,
          ),
          _RailItem(
            icon: 'contacts',
            label: tr(context, 'Contacts'),
            selected: model.section == AppSection.contacts,
            onTap: () => model.setSection(AppSection.contacts),
          ),
          _RailItem(
            icon: 'favorites',
            label: tr(context, 'Favorites'),
            selected: model.section == AppSection.favorites,
            onTap: () => model.setSection(AppSection.favorites),
          ),
          _RailItem(
            icon: 'discover',
            label: tr(context, 'Discover'),
            selected: model.section == AppSection.discover,
            onTap: () => model.setSection(AppSection.discover),
          ),
          const Spacer(),
          _RailItem(
            icon: 'mobile',
            label: tr(context, 'QChat for Mobile'),
            selected: false,
            onTap: () => _showMobileQr(context),
          ),
          _RailItem(
            icon: 'menu',
            label: tr(context, 'Menu'),
            selected: false,
            onTap: onOpenMenu,
          ),
          const SizedBox(height: 6),
        ],
      ),
    );
  }
}

class _RailItem extends StatefulWidget {
  const _RailItem({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
    this.highlight = false,
    this.badge,
  });

  final String icon;
  final String label;
  final bool selected;
  final bool highlight;
  final VoidCallback onTap;
  final Widget? badge;

  @override
  State<_RailItem> createState() => _RailItemState();
}

class _RailItemState extends State<_RailItem> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final active = widget.selected || widget.highlight;
    final color = active ? QChatColors.green : qchatSecondary(context);
    final tint = qchatDark(context)
        ? QChatColors.white.withValues(alpha: .06)
        : QChatColors.black.withValues(alpha: .035);
    return QChatTooltip(
      message: widget.label,
      placement: TooltipPlacement.right,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hover = true),
        onExit: (_) => setState(() => _hover = false),
        child: GestureDetector(
          onTap: widget.onTap,
          behavior: HitTestBehavior.opaque,
          child: Container(
            width: 46,
            height: 46,
            margin: const EdgeInsets.symmetric(vertical: 3),
            decoration: BoxDecoration(
              color: _hover ? tint : tint.withValues(alpha: 0),
              borderRadius: BorderRadius.circular(7),
            ),
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                Center(
                  child: AnimatedScale(
                    scale: widget.selected ? 1.04 : 1,
                    duration: const Duration(milliseconds: 140),
                    child: QChatIcon(widget.icon, size: 23, color: color),
                  ),
                ),
                if (widget.badge != null)
                  Positioned(right: 9, top: 9, child: widget.badge!),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
