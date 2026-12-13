import 'package:file_selector/file_selector.dart';
import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/media/qchat_media.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../data/app_model.dart';
import '../../data/qchat_models.dart';
import '../contacts/contacts_page.dart';
import '../../core/localization/strings.dart';
import 'call_record.dart';

/// Text for a message when it is quoted (reply bar, reply block in a bubble).
/// Calls and recalled messages must never leak their raw payload or the
/// English fallback text.
String _messageSummary(BuildContext context, QChatMessage message) {
  if (message.recalled) return tr(context, 'Message recalled');
  if (message.kind == QChatMessageKind.call && message.call != null) {
    return callRecordPreview(context, message.call!);
  }
  return message.text;
}

class ChatsSidebar extends StatelessWidget {
  const ChatsSidebar({super.key, required this.model});
  final AppModel model;

  Future<void> _plusMenu(BuildContext context, GlobalKey anchor) async {
    final value = await showQChatMenu<String>(
      context,
      anchorKey: anchor,
      items: [
        QChatMenuItem(
          label: tr(context, 'Start Group Chat'),
          value: 'group',
          icon: 'contacts',
        ),
        QChatMenuItem(
          label: tr(context, 'Add Contacts'),
          value: 'add',
          icon: 'plus',
        ),
        QChatMenuItem(
          label: tr(context, 'Scan QR Code'),
          value: 'scan',
          icon: 'scan',
        ),
      ],
      width: 190,
      alignRight: true,
    );
    if (value == null || !context.mounted) return;
    switch (value) {
      case 'group':
        await showQChatDialog<void>(
          context,
          title: tr(context, 'Start Group Chat'),
          width: 420,
          content: _StartGroupBody(model: model),
        );
      case 'add':
        await showAddContactDialog(context, model);
      case 'scan':
        showQChatToast(
          context,
          tr(
            context,
            'Scanning a QChat QR code needs a camera and is not available in '
            'this desktop build.',
          ),
        );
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
                  hint: tr(context, 'Search'),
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
                    tr(context, 'No conversations'),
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
    final tint = qchatHover(context).withValues(alpha: .6);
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
              : (_hover ? tint : tint.withValues(alpha: 0)),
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
                            trDate(context, chat.time),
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
                            chat.callPreview == null
                                ? trPreview(context, chat.preview)
                                : callRecordPreview(context, chat.callPreview!),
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
      mediaId: conversation.avatarId,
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
  QChatMessage? _replyTo;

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
    widget.model.sendMessage(chat.id, text, replyToId: _replyTo?.id ?? '');
    _text.clear();
    setState(() => _replyTo = null);
    _fieldFocus.requestFocus();
    _scrollToBottom();
  }

  void _replyToMessage(QChatMessage message) {
    setState(() => _replyTo = message);
    _fieldFocus.requestFocus();
  }

  Future<void> _messageMenu(QChatMessage message, Offset position) async {
    final chat = widget.model.selectedConversation;
    if (chat == null || message.kind == QChatMessageKind.system) return;
    final value = await showQChatMenuAt<String>(
      context,
      position: position,
      width: 188,
      items: [
        QChatMenuItem(label: tr(context, 'Copy'), value: 'copy', icon: 'file'),
        QChatMenuItem(
          label: tr(context, 'Reply'),
          value: 'reply',
          icon: 'reply',
        ),
        QChatMenuItem(
          label: message.favorite
              ? tr(context, 'Remove Favorite')
              : tr(context, 'Add to Favorites'),
          value: 'favorite',
          icon: 'star',
        ),
        QChatMenuItem(
          label: tr(context, 'Forward'),
          value: 'forward',
          icon: 'forward',
        ),
        if (message.outgoing)
          QChatMenuItem(
            label: tr(context, 'Recall'),
            value: 'recall',
            icon: 'undo',
            danger: true,
          ),
        QChatMenuItem(
          label: tr(context, 'Delete'),
          value: 'delete',
          icon: 'trash',
          danger: true,
        ),
      ],
    );
    if (value == null || !mounted) return;
    final model = widget.model;
    switch (value) {
      case 'copy':
        await Clipboard.setData(ClipboardData(text: message.text));
        if (mounted) {
          showQChatToast(context, tr(context, 'Copied to the clipboard.'));
        }
      case 'reply':
        _replyToMessage(message);
      case 'favorite':
        await model.favoriteMessage(message.id, !message.favorite);
      case 'forward':
        final target = await _pickForwardTarget();
        if (target != null) {
          await model.forwardMessage(message.id, target);
          if (mounted) {
            showQChatToast(context, tr(context, 'Message forwarded.'));
          }
        }
      case 'recall':
        final ok = await showQChatConfirm(
          context,
          title: tr(context, 'Recall Message'),
          message: tr(
            context,
            'This removes the message for everyone in the chat.',
          ),
          confirmLabel: tr(context, 'Recall'),
          danger: true,
        );
        if (ok) await model.recallMessage(chat.id, message.id);
      case 'delete':
        final ok = await showQChatConfirm(
          context,
          title: tr(context, 'Delete Message'),
          message: tr(context, 'Delete this message from your account?'),
          confirmLabel: tr(context, 'Delete'),
          danger: true,
        );
        if (ok) await model.deleteMessage(chat.id, message.id);
    }
  }

  Future<String?> _pickForwardTarget() async {
    final conversations = widget.model.conversations
        .where((c) => c.id != widget.model.selectedChatId)
        .toList(growable: false);
    if (conversations.isEmpty) {
      showQChatToast(
        context,
        tr(context, 'There is no other chat to forward to.'),
      );
      return null;
    }
    final target = await showQChatDialog<String>(
      context,
      title: tr(context, 'Forward To'),
      width: 360,
      content: SizedBox(
        height: 272,
        child: ListView.builder(
          padding: EdgeInsets.zero,
          itemCount: conversations.length,
          itemBuilder: (context, index) {
            final chat = conversations[index];
            return QChatPressable(
              borderRadius: BorderRadius.circular(6),
              hoverColor: qchatHover(context),
              onTap: () => Navigator.of(context).pop(chat.id),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
              child: Row(
                children: [
                  _ConversationAvatar(conversation: chat, size: 34),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      chat.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: qchatInk(context), fontSize: 13),
                    ),
                  ),
                ],
              ),
            );
          },
        ),
      ),
      actions: [
        QChatDialogAction<String>(label: tr(context, 'Cancel'), value: ''),
      ],
    );
    return target == null || target.isEmpty ? null : target;
  }

  Future<void> _pickAttachment({required bool image}) async {
    final chat = widget.model.selectedConversation;
    if (chat == null) return;
    final typeGroup = XTypeGroup(
      label: image ? tr(context, 'Images') : tr(context, 'Files'),
      extensions: image
          ? const ['jpg', 'jpeg', 'png', 'gif', 'webp']
          : const [
              'pdf',
              'mp4',
              'mov',
              'm4v',
              'webm',
              'mkv',
              'avi',
              '3gp',
              'm4a',
              'mp3',
            ],
    );
    XFile? file;
    try {
      file = await openFile(acceptedTypeGroups: [typeGroup]);
    } catch (_) {
      if (mounted) {
        showQChatToast(
          context,
          tr(context, 'The file chooser is unavailable.'),
        );
      }
      return;
    }
    if (file == null) return;
    final bytes = await file.readAsBytes();
    if (!mounted) return;
    final mime = file.mimeType ?? _mimeFor(file.name, image: image);
    final error = await widget.model.sendMedia(
      chatId: chat.id,
      bytes: bytes,
      name: file.name,
      mime: mime,
      kind: _kindFor(mime),
      replyToId: _replyTo?.id ?? '',
    );
    if (!mounted) return;
    if (error != null) {
      showQChatToast(context, error);
      return;
    }
    setState(() => _replyTo = null);
    _scrollToBottom();
  }

  static String _mimeFor(String name, {required bool image}) {
    final parts = name.toLowerCase().split('.');
    final extension = parts.length > 1 ? parts.last : '';
    return switch (extension) {
      'jpg' || 'jpeg' => 'image/jpeg',
      'png' => 'image/png',
      'gif' => 'image/gif',
      'webp' => 'image/webp',
      'mp4' => 'video/mp4',
      'mov' => 'video/quicktime',
      'm4v' => 'video/x-m4v',
      'webm' => 'video/webm',
      'mkv' => 'video/x-matroska',
      'avi' => 'video/x-msvideo',
      '3gp' => 'video/3gpp',
      'm4a' => 'audio/mp4',
      'mp3' => 'audio/mpeg',
      'pdf' => 'application/pdf',
      _ => image ? 'image/jpeg' : 'application/octet-stream',
    };
  }

  static String _kindFor(String mime) {
    if (mime.startsWith('image/')) return 'IMAGE';
    if (mime.startsWith('video/')) return 'VIDEO';
    if (mime.startsWith('audio/')) return 'AUDIO';
    return 'FILE';
  }

  Future<void> _moreMenu(BuildContext context, GlobalKey anchor) async {
    final value = await showQChatMenu<String>(
      context,
      anchorKey: anchor,
      alignRight: true,
      width: 200,
      items: [
        QChatMenuItem(
          label: tr(context, 'Search in Chat'),
          value: 'search',
          icon: 'search',
        ),
        QChatMenuItem(
          label: tr(context, 'Chat Files'),
          value: 'files',
          icon: 'folder',
        ),
        QChatMenuItem(
          label: tr(context, 'Add to Favorites'),
          value: 'favorite',
          icon: 'star',
        ),
        QChatMenuItem(
          label: tr(context, 'Clear Chat History'),
          value: 'clear',
          icon: 'trash',
          danger: true,
        ),
      ],
    );
    if (value == null || !context.mounted) return;
    final chat = widget.model.selectedConversation;
    if (chat == null) return;
    switch (value) {
      case 'search':
        await _openSearch(chat);
      case 'files':
        await _showChatFiles(chat);
      case 'favorite':
        final outgoing = chat.messages.lastWhere(
          (m) => m.outgoing,
          orElse: () => chat.messages.isEmpty
              ? QChatMessage(id: '', text: '', outgoing: false, time: '')
              : chat.messages.last,
        );
        if (outgoing.id.isEmpty) {
          showQChatToast(
            context,
            tr(context, 'There is no message to favourite.'),
          );
        } else {
          await widget.model.favoriteMessage(outgoing.id, true);
          if (context.mounted) {
            showQChatToast(context, tr(context, 'Added to Favorites.'));
          }
        }
      case 'clear':
        final ok = await showQChatConfirm(
          context,
          title: tr(context, 'Clear Chat History'),
          message: tr(
            context,
            'Every message in this chat will be removed from this PC.',
          ),
          confirmLabel: tr(context, 'Clear'),
          danger: true,
        );
        if (ok) widget.model.clearChat(chat.id);
    }
  }

  Future<void> _quickMenu(GlobalKey anchor) async {
    final chat = widget.model.selectedConversation;
    if (chat == null) return;
    final value = await showQChatMenu<String>(
      context,
      anchorKey: anchor,
      alignRight: true,
      width: 210,
      items: [
        QChatMenuItem(
          label: chat.pinned
              ? tr(context, 'Unpin Chat')
              : tr(context, 'Pin Chat'),
          value: 'pin',
          icon: 'pin',
        ),
        QChatMenuItem(
          label: chat.muted
              ? tr(context, 'Unmute Notifications')
              : tr(context, 'Mute Notifications'),
          value: 'mute',
          icon: chat.muted ? 'volume' : 'volumeOff',
        ),
        QChatMenuItem(
          label: tr(context, 'Mark as Unread'),
          value: 'unread',
          icon: 'message',
        ),
        QChatMenuItem(
          label: tr(context, 'Hide Chat'),
          value: 'hide',
          icon: 'eyeOff',
        ),
        QChatMenuItem(
          label: tr(context, 'Delete Chat'),
          value: 'delete',
          icon: 'trash',
          danger: true,
        ),
      ],
    );
    if (value == null || !mounted) return;
    final model = widget.model;
    switch (value) {
      case 'pin':
        await model.setChatPinned(chat.id, !chat.pinned);
      case 'mute':
        await model.setChatMuted(chat.id, !chat.muted);
      case 'unread':
        await model.markChatUnread(chat.id);
      case 'hide':
        await model.hideChat(chat.id);
      case 'delete':
        final ok = await showQChatConfirm(
          context,
          title: tr(context, 'Delete Chat'),
          message: tr(
            context,
            'This removes the chat from this PC. The other member keeps '
            'their copy.',
          ),
          confirmLabel: tr(context, 'Delete'),
          danger: true,
        );
        if (ok) await model.deleteChat(chat.id);
    }
  }

  Future<void> _openInfo(QChatConversation chat) => showQChatDialog<void>(
    context,
    title: tr(context, 'Chat Info'),
    width: 400,
    content: _ChatInfoBody(model: widget.model, chat: chat),
  );

  Future<void> _openSearch(QChatConversation chat) => showQChatDialog<void>(
    context,
    title: tr(context, 'Search in Chat'),
    width: 440,
    content: _ChatSearchBody(model: widget.model, conversationId: chat.id),
  );

  Future<void> _showChatFiles(QChatConversation chat) async {
    final files = chat.messages
        .where(
          (m) =>
              m.kind == QChatMessageKind.file ||
              m.kind == QChatMessageKind.image ||
              m.kind == QChatMessageKind.video ||
              m.kind == QChatMessageKind.voice,
        )
        .toList(growable: false);
    await showQChatDialog<void>(
      context,
      title: tr(context, 'Chat Files'),
      width: 400,
      message: files.isEmpty
          ? tr(context, 'No media or files in this chat yet.')
          : null,
      content: files.isEmpty
          ? null
          : SizedBox(
              height: 260,
              child: ListView.builder(
                padding: EdgeInsets.zero,
                itemCount: files.length,
                itemBuilder: (context, index) {
                  final file = files[index];
                  return Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      children: [
                        QChatIcon(
                          switch (file.kind) {
                            QChatMessageKind.image => 'image',
                            QChatMessageKind.video => 'video',
                            QChatMessageKind.voice => 'mic',
                            _ => 'file',
                          },
                          size: 16,
                          color: qchatSecondary(context),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            file.text,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: qchatInk(context),
                              fontSize: 12.5,
                            ),
                          ),
                        ),
                        Text(
                          trDate(context, file.time),
                          style: TextStyle(
                            color: qchatMuted(context),
                            fontSize: 11,
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
    );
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

  Future<void> _openStickers(BuildContext context, String chatId) async {
    final model = widget.model;
    if (model.isRemote) await model.loadStickers();
    if (!context.mounted) return;
    await showQChatDialog<void>(
      context,
      title: tr(context, 'Stickers'),
      width: 452,
      content: _StickerPicker(
        model: model,
        onPick: (sticker) {
          model.sendSticker(chatId, sticker);
          Navigator.of(context).pop();
        },
      ),
      actions: [
        QChatDialogAction<String>(label: tr(context, 'Close'), value: 'close'),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final chat = model.selectedConversation;
    if (chat == null) return const _NoChat();
    if (_lastChatId != chat.id) {
      _lastChatId = chat.id;
      _lastMessageCount = chat.messages.length;
      _replyTo = null;
      _scrollToBottom();
    } else if (_lastMessageCount != chat.messages.length) {
      _lastMessageCount = chat.messages.length;
      _scrollToBottom();
    }
    final dark = qchatDark(context);
    final isTransfer = chat.kind == QChatConversationKind.selfFileTransfer;
    final wallpaper = _parseWallpaper(chat.wallpaperColor);
    return Column(
      children: [
        _ChatHeader(
          chat: chat,
          onInfo: () => _openInfo(chat),
          onQuick: _quickMenu,
          onMore: (key) => _moreMenu(context, key),
        ),
        Expanded(
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (wallpaper != null) ColoredBox(color: wallpaper),
              // Mobile stores an image wallpaper as a media id; draw it cover
              // so the PC pane shows the same background as the phone.
              if (chat.wallpaperMediaId.isNotEmpty)
                QChatMediaImage(
                  id: chat.wallpaperMediaId,
                  fit: BoxFit.cover,
                  placeholder: const SizedBox.shrink(),
                ),
              chat.messages.isEmpty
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
                        if (message.kind == QChatMessageKind.system) {
                          return _SystemMessage(
                            text: message.text,
                            time: message.time,
                          );
                        }
                        return Column(
                          children: [
                            if (showTime)
                              Padding(
                                padding: const EdgeInsets.only(
                                  bottom: 12,
                                  top: 3,
                                ),
                                child: Text(
                                  trDate(context, message.time),
                                  style: TextStyle(
                                    color: qchatMuted(context),
                                    fontSize: 11,
                                  ),
                                ),
                              ),
                            _MessageRow(
                              message: message,
                              chat: chat,
                              model: model,
                              onMenu: (position) =>
                                  _messageMenu(message, position),
                              onReply: () => _replyToMessage(message),
                            ),
                          ],
                        );
                      },
                    ),
            ],
          ),
        ),
        if (model.lastError != null)
          Container(
            width: double.infinity,
            color: const Color(0xfffff4e5),
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 6),
            child: Text(
              tr(context, model.lastError!),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Color(0xff8a5200), fontSize: 11.5),
            ),
          ),
        if (_replyTo case final reply?)
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 0, 14, 8),
            child: Container(
              padding: const EdgeInsets.fromLTRB(10, 7, 6, 7),
              decoration: BoxDecoration(
                color: qchatFill(context),
                borderRadius: BorderRadius.circular(6),
                border: Border(
                  left: BorderSide(color: QChatColors.green, width: 2.5),
                ),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          reply.outgoing
                              ? tr(context, 'Replying to yourself')
                              : tr(context, 'Reply'),
                          style: const TextStyle(
                            color: QChatColors.green,
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          _messageSummary(context, reply),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: qchatSecondary(context),
                            fontSize: 11.5,
                          ),
                        ),
                      ],
                    ),
                  ),
                  QChatIconButton(
                    icon: 'close',
                    size: 26,
                    iconSize: 14,
                    onTap: () => setState(() => _replyTo = null),
                  ),
                ],
              ),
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
                      // An empty placeholder still counts as a decoration in
                      // Cupertino, which centres the text vertically. Keep it
                      // unset and pin the caret to the top-left of the box.
                      textAlignVertical: TextAlignVertical.top,
                      padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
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
                  onSticker: () => _openStickers(context, chat.id),
                  onImage: () => _pickAttachment(image: true),
                  onFile: () => _pickAttachment(image: false),
                  onAction: (label) => showQChatToast(
                    context,
                    trf(context, '{label} is coming soon.', {
                      'label': tr(context, label),
                    }),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  static Color? _parseWallpaper(String value) {
    final raw = value.trim().replaceFirst('#', '');
    if (raw.length != 6 && raw.length != 8) return null;
    final parsed = int.tryParse(raw, radix: 16);
    if (parsed == null) return null;
    return Color(raw.length == 6 ? 0xff000000 | parsed : parsed);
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
          tr(context, 'No conversations yet'),
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 15,
            fontWeight: FontWeight.w500,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          tr(
            context,
            'Start a chat from Contacts, or send a message from the mobile app.',
          ),
          textAlign: TextAlign.center,
          style: TextStyle(color: qchatMuted(context), fontSize: 12),
        ),
      ],
    ),
  );
}

