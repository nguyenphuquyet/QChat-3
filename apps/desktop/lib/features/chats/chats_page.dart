import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../data/app_model.dart';
import '../../data/qchat_models.dart';

class ChatsSidebar extends StatelessWidget {
  const ChatsSidebar({super.key, required this.model});
  final AppModel model;

  Future<void> _plusMenu(BuildContext context, GlobalKey anchor) async {
    final value = await showQChatMenu<String>(
      context,
      anchorKey: anchor,
      items: const [
        QChatMenuItem(
          label: 'Start Group Chat',
          value: 'group',
          icon: 'contacts',
        ),
        QChatMenuItem(label: 'Add Contacts', value: 'add', icon: 'plus'),
        QChatMenuItem(label: 'Scan QR Code', value: 'scan', icon: 'scan'),
      ],
      width: 190,
      alignRight: true,
    );
    if (value != null && context.mounted) {
      showQChatToast(context, switch (value) {
        'group' => 'Group chat creation is ready for the chat service.',
        'add' => 'Open Contacts to find someone new.',
        _ => 'Point your camera at a QChat QR code.',
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final conversations = model.filteredConversations;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 10, 8),
          child: Row(
            children: [
              Expanded(
                child: QChatSearchField(
                  controller: _controllerFor(context, model.chatQuery),
                  hint: 'Search',
                  onChanged: (v) => model.setQuery(chats: v),
                ),
              ),
              const SizedBox(width: 8),
              Builder(
                builder: (buttonContext) {
                  final key = GlobalKey();
                  return QChatPressable(
                    key: key,
                    borderRadius: BorderRadius.circular(15),
                    hoverColor: qchatHover(context),
                    onTap: () => _plusMenu(buttonContext, key),
                    padding: const EdgeInsets.all(5),
                    child: QChatIcon(
                      'plus',
                      size: 22,
                      color: qchatSecondary(context),
                    ),
                  );
                },
              ),
            ],
          ),
        ),
        Expanded(
          child: conversations.isEmpty
              ? Center(
                  child: Text(
                    'No conversations',
                    style: TextStyle(color: qchatMuted(context), fontSize: 13),
                  ),
                )
              : ListView.builder(
                  padding: EdgeInsets.zero,
                  itemCount: conversations.length,
                  itemBuilder: (context, index) => _ConversationTile(
                    conversation: conversations[index],
                    selected: conversations[index].id == model.selectedChatId,
                    onTap: () => model.selectChat(conversations[index].id),
                  ),
                ),
        ),
        const SizedBox(height: 8),
      ],
    );
  }

  TextEditingController _controllerFor(BuildContext context, String text) {
    final marker = '_qchatChatSearchController';
    var controller = _searchControllers[marker];
    if (controller == null) {
      controller = TextEditingController(text: text);
      _searchControllers[marker] = controller;
    } else if (controller.text != text) {
      controller.value = TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: text.length),
      );
    }
    return controller;
  }
}

final _searchControllers = <String, TextEditingController>{};

class _ConversationTile extends StatefulWidget {
  const _ConversationTile({
    required this.conversation,
    required this.selected,
    required this.onTap,
  });

  final QChatConversation conversation;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_ConversationTile> createState() => _ConversationTileState();
}

class _ConversationTileState extends State<_ConversationTile> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final chat = widget.conversation;
    final selected = widget.selected;
    final ink = selected ? QChatColors.white : qchatInk(context);
    final secondary = selected
        ? QChatColors.white.withValues(alpha: .78)
        : qchatMuted(context);
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 90),
          height: 73,
          color: selected
              ? QChatColors.green
              : _hover
              ? qchatHover(context).withValues(alpha: .6)
              : QChatColors.transparent,
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 0),
          child: Row(
            children: [
              _ConversationAvatar(conversation: chat, size: 44),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            chat.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: ink,
                              fontSize: 14,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ),
                        if (chat.time.isNotEmpty)
                          Text(
                            chat.time,
                            style: TextStyle(color: secondary, fontSize: 11),
                          ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        if (chat.muted)
                          Padding(
                            padding: const EdgeInsets.only(right: 4),
                            child: QChatIcon(
                              'volumeOff',
                              size: 12,
                              color: secondary,
                            ),
                          ),
                        Expanded(
                          child: Text(
                            chat.preview,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(color: secondary, fontSize: 12.5),
                          ),
                        ),
                        if (chat.unread > 0 && !selected)
                          QChatUnreadBadge(count: chat.unread),
                      ],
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
}

class _ConversationAvatar extends StatelessWidget {
  const _ConversationAvatar({required this.conversation, required this.size});
  final QChatConversation conversation;
  final double size;

