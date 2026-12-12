import 'package:flutter/cupertino.dart';
import 'package:flutter/widgets.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../data/app_model.dart';
import '../../data/qchat_models.dart';

class ContactsSidebar extends StatefulWidget {
  const ContactsSidebar({super.key, required this.model});
  final AppModel model;

  @override
  State<ContactsSidebar> createState() => _ContactsSidebarState();
}

class _ContactsSidebarState extends State<ContactsSidebar> {
  late final TextEditingController _search = TextEditingController(
    text: widget.model.contactQuery,
  );
  bool _expanded = true;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final grouped = model.groupedContacts;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
          child: QChatSearchField(
            controller: _search,
            hint: 'Search',
            onChanged: (v) => model.setQuery(contacts: v),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
          child: QChatPressable(
            borderRadius: BorderRadius.circular(5),
            hoverColor: qchatHover(context),
            onTap: () => showQChatToast(
              context,
              'Add a friend, create a group, or scan a QChat code.',
            ),
            child: Container(
              height: 34,
              decoration: BoxDecoration(
                color: qchatDark(context)
                    ? QChatColors.white.withValues(alpha: .05)
                    : QChatColors.white.withValues(alpha: .72),
                borderRadius: BorderRadius.circular(5),
                border: Border.all(
                  color: qchatLine(context).withValues(alpha: .8),
                  width: .6,
                ),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  QChatIcon(
                    'contact',
                    size: 16,
                    color: qchatSecondary(context),
                  ),
                  const SizedBox(width: 7),
                  Text(
                    'Manage Contacts',
                    style: TextStyle(
                      color: qchatInk(context),
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        Expanded(
          child: ListView(
            padding: EdgeInsets.zero,
            children: [
              _SectionRow(
                label: 'Official Accounts and Servi...',
                showChevron: true,
                onTap: () => showQChatToast(context, 'Official accounts'),
              ),
              _SectionRow(
                label: 'Contacts ${model.filteredContacts.length}',
                expanded: _expanded,
                onTap: () => setState(() => _expanded = !_expanded),
              ),
              if (_expanded)
                for (final entry in grouped.entries) ...[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(14, 9, 12, 4),
                    child: Text(
                      entry.key,
                      style: TextStyle(
                        color: qchatMuted(context),
                        fontSize: 11,
                      ),
                    ),
                  ),
                  for (final contact in entry.value)
                    _ContactRow(
                      contact: contact,
                      selected: contact.id == model.selectedContactId,
                      onTap: () => model.selectContact(contact.id),
                    ),
                ],
            ],
          ),
        ),
        const SizedBox(height: 8),
      ],
    );
  }
}

class _SectionRow extends StatelessWidget {
  const _SectionRow({
    required this.label,
    required this.onTap,
    this.expanded,
    this.showChevron = false,
  });

  final String label;
  final VoidCallback onTap;
  final bool? expanded;
  final bool showChevron;

  @override
  Widget build(BuildContext context) => QChatPressable(
    onTap: onTap,
    hoverColor: qchatHover(context).withValues(alpha: .55),
    padding: const EdgeInsets.symmetric(horizontal: 14),
    child: SizedBox(
      height: 40,
      child: Row(
        children: [
          Expanded(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: qchatInk(context), fontSize: 13.5),
            ),
          ),
          if (showChevron)
            QChatIcon('chevronRight', size: 15, color: qchatMuted(context)),
          if (expanded != null)
            QChatIcon(
              expanded! ? 'chevronDown' : 'chevronRight',
              size: 15,
              color: qchatMuted(context),
            ),
        ],
      ),
    ),
  );
}

class _ContactRow extends StatefulWidget {
  const _ContactRow({
    required this.contact,
    required this.selected,
    required this.onTap,
  });

  final QChatContact contact;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_ContactRow> createState() => _ContactRowState();
}