class _ChatHeader extends StatelessWidget {
  const _ChatHeader({
    required this.chat,
    required this.onInfo,
    required this.onQuick,
    required this.onMore,
  });

  final QChatConversation chat;
  final VoidCallback onInfo;
  final ValueChanged<GlobalKey> onQuick;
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
          if (chat.pinned)
            Padding(
              padding: const EdgeInsets.only(right: 6),
              child: QChatTooltip(
                message: tr(context, 'Pinned'),
                child: QChatIcon('pin', size: 15, color: qchatMuted(context)),
              ),
            ),
          QChatIconButton(
            icon: 'chats',
            tooltip: tr(context, 'Chat Info'),
            onTap: onInfo,
          ),
          Builder(
            builder: (context) {
              final key = GlobalKey();
              return QChatIconButton(
                key: key,
                icon: 'chevronDown',
                tooltip: tr(context, 'Quick actions'),
                iconSize: 15,
                onTap: () => onQuick(key),
              );
            },
          ),
          Builder(
            builder: (context) {
              final key = GlobalKey();
              return QChatIconButton(
                key: key,
                icon: 'more',
                tooltip: tr(context, 'More'),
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
  const _MessageRow({
    required this.message,
    required this.chat,
    required this.model,
    required this.onMenu,
    required this.onReply,
  });

  final QChatMessage message;
  final QChatConversation chat;
  final AppModel model;
  final ValueChanged<Offset> onMenu;
  final VoidCallback onReply;

  @override
  Widget build(BuildContext context) {
    final outgoing = message.outgoing;
    // Outgoing bubbles belong to the signed-in account, so they must show the
    // account's own avatar instead of the conversation avatar (which is the
    // other member's picture). Group messages use the sender's picture too.
    final sender = !outgoing && message.senderId.isNotEmpty
        ? model.contacts.where((c) => c.id == message.senderId).firstOrNull
        : null;
    final avatarAsset = outgoing
        ? model.selfAvatarAsset
        : (sender?.avatar ?? chat.avatar);
    final avatarId = outgoing
        ? model.selfAvatarId
        : (sender?.avatarId ?? chat.avatarId);
    final avatarLabel = outgoing
        ? model.selfName
        : (sender?.name ?? chat.title);
    final avatar = avatarAsset.isEmpty && avatarId.isEmpty
        ? WeChatSquareIcon(
            size: 36,
            kind: chat.icon == 'service' ? 'service' : 'wechat',
          )
        : QChatAvatar(
            key: ValueKey('message-avatar-${message.id}'),
            size: 36,
            asset: avatarAsset,
            mediaId: avatarId,
            label: avatarLabel,
          );
    final reply = message.replyToId.isEmpty
        ? null
        : chat.messages.where((m) => m.id == message.replyToId).firstOrNull;
    final bubble = _ChatBubble(
      message: message,
      model: model,
      outgoing: outgoing,
      replyText: reply == null ? '' : _messageSummary(context, reply),
      onMenu: onMenu,
      onReply: onReply,
    );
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
                if (outgoing && _statusLabel(context, message) != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 3, right: 3),
                    child: Text(
                      _statusLabel(context, message)!,
                      style: TextStyle(
                        color: message.status == QChatMessageStatus.failed
                            ? QChatColors.red
                            : qchatMuted(context),
                        fontSize: 10,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (outgoing) ...[const SizedBox(width: 9), avatar],
        ],
      ),
    );
  }

  static String? _statusLabel(BuildContext context, QChatMessage message) =>
      switch (message.status) {
        QChatMessageStatus.sending => tr(context, 'Sending…'),
        QChatMessageStatus.failed => tr(context, 'Not sent'),
        QChatMessageStatus.read => tr(context, 'Read'),
        QChatMessageStatus.delivered => tr(context, 'Delivered'),
        QChatMessageStatus.sent => null,
      };
}

class _ChatBubble extends StatelessWidget {
  const _ChatBubble({
    required this.message,
    required this.model,
    required this.outgoing,
    required this.replyText,
    required this.onMenu,
    required this.onReply,
  });

  final QChatMessage message;
  final AppModel model;
  final bool outgoing;
  final String replyText;
  final ValueChanged<Offset> onMenu;
  final VoidCallback onReply;

  bool get _isMedia =>
      message.mediaId.isNotEmpty &&
      (message.kind == QChatMessageKind.image ||
          message.kind == QChatMessageKind.video ||
          message.kind == QChatMessageKind.sticker);

  @override
  Widget build(BuildContext context) {
    final dark = qchatDark(context);
    final color = outgoing
        ? (dark ? QChatColors.bubbleDark : QChatColors.bubble)
        : (dark ? const Color(0xff2c2c2c) : QChatColors.white);
    final ink = dark && !outgoing ? QChatColors.darkInk : QChatColors.ink;
    final border = !outgoing && !dark
        ? qchatLine(context).withValues(alpha: .65)
        : null;
    final reply = replyText.trim();

    Widget bubble;
    if (_isMedia) {
      bubble = ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 280),
        child: _MediaBubble(model: model, message: message),
      );
    } else if (message.kind == QChatMessageKind.call && message.call != null) {
      final record = message.call!;
      bubble = _PaintedBubble(
        color: color,
        border: border,
        outgoing: outgoing,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            QChatIcon(
              record.video ? 'video' : 'phone',
              size: 22,
              color: record.missed ? QChatColors.red : QChatColors.green,
            ),
            const SizedBox(width: 9),
            Flexible(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    callRecordTitle(context, record),
                    style: TextStyle(
                      color: ink,
                      fontSize: 14,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    callRecordStatus(context, record),
                    style: TextStyle(
                      color: record.missed
                          ? QChatColors.red
                          : outgoing && !dark
                          ? QChatColors.ink.withValues(alpha: .62)
                          : (dark
                                ? QChatColors.darkMuted
                                : qchatMuted(context)),
                      fontSize: 11.5,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    } else if (message.kind == QChatMessageKind.file &&
        message.mediaId.isNotEmpty) {
      bubble = _PaintedBubble(
        color: color,
        border: border,
        outgoing: outgoing,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            QChatIcon('file', size: 30, color: QChatColors.blue),
            const SizedBox(width: 10),
            Flexible(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    message.text,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: ink, fontSize: 13),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    tr(context, 'File'),
                    style: TextStyle(
                      color: dark ? QChatColors.darkMuted : qchatMuted(context),
                      fontSize: 10.5,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    } else {
      bubble = _PaintedBubble(
        color: message.recalled && !outgoing
            ? (dark ? const Color(0xff2c2c2c) : QChatColors.white)
            : color,
        border: border,
        outgoing: outgoing,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (reply.isNotEmpty && !message.recalled)
              Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.fromLTRB(8, 4, 8, 4),
                decoration: BoxDecoration(
                  color: QChatColors.black.withValues(alpha: .05),
                  border: const Border(
                    left: BorderSide(color: QChatColors.green, width: 2),
                  ),
                ),
                child: Text(
                  reply,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: dark
                        ? QChatColors.darkSecondary
                        : qchatSecondary(context),
                    fontSize: 11.5,
                  ),
                ),
              ),
            Text(
              message.recalled ? tr(context, 'Message recalled') : message.text,
              style: TextStyle(
                color: message.recalled
                    ? (dark ? QChatColors.darkMuted : qchatMuted(context))
                    : ink,
                fontSize: 14,
                height: 1.4,
                fontStyle: message.recalled
                    ? FontStyle.italic
                    : FontStyle.normal,
              ),
            ),
          ],
        ),
      );
    }

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onSecondaryTapDown: (details) => onMenu(details.globalPosition),
      onLongPressStart: (details) => onMenu(details.globalPosition),
      onDoubleTap: message.recalled ? null : onReply,
      child: bubble,
    );
  }
}

/// A bubble drawn with the WeChat tail, wrapping [child].
class _PaintedBubble extends StatelessWidget {
  const _PaintedBubble({
    required this.color,
    required this.border,
    required this.outgoing,
    required this.child,
  });