  @override
  Widget build(BuildContext context) {
    if (conversation.icon.isNotEmpty) {
      return WeChatSquareIcon(
        size: size,
        kind: switch (conversation.icon) {
          'transfer' => 'transfer',
          'service' => 'service',
          'channels' => 'channels',
          'moments' => 'moments',
          _ => 'wechat',
        },
      );
    }
    return QChatAvatar(
      size: size,
      asset: conversation.avatar,
      label: conversation.title,
    );
  }
}

class ChatPane extends StatefulWidget {
  const ChatPane({super.key, required this.model});
  final AppModel model;

  @override
  State<ChatPane> createState() => _ChatPaneState();
}

class _ChatPaneState extends State<ChatPane> {
  final _scroll = ScrollController();
  final _text = TextEditingController();
  final _fieldFocus = FocusNode();
  String _lastChatId = '';
  int _lastMessageCount = 0;

  @override
  void dispose() {
    _scroll.dispose();
    _text.dispose();
    _fieldFocus.dispose();
    super.dispose();
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scroll.hasClients) return;
      _scroll.animateTo(
        _scroll.position.maxScrollExtent,
        duration: const Duration(milliseconds: 180),
        curve: Curves.easeOut,
      );
    });
  }

  void _send() {
    final text = _text.text;
    if (text.trim().isEmpty) return;
    final chat = widget.model.selectedConversation;
    if (chat == null) return;
    widget.model.sendMessage(chat.id, text);
    _text.clear();
    _fieldFocus.requestFocus();
    setState(() {});
    _scrollToBottom();
  }

  Future<void> _moreMenu(BuildContext context, GlobalKey anchor) async {
    final value = await showQChatMenu<String>(
      context,
      anchorKey: anchor,
      alignRight: true,
      width: 190,
      items: const [
        QChatMenuItem(label: 'Search in Chat', value: 'search', icon: 'search'),
        QChatMenuItem(label: 'Chat Files', value: 'files', icon: 'folder'),
        QChatMenuItem(
          label: 'Add to Favorites',
          value: 'favorite',
          icon: 'star',
        ),
        QChatMenuItem(
          label: 'Clear Chat History',
          value: 'clear',
          icon: 'trash',
          danger: true,
        ),
      ],
    );
    if (value == null || !context.mounted) return;
    if (value == 'clear') {
      final ok = await showQChatConfirm(
        context,
        title: 'Clear Chat History',
        message: 'Every message in this chat will be removed from this PC.',
        confirmLabel: 'Clear',
        danger: true,
      );
      if (ok) {
        final chat = widget.model.selectedConversation;
        if (chat != null) widget.model.clearChat(chat.id);
      }
      return;
    }
    showQChatToast(context, switch (value) {
      'search' => 'Chat search is ready for the message index.',
      'files' => 'No files in this conversation yet.',
      _ => 'Message added to Favorites.',
    });
  }

  Future<void> _emojiMenu(BuildContext context, GlobalKey anchor) async {
    final value = await showQChatMenu<int>(
      context,
      anchorKey: anchor,
      width: 300,
      itemHeight: 52,
      items: [
        for (var i = 1; i <= 24; i++)
          QChatMenuItem(
            label: switch (i % 4) {
              0 => '😄',
              1 => '🌷',
              2 => '✨',
              _ => '🐱',
            },
            value: i,
            trailing: Image.asset(
              'assets/emoji/wechat/${i.toString().padLeft(3, '0')}.png',
              width: 26,
              height: 26,
            ),
          ),
      ],
    );
    if (value == null || !context.mounted) return;
    final current = _text.text;
    const emoji = ['😄', '🌷', '✨', '🐱'];
    final insert = emoji[value % emoji.length];
    _text.value = TextEditingValue(
      text: '$current$insert',
      selection: TextSelection.collapsed(
        offset: current.length + insert.length,
      ),
    );
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final chat = model.selectedConversation;
    if (chat == null) return const _NoChat();
    if (_lastChatId != chat.id) {
      _lastChatId = chat.id;
      _lastMessageCount = chat.messages.length;
      _scrollToBottom();
    } else if (_lastMessageCount != chat.messages.length) {
      _lastMessageCount = chat.messages.length;
      _scrollToBottom();
    }
    final dark = qchatDark(context);
    final isTransfer = chat.kind == QChatConversationKind.selfFileTransfer;
    return Column(
      children: [
        _ChatHeader(chat: chat, onMore: (key) => _moreMenu(context, key)),
        Expanded(
          child: chat.messages.isEmpty
              ? _EmptyChat(isTransfer: isTransfer)
              : ListView.builder(
                  controller: _scroll,
                  padding: const EdgeInsets.fromLTRB(24, 18, 24, 14),
                  itemCount: chat.messages.length,
                  itemBuilder: (context, index) {
                    final message = chat.messages[index];
                    final showTime =
                        index == 0 ||
                        chat.messages[index - 1].time != message.time;
                    return Column(
                      children: [
                        if (showTime)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 12, top: 3),
                            child: Text(
                              message.time,
                              style: TextStyle(
                                color: qchatMuted(context),
                                fontSize: 11,
                              ),
                            ),
                          ),
                        _MessageRow(message: message, chat: chat),
                      ],
                    );
                  },
                ),
        ),
        if (model.lastError != null)
          Container(
            width: double.infinity,
            color: const Color(0xfffff4e5),
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 6),
            child: Text(
              model.lastError!,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Color(0xff8a5200), fontSize: 11.5),
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
          child: Container(
            height: 142,
            decoration: BoxDecoration(
              color: dark ? const Color(0xff232323) : QChatColors.white,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(
                color: qchatLine(context).withValues(alpha: .9),
                width: .7,
              ),
            ),
            child: Column(
              children: [
                Expanded(
                  child: Focus(
                    onKeyEvent: (node, event) {
                      if (event is KeyDownEvent &&
                          event.logicalKey == LogicalKeyboardKey.enter &&
                          !HardwareKeyboard.instance.isShiftPressed) {
                        _send();
                        return KeyEventResult.handled;
                      }
                      return KeyEventResult.ignored;
                    },
                    child: CupertinoTextField(
                      controller: _text,
                      focusNode: _fieldFocus,
                      maxLines: null,
                      expands: true,
                      padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
                      placeholder: '',
                      style: TextStyle(color: qchatInk(context), fontSize: 14),
                      cursorColor: QChatColors.green,
                      decoration: null,
                      onChanged: (_) => setState(() {}),
                      onSubmitted: (_) => _send(),
                    ),
                  ),
                ),
                _ComposerToolbar(
                  canSend: _text.text.trim().isNotEmpty,
                  onSend: _send,
                  onEmoji: (key) => _emojiMenu(context, key),
                  onAction: (label) =>
                      showQChatToast(context, '$label is coming soon.'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _NoChat extends StatelessWidget {
  const _NoChat();

  @override
  Widget build(BuildContext context) => Center(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          'No conversations yet',
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 15,
            fontWeight: FontWeight.w500,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          'Start a chat from Contacts, or send a message from the mobile app.',
          textAlign: TextAlign.center,
          style: TextStyle(color: qchatMuted(context), fontSize: 12),
        ),
      ],
    ),
  );
}

class _ChatHeader extends StatelessWidget {
  const _ChatHeader({required this.chat, required this.onMore});
  final QChatConversation chat;
  final ValueChanged<GlobalKey> onMore;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 56,
      padding: const EdgeInsets.only(left: 18, right: 10),
      decoration: BoxDecoration(
        border: Border(
          bottom: BorderSide(
            color: qchatLine(context).withValues(alpha: .8),
            width: .6,
          ),
        ),
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              chat.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: qchatInk(context),
                fontSize: 16,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          QChatIconButton(icon: 'chats', tooltip: 'Chat Info', onTap: () {}),
          QChatIconButton(
            icon: 'chevronDown',
            tooltip: 'Quick actions',
            iconSize: 15,
            onTap: () {},
          ),
          Builder(
            builder: (context) {
              final key = GlobalKey();
              return QChatIconButton(
                key: key,
                icon: 'more',
                tooltip: 'More',
                onTap: () => onMore(key),
              );
            },
          ),
        ],
      ),
    );
  }
}

