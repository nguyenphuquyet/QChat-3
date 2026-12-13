import 'dart:async';

import 'package:flutter/cupertino.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../data/app_model.dart';
import '../../data/qchat_models.dart';
import '../../core/localization/strings.dart';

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

  Future<void> _addContact() => showAddContactDialog(context, widget.model);

  Future<void> _friendRequests() => showQChatDialog<void>(
    context,
    title: tr(context, 'New Friends'),
    width: 420,
    content: _FriendRequestsBody(model: widget.model),
  );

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
            hint: tr(context, 'Search'),
            onChanged: (v) => model.setQuery(contacts: v),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
          child: QChatPressable(
            borderRadius: BorderRadius.circular(5),
            hoverColor: qchatHover(context),
            onTap: _addContact,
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
                    tr(context, 'Manage Contacts'),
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
                label: model.friendRequests.isEmpty
                    ? tr(context, 'New Friends')
                    : trf(context, 'New Friends {count}', {
                        'count': model.friendRequests.length,
                      }),
                showChevron: true,
                onTap: _friendRequests,
              ),
              _SectionRow(
                label: tr(context, 'Official Accounts and Servi...'),
                showChevron: true,
                onTap: () =>
                    showQChatToast(context, tr(context, 'Official Accounts')),
              ),
              _SectionRow(
                label: trf(context, 'Contacts {count}', {
                  'count': model.filteredContacts.length,
                }),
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
    final tint = qchatHover(context).withValues(alpha: .55);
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
              : (_hover ? tint : tint.withValues(alpha: 0)),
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
      mediaId: contact.avatarId,
      label: contact.name,
      radius: 4,
    );
  }
}

class ContactPane extends StatelessWidget {
  const ContactPane({super.key, required this.model});
  final AppModel model;

  Future<void> _moreMenu(BuildContext context, GlobalKey anchor) async {
    final contact = model.selectedContact;
    if (contact == null) return;
    final value = await showQChatMenu<String>(
      context,
      anchorKey: anchor,
      alignRight: true,
      width: 196,
      items: [
        QChatMenuItem(
          label: tr(context, 'Set Remark'),
          value: 'remark',
          icon: 'pencil',
        ),
        QChatMenuItem(
          label: tr(context, 'Star Contact'),
          value: 'star',
          icon: 'star',
        ),
        QChatMenuItem(
          label: tr(context, 'Block Contact'),
          value: 'block',
          icon: 'shield',
          danger: true,
        ),
        QChatMenuItem(
          label: tr(context, 'Delete Contact'),
          value: 'delete',
          icon: 'trash',
          danger: true,
        ),
      ],
    );
    if (value == null || !context.mounted) return;
    switch (value) {
      case 'remark':
        final remark = await _promptRemark(context, contact);
        if (remark == null) return;
        await model.setContactRemark(contact.id, remark);
        if (context.mounted) {
          showQChatToast(context, tr(context, 'Remark saved.'));
        }
      case 'star':
        showQChatToast(context, tr(context, 'Contact starred.'));
      case 'block':
        final ok = await showQChatConfirm(
          context,
          title: tr(context, 'Block Contact'),
          message: trf(context, 'You will not receive messages from {name}.', {
            'name': contact.name,
          }),
          confirmLabel: tr(context, 'Block'),
          danger: true,
        );
        if (ok) await model.blockContact(contact.id);
      case 'delete':
        final ok = await showQChatConfirm(
          context,
          title: tr(context, 'Delete Contact'),
          message: trf(context, '{name} will be removed from your contacts.', {
            'name': contact.name,
          }),
          confirmLabel: tr(context, 'Delete'),
          danger: true,
        );
        if (ok) await model.deleteContact(contact.id);
    }
  }

  void _message(BuildContext context) {
    final contact = model.selectedContact;
    if (contact == null) return;
    unawaited(model.openChatWith(contact));
  }