  final Color color;
  final Color? border;
  final bool outgoing;
  final Widget child;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
    constraints: const BoxConstraints(maxWidth: 520),
    child: CustomPaint(
      painter: _BubblePainter(color: color, outgoing: outgoing, border: border),
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          outgoing ? 12 : 14,
          9,
          outgoing ? 14 : 12,
          9,
        ),
        child: child,
      ),
    ),
  );
}

/// Loads a photo (or shows a video still) from the media cache.
class _MediaBubble extends StatefulWidget {
  const _MediaBubble({required this.model, required this.message});
  final AppModel model;
  final QChatMessage message;

  @override
  State<_MediaBubble> createState() => _MediaBubbleState();
}

class _MediaBubbleState extends State<_MediaBubble> {
  Uint8List? _bytes;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _bytes = widget.model.mediaBytes(widget.message.mediaId);
    _loading = _bytes == null;
    if (_bytes == null) _load();
  }

  Future<void> _load() async {
    final loaded = await widget.model.loadMedia(widget.message.mediaId);
    if (!mounted) return;
    setState(() {
      _bytes = loaded;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final bytes = _bytes ?? widget.model.mediaBytes(widget.message.mediaId);
    final video = widget.message.kind == QChatMessageKind.video;
    final sticker = widget.message.kind == QChatMessageKind.sticker;
    if (bytes == null) {
      return Container(
        width: sticker ? 96 : 208,
        height: sticker ? 96 : 128,
        decoration: BoxDecoration(
          color: qchatFill(context),
          borderRadius: BorderRadius.circular(4),
          border: Border.all(color: qchatLine(context), width: .6),
        ),
        child: Center(
          child: _loading
              ? const QChatSpinner(size: 18)
              : QChatIcon(
                  video
                      ? 'video'
                      : sticker
                      ? 'sticker'
                      : 'image',
                  size: 24,
                  color: qchatMuted(context),
                ),
        ),
      );
    }
    if (sticker) {
      return Image.memory(
        bytes,
        width: 112,
        height: 112,
        fit: BoxFit.contain,
        gaplessPlayback: true,
        errorBuilder: (_, _, _) => SizedBox(
          width: 96,
          height: 96,
          child: Center(
            child: QChatIcon('sticker', size: 24, color: qchatMuted(context)),
          ),
        ),
      );
    }
    return ClipRRect(
      borderRadius: BorderRadius.circular(4),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Image.memory(
            bytes,
            width: 240,
            fit: BoxFit.cover,
            gaplessPlayback: true,
            errorBuilder: (_, _, _) => Container(
              width: 208,
              height: 128,
              color: qchatFill(context),
              child: Center(
                child: QChatIcon(
                  video ? 'video' : 'image',
                  size: 24,
                  color: qchatMuted(context),
                ),
              ),
            ),
          ),
          if (video)
            Container(
              width: 46,
              height: 46,
              decoration: const BoxDecoration(
                color: QChatColors.black38,
                shape: BoxShape.circle,
              ),
              child: const Center(
                child: QChatIcon('play', size: 20, color: QChatColors.white),
              ),
            ),
        ],
      ),
    );
  }
}