class _MessageRow extends StatelessWidget {
  const _MessageRow({required this.message, required this.chat});
  final QChatMessage message;
  final QChatConversation chat;

  @override
  Widget build(BuildContext context) {
    final outgoing = message.outgoing;
    final avatar = chat.avatar.isEmpty
        ? WeChatSquareIcon(
            size: 36,
            kind: chat.icon == 'service' ? 'service' : 'wechat',
          )
        : QChatAvatar(size: 36, asset: chat.avatar, label: chat.title);
    final bubble = _ChatBubble(message: message, outgoing: outgoing);
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Row(
        mainAxisAlignment: outgoing
            ? MainAxisAlignment.end
            : MainAxisAlignment.start,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!outgoing) ...[avatar, const SizedBox(width: 9)],
          Flexible(
            child: Column(
              crossAxisAlignment: outgoing
                  ? CrossAxisAlignment.end
                  : CrossAxisAlignment.start,
              children: [
                if (!outgoing && message.sender.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(left: 2, bottom: 4),
                    child: Text(
                      message.sender,
                      style: TextStyle(
                        color: qchatMuted(context),
                        fontSize: 11,
                      ),
                    ),
                  ),
                bubble,
              ],
            ),
          ),
          if (outgoing) ...[const SizedBox(width: 9), avatar],
        ],
      ),
    );
  }
}