  @override
  Widget build(BuildContext context) {
    final contact = model.selectedContact;
    if (contact == null) {
      return Center(
        child: Text(
          tr(context, 'No contacts yet. Add someone from the search field.'),
          style: TextStyle(color: qchatMuted(context), fontSize: 13),
        ),
      );
    }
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
                            trf(context, 'QChat ID: {id}', {
                              'id': contact.wechatId,
                            }),
                            style: TextStyle(
                              color: qchatMuted(context),
                              fontSize: 12,
                            ),
                          ),
                          if (contact.region.isNotEmpty) ...[
                            const SizedBox(height: 2),
                            Text(
                              trf(context, 'Region: {region}', {
                                'region': contact.region,
                              }),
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
                          tooltip: tr(context, 'More'),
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
                      tr(context, 'Friend Profile'),
                      style: TextStyle(
                        color: qchatMuted(context),
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                  _InfoRow(
                    label: tr(context, 'Remark'),
                    child: QtLinkText(
                      text: contact.remark.isEmpty
                          ? tr(context, 'Add Remark')
                          : contact.remark,
                      onTap: () async {
                        final remark = await _promptRemark(context, contact);
                        if (remark == null) return;
                        await model.setContactRemark(contact.id, remark);
                      },
                    ),
                  ),
                  const SizedBox(height: 18),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        width: 78,
                        child: Text(
                          tr(context, 'Moments'),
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
                        tr(context, 'More Info'),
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
                      _InfoRow(
                        label: tr(context, 'Source'),
                        text: contact.source,
                      ),
                    if (contact.addTime.isNotEmpty)
                      _InfoRow(
                        label: tr(context, 'Add time'),
                        text: contact.addTime,
                      ),
                  ],
                  const SizedBox(height: 22),
                  QChatDivider(color: qchatLine(context)),
                  const SizedBox(height: 20),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      _ProfileAction(
                        icon: 'message',
                        label: tr(context, 'Messages'),
                        onTap: () => _message(context),
                      ),
                      const SizedBox(width: 54),
                      _ProfileAction(
                        icon: 'phone',
                        label: tr(context, 'Voice Call'),
                        onTap: () =>
                            showComingSoon(context, tr(context, 'Voice Call')),
                      ),
                      const SizedBox(width: 54),
                      _ProfileAction(
                        icon: 'video',
                        label: tr(context, 'Video Call'),
                        onTap: () =>
                            showComingSoon(context, tr(context, 'Video Call')),
                      ),
                    ],
                  ),
                ] else ...[
                  Text(
                    isOfficial
                        ? tr(
                            context,
                            'Official account updates appear in your chats.',
                          )
                        : 'This contact has no profile details yet.',
                    style: TextStyle(
                      color: qchatMuted(context),
                      fontSize: 13,
                      height: 1.6,
                    ),
                  ),
                  const SizedBox(height: 16),
                  QChatButton(
                    text: tr(context, 'Open Chat'),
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
  Widget build(BuildContext context) {
    final tint = QChatColors.blue.withValues(alpha: .12);
    return MouseRegion(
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
                  color: _hover ? tint : tint.withValues(alpha: 0),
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
}

/// Server search + friend request dialog, shared by the Contacts page and the
/// chat sidebar's "+" menu.
Future<void> showAddContactDialog(BuildContext context, AppModel model) =>
    showQChatDialog<void>(
      context,
      title: tr(context, 'Add Contacts'),
      width: 440,
      content: _AddContactBody(model: model),
    );

void showComingSoon(BuildContext context, String feature) {
  showQChatDialog<void>(
    context,
    title: feature,
    message: trf(
      context,
      '{feature} is not available in this desktop build yet. Voice and video '
      'calls already work in the mobile app on the same account; the '
      'desktop needs a WebRTC build to join them.',
      {'feature': feature},
    ),
    actions: [
      QChatDialogAction(label: tr(context, 'OK'), value: null, primary: true),
    ],
  );
}

/// Search the server for people to add and send friend requests.
class _AddContactBody extends StatefulWidget {
  const _AddContactBody({required this.model});
  final AppModel model;

  @override
  State<_AddContactBody> createState() => _AddContactBodyState();
}

class _AddContactBodyState extends State<_AddContactBody> {
  final _controller = TextEditingController();
  final Set<String> _requested = {};
  List<QChatContact> _results = const [];
  bool _busy = false;
  String? _error;
  int _generation = 0;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _search(String value) async {
    final generation = ++_generation;
    if (value.trim().length < 2) {
      setState(() {
        _results = const [];
        _busy = false;
        _error = null;
      });
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final results = await widget.model.searchUsers(value);
    if (!mounted || generation != _generation) return;
    setState(() {
      _results = results;
      _busy = false;
    });
  }

  Future<void> _add(QChatContact contact) async {
    final error = await widget.model.addFriend(contact.id);
    if (!mounted) return;
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    setState(() => _requested.add(contact.id));
  }

  @override
  Widget build(BuildContext context) {
    final query = _controller.text.trim();
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CupertinoTextField(
          controller: _controller,
          autofocus: true,
          placeholder: tr(context, 'QChat ID, email or name'),
          onChanged: _search,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
          style: TextStyle(color: qchatInk(context), fontSize: 13),
          placeholderStyle: TextStyle(
            color: qchatMuted(context),
            fontSize: 12.5,
          ),
          cursorColor: QChatColors.green,
          decoration: BoxDecoration(
            color: qchatFill(context),
            borderRadius: BorderRadius.circular(4),
            border: Border.all(color: qchatLine(context), width: .6),
          ),
        ),
        if (_error != null) ...[
          const SizedBox(height: 8),
          Text(
            tr(context, _error!),
            style: const TextStyle(color: QChatColors.red, fontSize: 11.5),
          ),
        ],
        const SizedBox(height: 10),
        SizedBox(
          height: 260,
          child: _busy
              ? const Center(child: QChatSpinner(size: 18))
              : _results.isEmpty
              ? Center(
                  child: Text(
                    query.length < 2
                        ? tr(
                            context,
                            'Type at least two characters to search the server.',
                          )
                        : trf(context, 'No account matches "{query}".', {
                            'query': query,
                          }),
                    textAlign: TextAlign.center,
                    style: TextStyle(color: qchatMuted(context), fontSize: 12),
                  ),
                )
              : ListView.builder(
                  padding: EdgeInsets.zero,
                  itemCount: _results.length,
                  itemBuilder: (context, index) {
                    final contact = _results[index];
                    final friend = widget.model.contacts.any(
                      (c) => c.id == contact.id,
                    );
                    final requested = friend || _requested.contains(contact.id);
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 5),
                      child: Row(
                        children: [
                          QChatAvatar(
                            size: 34,
                            label: contact.name,
                            mediaId: contact.avatarId,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  contact.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: qchatInk(context),
                                    fontSize: 13,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                                if (contact.wechatId.isNotEmpty)
                                  Text(
                                    trf(context, 'QChat ID: {id}', {
                                      'id': contact.wechatId,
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
                            text: friend
                                ? tr(context, 'Friend')
                                : requested
                                ? tr(context, 'Requested')
                                : tr(context, 'Add'),
                            primary: !requested,
                            enabled: !requested,
                            height: 26,
                            width: 82,
                            padding: EdgeInsets.zero,
                            onTap: () => _add(contact),
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

/// Friend requests waiting for this account, with accept/reject actions.
class _FriendRequestsBody extends StatelessWidget {
  const _FriendRequestsBody({required this.model});
  final AppModel model;

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: model,
    builder: (context, _) {
      if (model.friendRequests.isEmpty) {
        return Text(
          tr(context, 'No pending friend requests.'),
          textAlign: TextAlign.center,
          style: TextStyle(color: qchatMuted(context), fontSize: 12.5),
        );
      }
      return SizedBox(
        height: 280,
        child: ListView.builder(
          padding: EdgeInsets.zero,
          itemCount: model.friendRequests.length,
          itemBuilder: (context, index) {
            final request = model.friendRequests[index];
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(
                children: [
                  QChatAvatar(size: 34, label: request.user.name),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          request.user.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: qchatInk(context),
                            fontSize: 13,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                        if (request.user.wechatId.isNotEmpty)
                          Text(
                            trf(context, 'QChat ID: {id}', {
                              'id': request.user.wechatId,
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
                    text: tr(context, 'Reject'),
                    height: 26,
                    width: 62,
                    padding: EdgeInsets.zero,
                    onTap: () => model.respondFriendRequest(request, false),
                  ),
                  const SizedBox(width: 6),
                  QChatButton(
                    text: tr(context, 'Accept'),
                    primary: true,
                    height: 26,
                    width: 62,
                    padding: EdgeInsets.zero,
                    onTap: () => model.respondFriendRequest(request, true),
                  ),
                ],
              ),
            );
          },
        ),
      );
    },
  );
}

Future<String?> _promptRemark(
  BuildContext context,
  QChatContact contact,
) async {
  final controller = TextEditingController(text: contact.remark);
  final result = await showQChatDialog<String>(
    context,
    title: tr(context, 'Set Remark'),
    width: 340,
    content: CupertinoTextField(
      controller: controller,
      autofocus: true,
      placeholder: tr(context, 'Remark or alias'),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
      style: TextStyle(color: qchatInk(context), fontSize: 13),
      placeholderStyle: TextStyle(color: qchatMuted(context), fontSize: 12.5),
      cursorColor: QChatColors.green,
      decoration: BoxDecoration(
        color: qchatFill(context),
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: qchatLine(context), width: .6),
      ),
      onSubmitted: (value) => Navigator.of(context).pop(value),
    ),
    actions: [
      QChatDialogAction<String>(label: tr(context, 'Cancel'), value: ''),
      QChatDialogAction<String>(
        label: tr(context, 'Save'),
        value: '__save__',
        primary: true,
      ),
    ],
  );
  final text = controller.text.trim();
  controller.dispose();
  if (result == null || result.isEmpty) return null;
  return text.isEmpty ? null : text;
}