class _SystemMessage extends StatelessWidget {
  const _SystemMessage({required this.text, required this.time});
  final String text;
  final String time;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: Center(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: qchatFill(context),
          borderRadius: BorderRadius.circular(4),
        ),
        child: Text(
          text,
          textAlign: TextAlign.center,
          style: TextStyle(color: qchatMuted(context), fontSize: 11),
        ),
      ),
    ),
  );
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
            tr(context, 'Send files to yourself here'),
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
    required this.onSticker,
    required this.onImage,
    required this.onFile,
    required this.onAction,
  });

  final bool canSend;
  final VoidCallback onSend;
  final ValueChanged<GlobalKey> onEmoji;
  final VoidCallback onSticker;
  final VoidCallback onImage;
  final VoidCallback onFile;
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
                  tooltip: tr(context, 'Emoji'),
                  onTap: () => onEmoji(key),
                );
              },
            ),
            QChatIconButton(
              icon: 'sticker',
              tooltip: tr(context, 'Stickers'),
              onTap: onSticker,
            ),
            QChatIconButton(
              icon: 'image',
              tooltip: tr(context, 'Send photo'),
              onTap: onImage,
            ),
            QChatIconButton(
              icon: 'folder',
              tooltip: tr(context, 'Send file'),
              onTap: onFile,
            ),
            QChatIconButton(
              icon: 'mic',
              tooltip: tr(context, 'Voice message'),
              onTap: () => onAction('Voice message'),
            ),
            const Spacer(),
            QChatButton(
              text: tr(context, 'Send'),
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

/// The panel opened from the chat header: members, pin/mute and wallpaper.
class _ChatInfoBody extends StatefulWidget {
  const _ChatInfoBody({required this.model, required this.chat});
  final AppModel model;
  final QChatConversation chat;

  @override
  State<_ChatInfoBody> createState() => _ChatInfoBodyState();
}

class _ChatInfoBodyState extends State<_ChatInfoBody> {
  static const _wallpapers = [
    '',
    'f2f2f2',
    'eef5ff',
    'fff2e6',
    'ecf8ee',
    'f7ecff',
    '2b2b2b',
  ];

  QChatConversation get chat => widget.chat;
  bool get _group => chat.kind == QChatConversationKind.group;
  bool _wallpaperBusy = false;

  Future<void> _chooseWallpaperImage() async {
    final typeGroup = XTypeGroup(
      label: tr(context, 'Images'),
      extensions: const ['jpg', 'jpeg', 'png', 'gif', 'webp'],
    );
    XFile? file;
    try {
      file = await openFile(acceptedTypeGroups: [typeGroup]);
    } catch (_) {
      if (mounted) {
        showQChatToast(
          context,
          tr(context, 'The file chooser is unavailable.'),
        );
      }
      return;
    }
    if (file == null || !mounted) return;
    final bytes = await file.readAsBytes();
    if (!mounted) return;
    setState(() => _wallpaperBusy = true);
    final error = await widget.model.setChatWallpaperImage(
      chat.id,
      bytes: bytes,
      name: file.name,
      mime: file.mimeType ?? 'image/jpeg',
    );
    if (!mounted) return;
    setState(() => _wallpaperBusy = false);
    if (error != null) {
      showQChatToast(context, error);
      return;
    }
    showQChatToast(context, tr(context, 'Chat wallpaper updated.'));
  }

  Future<void> _togglePinned(bool value) async {
    await widget.model.setChatPinned(chat.id, value);
    if (mounted) setState(() {});
  }

  Future<void> _toggleMuted(bool value) async {
    await widget.model.setChatMuted(chat.id, value);
    if (mounted) setState(() {});
  }

  Future<void> _rename() async {
    final title = await _promptText(
      context,
      title: tr(context, 'Rename Group'),
      initial: chat.title,
      hint: tr(context, 'Group name'),
    );
    if (title == null) return;
    final error = await widget.model.renameConversation(chat.id, title);
    if (!mounted) return;
    if (error != null) {
      showQChatToast(context, error);
      return;
    }
    setState(() {});
  }

  Future<void> _addMember() async {
    final existing = chat.members.map((m) => m.id).toSet();
    final candidates = widget.model.contacts
        .where((c) => !existing.contains(c.id))
        .toList(growable: false);
    if (candidates.isEmpty) {
      showQChatToast(
        context,
        tr(context, 'Every contact is already in this group.'),
      );
      return;
    }
    final userId = await showQChatDialog<String>(
      context,
      title: tr(context, 'Add Member'),
      width: 360,
      content: SizedBox(
        height: 260,
        child: ListView.builder(
          padding: EdgeInsets.zero,
          itemCount: candidates.length,
          itemBuilder: (context, index) {
            final contact = candidates[index];
            return QChatPressable(
              borderRadius: BorderRadius.circular(6),
              hoverColor: qchatHover(context),
              onTap: () => Navigator.of(context).pop(contact.id),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
              child: Row(
                children: [
                  QChatAvatar(
                    size: 32,
                    label: contact.name,
                    mediaId: contact.avatarId,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      contact.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: qchatInk(context), fontSize: 13),
                    ),
                  ),
                ],
              ),
            );
          },
        ),
      ),
      actions: [
        QChatDialogAction<String>(label: tr(context, 'Cancel'), value: ''),
      ],
    );
    if (userId == null || userId.isEmpty || !mounted) return;
    final error = await widget.model.addGroupMember(chat.id, userId);
    if (!mounted) return;
    if (error != null) {
      showQChatToast(context, error);
      return;
    }
    setState(() {});
  }

  Future<void> _removeMember(QChatMember member) async {
    final ok = await showQChatConfirm(
      context,
      title: tr(context, 'Remove Member'),
      message: trf(context, 'Remove {name} from this group?', {
        'name': member.name,
      }),
      confirmLabel: tr(context, 'Remove'),
      danger: true,
    );
    if (!ok || !mounted) return;
    final error = await widget.model.removeGroupMember(chat.id, member.id);
    if (!mounted) return;
    if (error != null) {
      showQChatToast(context, error);
      return;
    }
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final selfId = widget.model.me?.id ?? widget.model.api?.userId ?? '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Row(
          children: [
            QChatAvatar(
              size: 46,
              asset: chat.avatar.isEmpty ? null : chat.avatar,
              mediaId: chat.avatarId,
              label: chat.title,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    chat.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: qchatInk(context),
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    _group
                        ? trf(context, 'Group · {count} members', {
                            'count': chat.members.length,
                          })
                        : tr(context, 'Direct chat'),
                    style: TextStyle(
                      color: qchatMuted(context),
                      fontSize: 11.5,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        if (_group) ...[
          const SizedBox(height: 16),
          Row(
            children: [
              Text(
                tr(context, 'Members'),
                style: TextStyle(
                  color: qchatSecondary(context),
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const Spacer(),
              QtLinkText(
                text: tr(context, 'Rename'),
                fontSize: 12,
                onTap: _rename,
              ),
              const SizedBox(width: 14),
              QtLinkText(
                text: tr(context, 'Add member'),
                fontSize: 12,
                onTap: _addMember,
              ),
            ],
          ),
          const SizedBox(height: 8),
          SizedBox(
            height: 118,
            child: chat.members.isEmpty
                ? Center(
                    child: Text(
                      tr(context, 'No member details from the server yet.'),
                      style: TextStyle(
                        color: qchatMuted(context),
                        fontSize: 11.5,
                      ),
                    ),
                  )
                : ListView.builder(
                    padding: EdgeInsets.zero,
                    itemCount: chat.members.length,
                    itemBuilder: (context, index) {
                      final member = chat.members[index];
                      final canRemove = member.id != selfId;
                      return Padding(
                        padding: const EdgeInsets.symmetric(vertical: 3),
                        child: Row(
                          children: [
                            QChatAvatar(
                              size: 28,
                              label: member.name,
                              mediaId: member.avatarId,
                            ),
                            const SizedBox(width: 9),
                            Expanded(
                              child: Text(
                                member.id == selfId
                                    ? trf(context, '{name} (you)', {
                                        'name': member.name,
                                      })
                                    : member.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: qchatInk(context),
                                  fontSize: 12.5,
                                ),
                              ),
                            ),
                            if (member.isAdmin)
                              Padding(
                                padding: const EdgeInsets.only(right: 6),
                                child: Text(
                                  member.role == 'OWNER'
                                      ? tr(context, 'Owner')
                                      : tr(context, 'Admin'),
                                  style: TextStyle(
                                    color: qchatMuted(context),
                                    fontSize: 10,
                                  ),
                                ),
                              ),
                            if (canRemove)
                              QChatIconButton(
                                icon: 'close',
                                size: 24,
                                iconSize: 13,
                                tooltip: tr(context, 'Remove'),
                                onTap: () => _removeMember(member),
                              ),
                          ],
                        ),
                      );
                    },
                  ),
          ),
        ],
        const SizedBox(height: 14),
        QChatDivider(),
        const SizedBox(height: 6),
        _InfoSwitch(
          label: tr(context, 'Pin chat'),
          caption: tr(context, 'Keep this chat at the top of the list.'),
          value: chat.pinned,
          onChanged: _togglePinned,
        ),
        _InfoSwitch(
          label: tr(context, 'Mute notifications'),
          caption: tr(context, 'New messages arrive without a notification.'),
          value: chat.muted,
          onChanged: _toggleMuted,
        ),
        const SizedBox(height: 12),
        Text(
          tr(context, 'Chat wallpaper'),
          style: TextStyle(
            color: qchatSecondary(context),
            fontSize: 12,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            if (chat.wallpaperMediaId.isNotEmpty) ...[
              ClipRRect(
                borderRadius: BorderRadius.circular(6),
                child: SizedBox(
                  width: 38,
                  height: 38,
                  child: QChatMediaImage(
                    id: chat.wallpaperMediaId,
                    fit: BoxFit.cover,
                  ),
                ),
              ),
              const SizedBox(width: 10),
            ],
            Expanded(
              child: Text(
                chat.wallpaperMediaId.isEmpty
                    ? tr(context, 'Pick a photo from this PC.')
                    : tr(context, 'Photo wallpaper from your account.'),
                style: TextStyle(color: qchatMuted(context), fontSize: 10.5),
              ),
            ),
            QChatButton(
              text: _wallpaperBusy
                  ? tr(context, 'Uploading…')
                  : tr(context, 'Choose image'),
              height: 28,
              onTap: _wallpaperBusy ? null : _chooseWallpaperImage,
            ),
          ],
        ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 10,
          runSpacing: 8,
          children: [
            for (final value in _wallpapers)
              _WallpaperSwatch(
                value: value,
                selected:
                    chat.wallpaperMediaId.isEmpty &&
                    chat.wallpaperColor == value,
                onTap: () async {
                  await widget.model.setChatWallpaper(chat.id, value);
                  if (mounted) setState(() {});
                },
              ),
          ],
        ),
      ],
    );
  }
}

class _InfoSwitch extends StatelessWidget {
  const _InfoSwitch({
    required this.label,
    required this.caption,
    required this.value,
    required this.onChanged,
  });

  final String label;
  final String caption;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                style: TextStyle(color: qchatInk(context), fontSize: 12.5),
              ),
              const SizedBox(height: 2),
              Text(
                caption,
                style: TextStyle(color: qchatMuted(context), fontSize: 10.5),
              ),
            ],
          ),
        ),
        QChatSwitch(value: value, onChanged: onChanged),
      ],
    ),
  );
}