class _ChatBubble extends StatelessWidget {
  const _ChatBubble({required this.message, required this.outgoing});
  final QChatMessage message;
  final bool outgoing;

  @override
  Widget build(BuildContext context) {
    final dark = qchatDark(context);
    final color = outgoing
        ? (dark ? QChatColors.bubbleDark : QChatColors.bubble)
        : (dark ? const Color(0xff2c2c2c) : QChatColors.white);
    final ink = dark && !outgoing ? QChatColors.darkInk : QChatColors.ink;
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 520),
      child: CustomPaint(
        painter: _BubblePainter(
          color: color,
          outgoing: outgoing,
          border: !outgoing && !dark
              ? qchatLine(context).withValues(alpha: .65)
              : null,
        ),
        child: Padding(
          padding: EdgeInsets.fromLTRB(
            outgoing ? 12 : 14,
            9,
            outgoing ? 14 : 12,
            9,
          ),
          child: Text(
            message.text,
            style: TextStyle(color: ink, fontSize: 14, height: 1.4),
          ),
        ),
      ),
    );
  }
}

class _BubblePainter extends CustomPainter {
  const _BubblePainter({
    required this.color,
    required this.outgoing,
    this.border,
  });
  final Color color;
  final bool outgoing;
  final Color? border;

  @override
  void paint(Canvas canvas, Size size) {
    const radius = 4.0;
    const tail = 5.0;
    final body = RRect.fromRectAndCorners(
      Rect.fromLTWH(outgoing ? 0 : tail, 0, size.width - tail, size.height),
      topLeft: const Radius.circular(radius),
      topRight: const Radius.circular(radius),
      bottomLeft: const Radius.circular(radius),
      bottomRight: const Radius.circular(radius),
    );
    canvas.drawRRect(body, Paint()..color = color);
    final path = Path();
    if (outgoing) {
      path
        ..moveTo(size.width - tail, 10)
        ..lineTo(size.width, 14)
        ..lineTo(size.width - tail, 18)
        ..close();
    } else {
      path
        ..moveTo(tail, 10)
        ..lineTo(0, 14)
        ..lineTo(tail, 18)
        ..close();
    }
    canvas.drawPath(path, Paint()..color = color);
    if (border != null) {
      canvas.drawRRect(
        body,
        Paint()
          ..color = border!
          ..style = PaintingStyle.stroke
          ..strokeWidth = .6,
      );
    }
  }

  @override
  bool shouldRepaint(_BubblePainter oldDelegate) =>
      oldDelegate.color != color || oldDelegate.outgoing != outgoing;
}

class _EmptyChat extends StatelessWidget {
  const _EmptyChat({required this.isTransfer});
  final bool isTransfer;

  @override
  Widget build(BuildContext context) => Center(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        WeChatMark(
          size: 92,
          color: qchatDark(context)
              ? QChatColors.white.withValues(alpha: .08)
              : const Color(0xffe8e8e8),
        ),
        if (isTransfer) ...[
          const SizedBox(height: 16),
          Text(
            'Send files to yourself here',
            style: TextStyle(color: qchatMuted(context), fontSize: 13),
          ),
        ],
      ],
    ),
  );
}

class _ComposerToolbar extends StatelessWidget {
  const _ComposerToolbar({
    required this.canSend,
    required this.onSend,
    required this.onEmoji,
    required this.onAction,
  });

  final bool canSend;
  final VoidCallback onSend;
  final ValueChanged<GlobalKey> onEmoji;
  final ValueChanged<String> onAction;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 38,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 7),
        child: Row(
          children: [
            Builder(
              builder: (context) {
                final key = GlobalKey();
                return QChatIconButton(
                  key: key,
                  icon: 'smile',
                  tooltip: 'Emoji',
                  onTap: () => onEmoji(key),
                );
              },
            ),
            QChatIconButton(
              icon: 'folder',
              tooltip: 'Send file',
              onTap: () => onAction('File transfer'),
            ),
            QChatIconButton(
              icon: 'scissors',
              tooltip: 'Screenshot',
              onTap: () => onAction('Screenshot'),
            ),
            QChatIconButton(
              icon: 'mic',
              tooltip: 'Voice message',
              onTap: () => onAction('Voice message'),
            ),
            const Spacer(),
            QChatButton(
              text: 'Send',
              primary: canSend,
              enabled: canSend,
              height: 28,
              width: 62,
              padding: EdgeInsets.zero,
              onTap: onSend,
            ),
            const SizedBox(width: 3),
          ],
        ),
      ),
    );
  }
}