class _ContactRowState extends State<_ContactRow> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final contact = widget.contact;
    final selected = widget.selected;
    final ink = selected ? QChatColors.white : qchatInk(context);
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 90),
          height: 48,
          color: selected
              ? QChatColors.green
              : _hover
              ? qchatHover(context).withValues(alpha: .55)
              : QChatColors.transparent,
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Row(
            children: [
              _ContactAvatar(contact: contact, size: 30),
              const SizedBox(width: 9),
              Expanded(
                child: Text(
                  contact.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: ink, fontSize: 13.5),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ContactAvatar extends StatelessWidget {
  const _ContactAvatar({required this.contact, required this.size});
  final QChatContact contact;
  final double size;

  @override
  Widget build(BuildContext context) {
    if (contact.id == 'file-transfer') {
      return WeChatSquareIcon(size: size, kind: 'transfer');
    }
    if (contact.id == 'wechat-team' || contact.isOfficial) {
      return WeChatSquareIcon(size: size, kind: 'wechat');
    }
    return QChatAvatar(
      size: size,
      asset: contact.avatar,
      label: contact.name,
      radius: 4,
    );
  }
}

class ContactPane extends StatelessWidget {
  const ContactPane({super.key, required this.model});
  final AppModel model;

  Future<void> _moreMenu(BuildContext context, GlobalKey anchor) async {
    final value = await showQChatMenu<String>(
      context,
      anchorKey: anchor,
      alignRight: true,
      width: 186,
      items: const [
        QChatMenuItem(label: 'Set Remark and Tags', value: 'remark'),
        QChatMenuItem(label: 'Star Contact', value: 'star', icon: 'star'),
        QChatMenuItem(label: 'Block', value: 'block', danger: true),
        QChatMenuItem(label: 'Delete Contact', value: 'delete', danger: true),
      ],
    );
    if (value != null && context.mounted) {
      showQChatToast(context, switch (value) {
        'remark' => 'Remark editor is ready for the profile service.',
        'star' => 'Contact starred.',
        'block' => 'Contact blocked.',
        _ => 'Contact deleted.',
      });
    }
  }

  void _message(BuildContext context) {
    final contact = model.selectedContact;
    final existing = model.conversations.any((c) => c.id == contact.id);
    if (!existing) {
      model.conversations.insert(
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
    model.selectChat(contact.id);
  }

  @override
  Widget build(BuildContext context) {
    final contact = model.selectedContact;
    final isOfficial = contact.isOfficial;
    final dark = qchatDark(context);
    return SingleChildScrollView(
      padding: const EdgeInsets.only(bottom: 60),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 590),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(44, 52, 44, 24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _ContactAvatar(contact: contact, size: 60),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  contact.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: qchatInk(context),
                                    fontSize: 18,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              if (contact.verified) ...[
                                const SizedBox(width: 5),
                                const _VerifiedBadge(),
                              ],
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'QChat ID: ${contact.wechatId}',
                            style: TextStyle(
                              color: qchatMuted(context),
                              fontSize: 12,
                            ),
                          ),
                          if (contact.region.isNotEmpty) ...[
                            const SizedBox(height: 2),
                            Text(
                              'Region: ${contact.region}',
                              style: TextStyle(
                                color: qchatMuted(context),
                                fontSize: 12,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    Builder(
                      builder: (context) {
                        final key = GlobalKey();
                        return QChatIconButton(
                          key: key,
                          icon: 'more',
                          tooltip: 'More',
                          onTap: () => _moreMenu(context, key),
                        );
                      },
                    ),
                  ],
                ),
                const SizedBox(height: 20),
                QChatDivider(color: qchatLine(context)),
                const SizedBox(height: 16),
                if (!isOfficial) ...[
                  Padding(
                    padding: const EdgeInsets.only(left: 2, bottom: 10),
                    child: Text(
                      'Friend Profile',
                      style: TextStyle(
                        color: qchatMuted(context),
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                  _InfoRow(
                    label: 'Remark',
                    child: QtLinkText(
                      text: 'Add Alias',
                      onTap: () => showQChatToast(
                        context,
                        'Remark editor is ready for the profile service.',
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        width: 78,
                        child: Text(
                          'Moments',
                          style: TextStyle(
                            color: qchatMuted(context),
                            fontSize: 13,
                          ),
                        ),
                      ),
                      Expanded(
                        child: Row(
                          children: const [
                            _MomentThumb(
                              colors: [0xffb8d7ff, 0xffd8c1ff],
                              glyph: '🌸',
                            ),
                            SizedBox(width: 6),
                            _MomentThumb(
                              colors: [0xffffd6e7, 0xffffb3cc],
                              glyph: '🌊',
                            ),
                            SizedBox(width: 6),
                            _MomentThumb(
                              colors: [0xffffe0b2, 0xffffbe7d],
                              glyph: '🎁',
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  if (contact.whatsUp.isNotEmpty ||
                      contact.source.isNotEmpty ||
                      contact.addTime.isNotEmpty) ...[
                    const SizedBox(height: 22),
                    QChatDivider(color: qchatLine(context)),
                    const SizedBox(height: 16),
                    Padding(
                      padding: const EdgeInsets.only(left: 2, bottom: 10),
                      child: Text(
                        'More Info',
                        style: TextStyle(
                          color: qchatMuted(context),
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ),
                    if (contact.whatsUp.isNotEmpty)
                      _InfoRow(label: "What's\nUp", text: contact.whatsUp),
                    if (contact.source.isNotEmpty)
                      _InfoRow(label: 'Source', text: contact.source),
                    if (contact.addTime.isNotEmpty)
                      _InfoRow(label: 'Add time', text: contact.addTime),
                  ],
                  const SizedBox(height: 22),
                  QChatDivider(color: qchatLine(context)),
                  const SizedBox(height: 20),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      _ProfileAction(
                        icon: 'message',
                        label: 'Messages',
                        onTap: () => _message(context),
                      ),
                      const SizedBox(width: 54),
                      _ProfileAction(
                        icon: 'phone',
                        label: 'Voice Call',
                        onTap: () => showComingSoon(context, 'Voice call'),
                      ),
                      const SizedBox(width: 54),
                      _ProfileAction(
                        icon: 'video',
                        label: 'Video Call',
                        onTap: () => showComingSoon(context, 'Video call'),
                      ),
                    ],
                  ),
                ] else ...[
                  Text(
                    isOfficial
                        ? 'Official account updates appear in your chats.'
                        : 'This contact has no profile details yet.',
                    style: TextStyle(
                      color: qchatMuted(context),
                      fontSize: 13,
                      height: 1.6,
                    ),
                  ),
                  const SizedBox(height: 16),
                  QChatButton(
                    text: 'Open Chat',
                    primary: true,
                    onTap: () => _message(context),
                  ),
                ],
                const SizedBox(height: 40),
                Text(dark ? '' : '', style: const TextStyle(fontSize: 0)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _VerifiedBadge extends StatelessWidget {
  const _VerifiedBadge();

  @override
  Widget build(BuildContext context) => Container(
    width: 14,
    height: 14,
    decoration: const BoxDecoration(
      color: QChatColors.blue,
      shape: BoxShape.circle,
    ),
    child: const Center(
      child: QChatIcon('check', size: 9, color: QChatColors.white),
    ),
  );
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, this.text, this.child});
  final String label;
  final String? text;
  final Widget? child;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 90,
          child: Text(
            label,
            style: TextStyle(
              color: qchatSecondary(context),
              fontSize: 13,
              height: 1.5,
            ),
          ),
        ),
        Expanded(
          child:
              child ??
              Text(
                text ?? '',
                style: TextStyle(
                  color: qchatInk(context),
                  fontSize: 13,
                  height: 1.5,
                ),
              ),
        ),
      ],
    ),
  );
}

class _MomentThumb extends StatelessWidget {
  const _MomentThumb({required this.colors, required this.glyph});
  final List<int> colors;
  final String glyph;

  @override
  Widget build(BuildContext context) => Container(
    width: 52,
    height: 52,
    decoration: BoxDecoration(
      gradient: LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: colors.map((c) => Color(c)).toList(growable: false),
      ),
      borderRadius: BorderRadius.circular(3),
    ),
    child: Center(child: Text(glyph, style: const TextStyle(fontSize: 20))),
  );
}

class _ProfileAction extends StatefulWidget {
  const _ProfileAction({
    required this.icon,
    required this.label,
    required this.onTap,
  });
  final String icon;
  final String label;
  final VoidCallback onTap;

  @override
  State<_ProfileAction> createState() => _ProfileActionState();
}

class _ProfileActionState extends State<_ProfileAction> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) => MouseRegion(
    cursor: SystemMouseCursors.click,
    onEnter: (_) => setState(() => _hover = true),
    onExit: (_) => setState(() => _hover = false),
    child: GestureDetector(
      onTap: widget.onTap,
      behavior: HitTestBehavior.opaque,
      child: SizedBox(
        width: 78,
        child: Column(
          children: [
            AnimatedContainer(
              duration: const Duration(milliseconds: 100),
              width: 34,
              height: 34,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: _hover
                    ? QChatColors.blue.withValues(alpha: .12)
                    : QChatColors.transparent,
              ),
              child: Center(
                child: QChatIcon(
                  widget.icon,
                  size: 20,
                  color: QChatColors.blue,
                ),
              ),
            ),
            const SizedBox(height: 4),
            Text(
              widget.label,
              style: const TextStyle(color: QChatColors.blue, fontSize: 12),
            ),
          ],
        ),
      ),
    ),
  );
}

void showComingSoon(BuildContext context, String feature) {
  showQChatDialog<void>(
    context,
    title: feature,
    message:
        '$feature is wired to the QChat call service on mobile and will '
        'ring the same account here.',
    actions: const [
      QChatDialogAction(label: 'Cancel', value: null),
      QChatDialogAction(label: 'Call', value: null, primary: true),
    ],
  );
}