class _WallpaperSwatch extends StatelessWidget {
  const _WallpaperSwatch({
    required this.value,
    required this.selected,
    required this.onTap,
  });

  final String value;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = value.isEmpty
        ? qchatFill(context)
        : Color(0xff000000 | int.parse(value, radix: 16));
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          width: 26,
          height: 26,
          decoration: BoxDecoration(
            color: color,
            shape: BoxShape.circle,
            border: Border.all(
              color: selected ? QChatColors.green : qchatLine(context),
              width: selected ? 2 : .8,
            ),
          ),
          child: selected
              ? const Center(
                  child: QChatIcon('check', size: 13, color: QChatColors.white),
                )
              : null,
        ),
      ),
    );
  }
}

class _ChatSearchBody extends StatefulWidget {
  const _ChatSearchBody({required this.model, required this.conversationId});

  final AppModel model;
  final String conversationId;

  @override
  State<_ChatSearchBody> createState() => _ChatSearchBodyState();
}

class _ChatSearchBodyState extends State<_ChatSearchBody> {
  final _controller = TextEditingController();
  List<QChatMessage> _results = const [];
  bool _busy = false;
  int _generation = 0;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _search(String value) async {
    final generation = ++_generation;
    if (value.trim().isEmpty) {
      setState(() {
        _results = const [];
        _busy = false;
      });
      return;
    }
    setState(() => _busy = true);
    final results = await widget.model.searchMessages(
      widget.conversationId,
      value,
    );
    if (!mounted || generation != _generation) return;
    setState(() {
      _results = results;
      _busy = false;
    });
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
          placeholder: tr(context, 'Search messages'),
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
        const SizedBox(height: 10),
        SizedBox(
          height: 230,
          child: _busy
              ? const Center(child: QChatSpinner(size: 18))
              : _results.isEmpty
              ? Center(
                  child: Text(
                    query.isEmpty
                        ? tr(context, 'Type a word to search this chat.')
                        : 'No messages match "$query".',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: qchatMuted(context), fontSize: 12),
                  ),
                )
              : ListView.builder(
                  padding: EdgeInsets.zero,
                  itemCount: _results.length,
                  itemBuilder: (context, index) {
                    final message = _results[index];
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Text(
                                message.outgoing
                                    ? tr(context, 'You')
                                    : (message.sender.isEmpty
                                          ? tr(context, 'Them')
                                          : message.sender),
                                style: TextStyle(
                                  color: qchatSecondary(context),
                                  fontSize: 10.5,
                                ),
                              ),
                              const Spacer(),
                              Text(
                                trDate(context, message.time),
                                style: TextStyle(
                                  color: qchatMuted(context),
                                  fontSize: 10,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 2),
                          Text(
                            message.text,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: qchatInk(context),
                              fontSize: 12.5,
                            ),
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

/// A small single-line dialog used for renaming chats.
Future<String?> _promptText(
  BuildContext context, {
  required String title,
  String initial = '',
  String hint = '',
}) async {
  final controller = TextEditingController(text: initial);
  final result = await showQChatDialog<String>(
    context,
    title: title,
    width: 340,
    content: CupertinoTextField(
      controller: controller,
      autofocus: true,
      placeholder: hint,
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

/// Picks the contacts of a new group and creates it on the server.
class _StartGroupBody extends StatefulWidget {
  const _StartGroupBody({required this.model});
  final AppModel model;

  @override
  State<_StartGroupBody> createState() => _StartGroupBodyState();
}

class _StartGroupBodyState extends State<_StartGroupBody> {
  final _title = TextEditingController();
  final Set<String> _selected = {};
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  Future<void> _create() async {
    if (_busy) return;
    final title = _title.text.trim();
    if (title.isEmpty) {
      setState(() => _error = tr(context, 'Give the group a name.'));
      return;
    }
    if (_selected.isEmpty) {
      setState(() => _error = tr(context, 'Choose at least one contact.'));
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final error = await widget.model.createGroup(title, _selected.toList());
    if (!mounted) return;
    if (error != null) {
      setState(() {
        _busy = false;
        _error = error;
      });
      return;
    }
    Navigator.of(context).pop();
    showQChatToast(context, tr(context, 'Group created.'));
  }

  @override
  Widget build(BuildContext context) {
    final contacts = widget.model.contacts;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CupertinoTextField(
          controller: _title,
          autofocus: true,
          placeholder: tr(context, 'Group name'),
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
        const SizedBox(height: 10),
        SizedBox(
          height: 220,
          child: contacts.isEmpty
              ? Center(
                  child: Text(
                    tr(
                      context,
                      'Add contacts first, then start a group with them.',
                    ),
                    textAlign: TextAlign.center,
                    style: TextStyle(color: qchatMuted(context), fontSize: 12),
                  ),
                )
              : ListView.builder(
                  padding: EdgeInsets.zero,
                  itemCount: contacts.length,
                  itemBuilder: (context, index) {
                    final contact = contacts[index];
                    final selected = _selected.contains(contact.id);
                    return QChatPressable(
                      onTap: _busy
                          ? null
                          : () => setState(() {
                              if (selected) {
                                _selected.remove(contact.id);
                              } else {
                                _selected.add(contact.id);
                              }
                            }),
                      hoverColor: qchatHover(context).withValues(alpha: .55),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 4,
                        vertical: 6,
                      ),
                      child: Row(
                        children: [
                          QChatAvatar(
                            size: 32,
                            label: contact.name,
                            mediaId: contact.avatarId,
                            radius: 4,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              contact.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: qchatInk(context),
                                fontSize: 13,
                              ),
                            ),
                          ),
                          QChatCheckmark(selected: selected),
                        ],
                      ),
                    );
                  },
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
        Row(
          children: [
            Text(
              _selected.isEmpty
                  ? ''
                  : trf(context, '{count} selected', {
                      'count': _selected.length,
                    }),
              style: TextStyle(color: qchatMuted(context), fontSize: 11.5),
            ),
            const Spacer(),
            QChatButton(
              text: tr(context, 'Cancel'),
              height: 28,
              width: 68,
              padding: EdgeInsets.zero,
              onTap: _busy ? null : () => Navigator.of(context).pop(),
            ),
            const SizedBox(width: 8),
            QChatButton(
              text: _busy ? tr(context, 'Creating…') : tr(context, 'Create'),
              primary: true,
              enabled: !_busy,
              height: 28,
              width: 78,
              padding: EdgeInsets.zero,
              onTap: _create,
            ),
          ],
        ),
      ],
    );
  }
}

/// The sticker shelf: recently used, the library packs, and the market.
class _StickerPicker extends StatefulWidget {
  const _StickerPicker({required this.model, required this.onPick});

  final AppModel model;
  final ValueChanged<QChatSticker> onPick;

  @override
  State<_StickerPicker> createState() => _StickerPickerState();
}

class _StickerPickerState extends State<_StickerPicker> {
  /// `-1` is the recent shelf, `>= 0` indexes [AppModel.stickerPacks], and
  /// `-2` is the published market.
  int _tab = -1;

  @override
  void initState() {
    super.initState();
    if (widget.model.stickerPacks.isEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) widget.model.loadStickers(force: true);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    return ListenableBuilder(
      listenable: model,
      builder: (context, _) {
        final packs = model.stickerPacks;
        if (model.stickersLoading && packs.isEmpty) {
          return const SizedBox(
            height: 260,
            child: Center(child: QChatSpinner(size: 18)),
          );
        }
        if (packs.isEmpty && model.recentStickers.isEmpty) {
          return SizedBox(
            height: 260,
            child: Center(
              child: Text(
                tr(
                  context,
                  model.stickersError ??
                      'No sticker pack is available yet. Add one from the '
                          'market tab, or publish a pack from the mobile app.',
                ),
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: qchatMuted(context),
                  fontSize: 12,
                  height: 1.5,
                ),
              ),
            ),
          );
        }
        final List<QChatSticker> stickers = _tab == -1
            ? model.recentStickers
            : _tab >= 0 && _tab < packs.length
            ? packs[_tab].stickers
            : const [];
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              height: 34,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: EdgeInsets.zero,
                children: [
                  _StickerTab(
                    label: tr(context, 'Recent'),
                    selected: _tab == -1,
                    onTap: () => setState(() => _tab = -1),
                  ),
                  for (var i = 0; i < packs.length; i++)
                    _StickerTab(
                      label: packs[i].name,
                      selected: _tab == i,
                      onTap: () => setState(() => _tab = i),
                    ),
                  if (model.stickerMarket.isNotEmpty)
                    _StickerTab(
                      label: tr(context, 'Market'),
                      selected: _tab == -2,
                      onTap: () => setState(() => _tab = -2),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 8),
            Container(height: .6, color: qchatLine(context)),
            const SizedBox(height: 8),
            SizedBox(
              height: 236,
              child: _tab == -2
                  ? _StickerMarket(
                      model: model,
                      onAdd: (pack) => model.addStickerPack(pack),
                    )
                  : stickers.isEmpty
                  ? Center(
                      child: Text(
                        _tab == -1
                            ? tr(context, 'Stickers you send show up here.')
                            : tr(context, 'This pack has no stickers yet.'),
                        style: TextStyle(
                          color: qchatMuted(context),
                          fontSize: 12,
                        ),
                      ),
                    )
                  : GridView.builder(
                      padding: EdgeInsets.zero,
                      gridDelegate:
                          const SliverGridDelegateWithFixedCrossAxisCount(
                            crossAxisCount: 6,
                            mainAxisSpacing: 6,
                            crossAxisSpacing: 6,
                          ),
                      itemCount: stickers.length,
                      itemBuilder: (context, index) {
                        final sticker = stickers[index];
                        return QChatPressable(
                          borderRadius: BorderRadius.circular(4),
                          hoverColor: qchatHover(context).withValues(alpha: .5),
                          onTap: () => widget.onPick(sticker),
                          child: Padding(
                            padding: const EdgeInsets.all(3),
                            child: _StickerThumb(
                              model: model,
                              mediaId: sticker.mediaId,
                              size: 40,
                            ),
                          ),
                        );
                      },
                    ),
            ),
          ],
        );
      },
    );
  }
}

class _StickerTab extends StatelessWidget {
  const _StickerTab({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(right: 4),
    child: QChatPressable(
      borderRadius: BorderRadius.circular(4),
      onTap: onTap,
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: selected ? QChatColors.green : qchatSecondary(context),
              fontSize: 11.5,
              fontWeight: selected ? FontWeight.w500 : FontWeight.w400,
            ),
          ),
          const SizedBox(height: 3),
          Container(
            height: 2,
            width: 16,
            color: selected ? QChatColors.green : QChatColors.transparent,
          ),
        ],
      ),
    ),
  );
}

class _StickerMarket extends StatelessWidget {
  const _StickerMarket({required this.model, required this.onAdd});

  final AppModel model;
  final ValueChanged<QChatStickerPack> onAdd;

  @override
  Widget build(BuildContext context) {
    return ListView.builder(
      padding: EdgeInsets.zero,
      itemCount: model.stickerMarket.length,
      itemBuilder: (context, index) {
        final pack = model.stickerMarket[index];
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Row(
            children: [
              _StickerThumb(
                model: model,
                mediaId: pack.coverMediaId.isNotEmpty
                    ? pack.coverMediaId
                    : pack.stickers.isNotEmpty
                    ? pack.stickers.first.mediaId
                    : '',
                size: 34,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      pack.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: qchatInk(context),
                        fontSize: 12.5,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    Text(
                      pack.description.isEmpty
                          ? trf(context, '{count} stickers', {
                              'count': pack.stickers.length,
                            })
                          : pack.description,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: qchatMuted(context),
                        fontSize: 10.5,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (pack.added)
                Text(
                  tr(context, 'Added'),
                  style: TextStyle(color: qchatMuted(context), fontSize: 11),
                )
              else
                QChatButton(
                  text: tr(context, 'Add'),
                  height: 26,
                  width: 56,
                  padding: EdgeInsets.zero,
                  onTap: () => onAdd(pack),
                ),
            ],
          ),
        );
      },
    );
  }
}

class _StickerThumb extends StatefulWidget {
  const _StickerThumb({
    required this.model,
    required this.mediaId,
    this.size = 40,
  });

  final AppModel model;
  final String mediaId;
  final double size;

  @override
  State<_StickerThumb> createState() => _StickerThumbState();
}

class _StickerThumbState extends State<_StickerThumb> {
  Uint8List? _bytes;

  @override
  void initState() {
    super.initState();
    if (widget.mediaId.isNotEmpty) {
      _bytes = widget.model.mediaBytes(widget.mediaId);
      if (_bytes == null) _load();
    }
  }

  Future<void> _load() async {
    final bytes = await widget.model.loadMedia(widget.mediaId);
    if (!mounted) return;
    setState(() => _bytes = bytes);
  }

  @override
  Widget build(BuildContext context) {
    final bytes = _bytes ?? widget.model.mediaBytes(widget.mediaId);
    if (bytes == null) {
      return SizedBox(
        width: widget.size,
        height: widget.size,
        child: Center(
          child: QChatIcon(
            'sticker',
            size: widget.size * .5,
            color: qchatMuted(context),
          ),
        ),
      );
    }
    return Image.memory(
      bytes,
      width: widget.size,
      height: widget.size,
      fit: BoxFit.contain,
      gaplessPlayback: true,
      errorBuilder: (_, _, _) => SizedBox(
        width: widget.size,
        height: widget.size,
        child: Center(
          child: QChatIcon(
            'sticker',
            size: widget.size * .5,
            color: qchatMuted(context),
          ),
        ),
      ),
    );
  }
}
