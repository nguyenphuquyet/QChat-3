import 'package:flutter/cupertino.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../data/app_model.dart';
import '../../data/demo_data.dart';
import '../../data/qchat_models.dart';

class DiscoverSidebar extends StatelessWidget {
  const DiscoverSidebar({super.key, required this.model});
  final AppModel model;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(22, 20, 16, 18),
        child: Text(
          'Discover',
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 16,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
      _DiscoverRow(
        icon: 'moments',
        label: 'Moments',
        selected:
            model.section == AppSection.discover &&
            model.discoverSection == DiscoverSection.moments,
        onTap: () => model.setDiscoverSection(DiscoverSection.moments),
      ),
      _DiscoverRow(
        icon: 'channels',
        label: 'Channels',
        selected:
            model.section == AppSection.discover &&
            model.discoverSection == DiscoverSection.channels,
        onTap: () => model.setDiscoverSection(DiscoverSection.channels),
      ),
      _DiscoverRow(
        icon: 'search',
        label: 'Search',
        selected:
            model.section == AppSection.discover &&
            model.discoverSection == DiscoverSection.search,
        onTap: () => model.setDiscoverSection(DiscoverSection.search),
      ),
      _DiscoverRow(
        icon: 'game',
        label: 'Game',
        selected:
            model.section == AppSection.discover &&
            model.discoverSection == DiscoverSection.game,
        onTap: () => model.setDiscoverSection(DiscoverSection.game),
      ),
      _DiscoverRow(
        icon: 'miniProgram',
        label: 'Mini Programs',
        selected:
            model.section == AppSection.discover &&
            model.discoverSection == DiscoverSection.miniPrograms,
        onTap: () => model.setDiscoverSection(DiscoverSection.miniPrograms),
      ),
    ],
  );
}

class _DiscoverRow extends StatefulWidget {
  const _DiscoverRow({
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
  State<_DiscoverRow> createState() => _DiscoverRowState();
}

class _DiscoverRowState extends State<_DiscoverRow> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final selected = widget.selected;
    final color = selected ? QChatColors.white : qchatInk(context);
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: widget.onTap,
        behavior: HitTestBehavior.opaque,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 90),
          height: 47,
          color: selected
              ? QChatColors.green
              : _hover
              ? qchatHover(context).withValues(alpha: .55)
              : QChatColors.transparent,
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Row(
            children: [
              _DiscoverGlyph(kind: widget.icon, size: 20, selected: selected),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  widget.label,
                  style: TextStyle(color: color, fontSize: 14),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DiscoverGlyph extends StatelessWidget {
  const _DiscoverGlyph({
    required this.kind,
    required this.size,
    this.selected = false,
  });

  final String kind;
  final double size;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    if (selected) {
      return SizedBox.square(
        dimension: size,
        child: const Center(
          child: QChatIcon('grid', size: 18, color: QChatColors.white),
        ),
      );
    }
    final (colors, icon) = switch (kind) {
      'moments' => (const [Color(0xfff78fb3), Color(0xff9b8cff)], 'camera'),
      'channels' => (const [Color(0xffffc46b), Color(0xffff8a5b)], 'play'),
      'search' => (const [Color(0xffff9a9a), Color(0xfff05d6f)], 'search'),
      'game' => (const [Color(0xffb6a3ff), Color(0xff7b61ff)], 'game'),
      _ => (const [Color(0xff1ed47a), Color(0xff07a950)], 'grid'),
    };
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: colors,
        ),
      ),
      child: Icon(_iconData(icon), size: size * .58, color: QChatColors.white),
    );
  }

  IconData _iconData(String name) => switch (name) {
    'camera' => QChatIcon('camera').glyph,
    'play' => QChatIcon('play').glyph,
    'search' => QChatIcon('search').glyph,
    'game' => QChatIcon('game').glyph,
    _ => QChatIcon('grid').glyph,
  };
}

class DiscoverPane extends StatelessWidget {
  const DiscoverPane({super.key, required this.model});
  final AppModel model;

  @override
  Widget build(BuildContext context) => switch (model.discoverSection) {
    DiscoverSection.miniPrograms => const MiniProgramsPane(),
    DiscoverSection.moments => const MomentsPane(),
    DiscoverSection.channels => const ChannelsPane(),
    DiscoverSection.search => const DiscoverSearchPane(),
    DiscoverSection.game => const GamesPane(),
  };
}

class MiniProgramsPane extends StatefulWidget {
  const MiniProgramsPane({super.key});

  @override
  State<MiniProgramsPane> createState() => _MiniProgramsPaneState();
}

class _MiniProgramsPaneState extends State<MiniProgramsPane> {
  final _search = TextEditingController();
  final _scroll = ScrollController();
  bool _searching = false;

  @override
  void dispose() {
    _search.dispose();
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final query = _search.text.trim().toLowerCase();
    List<QChatMiniProgram> filter(List<QChatMiniProgram> list) => query.isEmpty
        ? list
        : list.where((e) => e.name.toLowerCase().contains(query)).toList();
    final recent = filter(QChatDemoData.recentPrograms());
    final common = filter(QChatDemoData.commonPrograms());
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(26, 18, 20, 12),
          child: Row(
            children: [
              Text(
                '小程序',
                style: TextStyle(
                  color: qchatInk(context),
                  fontSize: 16,
                  fontWeight: FontWeight.w500,
                ),
              ),
              const Spacer(),
              if (_searching)
                SizedBox(
                  width: 190,
                  child: QChatSearchField(
                    controller: _search,
                    hint: 'Search Mini Programs',
                    autofocus: true,
                    onChanged: (_) => setState(() {}),
                  ),
                ),
              QChatIconButton(
                icon: _searching ? 'close' : 'search',
                tooltip: _searching ? 'Close search' : 'Search',
                onTap: () => setState(() {
                  _searching = !_searching;
                  if (!_searching) _search.clear();
                }),
              ),
              QChatIconButton(
                icon: 'folderOpen',
                tooltip: 'Open in a new window',
                onTap: () => showQChatToast(
                  context,
                  'Mini Programs can open in a dedicated window.',
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: CupertinoScrollbar(
            controller: _scroll,
            thumbVisibility: true,
            child: ListView(
              controller: _scroll,
              padding: const EdgeInsets.fromLTRB(26, 0, 26, 26),
              children: [
                _MiniProgramCard(
                  title: '最近使用',
                  action: '更多',
                  children: [
                    for (final app in recent) _MiniProgramTile(app: app),
                  ],
                ),
                const SizedBox(height: 14),
                _MiniProgramCard(
                  title: '我的常用',
                  action: '我的小程序',
                  children: [
                    for (final app in common) _MiniProgramTile(app: app),
                  ],
                ),
                const SizedBox(height: 14),
                _GamesCard(),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _MiniProgramCard extends StatelessWidget {
  const _MiniProgramCard({
    required this.title,
    required this.action,
    required this.children,
  });

  final String title;
  final String action;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.fromLTRB(16, 13, 16, 17),
    decoration: BoxDecoration(
      color: qchatDark(context) ? const Color(0xff242424) : QChatColors.white,
      borderRadius: BorderRadius.circular(8),
      border: Border.all(
        color: qchatLine(context).withValues(alpha: .7),
        width: .6,
      ),
      boxShadow: const [
        BoxShadow(
          color: Color(0x05000000),
          blurRadius: 10,
          offset: Offset(0, 3),
        ),
      ],
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Text(
              title,
              style: TextStyle(
                color: qchatInk(context),
                fontSize: 13,
                fontWeight: FontWeight.w500,
              ),
            ),
            const Spacer(),
            QtLinkText(
              text: '$action  ›',
              color: qchatMuted(context),
              fontSize: 11.5,
              onTap: () => showQChatToast(context, action),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Wrap(spacing: 10, runSpacing: 12, children: children),
      ],
    ),
  );
}

class _MiniProgramTile extends StatelessWidget {
  const _MiniProgramTile({required this.app});
  final QChatMiniProgram app;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 70,
    child: Column(
      children: [
        AppDisc(
          size: 46,
          colors: app.gradientColors,
          label: app.label.isEmpty ? app.name : app.label,
          glyph: app.glyph,
        ),
        const SizedBox(height: 6),
        Text(
          app.name,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          textAlign: TextAlign.center,
          style: TextStyle(color: qchatSecondary(context), fontSize: 11),
        ),
      ],
    ),
  );
}

class _GamesCard extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.fromLTRB(16, 13, 16, 16),
    decoration: BoxDecoration(
      color: qchatDark(context) ? const Color(0xff242424) : QChatColors.white,
      borderRadius: BorderRadius.circular(8),
      border: Border.all(
        color: qchatLine(context).withValues(alpha: .7),
        width: .6,
      ),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Text(
              '小游戏',
              style: TextStyle(
                color: qchatInk(context),
                fontSize: 13,
                fontWeight: FontWeight.w500,
              ),
            ),
            const Spacer(),
            QtLinkText(
              text: '今日推荐好游  ›',
              color: qchatMuted(context),
              fontSize: 11.5,
              onTap: () => showQChatToast(context, 'Game recommendations'),
            ),
          ],
        ),
        const SizedBox(height: 11),
        Container(
          height: 38,
          decoration: BoxDecoration(
            color: const Color(0xfffff4ea),
            borderRadius: BorderRadius.circular(5),
          ),
          padding: const EdgeInsets.symmetric(horizontal: 11),
          child: Row(
            children: const [
              QChatIcon('gift', size: 16, color: QChatColors.orange),
              SizedBox(width: 7),
              Text(
                '游戏权益',
                style: TextStyle(
                  color: Color(0xff9a5a20),
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        SizedBox(
          height: 128,
          child: Row(
            children: [
              for (var i = 0; i < QChatDemoData.games().length; i++) ...[
                if (i > 0) const SizedBox(width: 10),
                Expanded(child: _GameTile(game: QChatDemoData.games()[i])),
              ],
            ],
          ),
        ),
      ],
    ),
  );
}

class _GameTile extends StatelessWidget {
  const _GameTile({required this.game});
  final QChatGame game;

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(5),
    child: Stack(
      fit: StackFit.expand,
      children: [
        DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: game.gradientColors,
            ),
          ),
        ),
        Positioned(
          left: 8,
          top: 8,
          right: 6,
          child: Text(
            game.name,
            maxLines: 2,
            style: const TextStyle(
              color: QChatColors.white,
              fontSize: 11,
              fontWeight: FontWeight.w600,
              height: 1.25,
            ),
          ),
        ),
        Positioned(
          left: 8,
          bottom: 7,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
            decoration: BoxDecoration(
              color: QChatColors.black26,
              borderRadius: BorderRadius.circular(3),
            ),
            child: Text(
              game.tag,
              style: const TextStyle(color: QChatColors.white, fontSize: 9),
            ),
          ),
        ),
      ],
    ),
  );
}

class MomentsPane extends StatefulWidget {
  const MomentsPane({super.key});

  @override
  State<MomentsPane> createState() => _MomentsPaneState();
}

class _MomentsPaneState extends State<MomentsPane> {
  final _scroll = ScrollController();

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final moments = QChatDemoData.moments();
    return CupertinoScrollbar(
      controller: _scroll,
      thumbVisibility: true,
      child: ListView(
        controller: _scroll,
        padding: EdgeInsets.zero,
        children: [
          SizedBox(
            height: 198,
            child: Stack(
              fit: StackFit.expand,
              children: [
                const DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: [
                        Color(0xffc6e3ff),
                        Color(0xffe6d6ff),
                        Color(0xffffd8e8),
                      ],
                    ),
                  ),
                ),
                Positioned(
                  right: 24,
                  bottom: -22,
                  child: QChatAvatar(
                    size: 72,
                    asset: qchatSelfAvatar,
                    label: qchatSelfName,
                    radius: 6,
                    border: QChatColors.white,
                  ),
                ),
                Positioned(
                  left: 26,
                  bottom: 18,
                  child: Text(
                    qchatSelfName,
                    style: const TextStyle(
                      color: QChatColors.white,
                      fontSize: 20,
                      fontWeight: FontWeight.w600,
                      shadows: [
                        Shadow(color: QChatColors.black26, blurRadius: 8),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 32),
          for (final moment in moments) _MomentPost(moment: moment),
          const SizedBox(height: 30),
        ],
      ),
    );
  }
}

class _MomentPost extends StatelessWidget {
  const _MomentPost({required this.moment});
  final QChatMoment moment;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(24, 0, 26, 22),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        QChatAvatar(
          size: 40,
          asset: moment.avatar,
          label: moment.author,
          radius: 4,
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                moment.author,
                style: const TextStyle(
                  color: QChatColors.blue,
                  fontSize: 13.5,
                  fontWeight: FontWeight.w500,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                moment.text,
                style: TextStyle(
                  color: qchatInk(context),
                  fontSize: 13,
                  height: 1.5,
                ),
              ),
              if (moment.images.isNotEmpty) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 5,
                  runSpacing: 5,
                  children: [
                    for (final image in moment.images)
                      Container(
                        width: 84,
                        height: 84,
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                            colors: image
                                .map((c) => Color(c))
                                .toList(growable: false),
                          ),
                          borderRadius: BorderRadius.circular(3),
                        ),
                      ),
                  ],
                ),
              ],
              const SizedBox(height: 8),
              Row(
                children: [
                  Text(
                    moment.time,
                    style: TextStyle(color: qchatMuted(context), fontSize: 11),
                  ),
                  const Spacer(),
                  QChatIconButton(
                    icon: 'more',
                    size: 26,
                    iconSize: 15,
                    onTap: () {},
                  ),
                ],
              ),
              Container(
                margin: const EdgeInsets.only(top: 3),
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                decoration: BoxDecoration(
                  color: qchatFill(context).withValues(alpha: .72),
                  borderRadius: BorderRadius.circular(3),
                ),
                child: Row(
                  children: [
                    const QChatIcon('heart', size: 13, color: QChatColors.red),
                    const SizedBox(width: 4),
                    Text(
                      '${moment.likes}',
                      style: TextStyle(
                        color: qchatSecondary(context),
                        fontSize: 11,
                      ),
                    ),
                    const SizedBox(width: 18),
                    QChatIcon(
                      'message',
                      size: 13,
                      color: qchatSecondary(context),
                    ),
                    const SizedBox(width: 4),
                    Text(
                      '${moment.comments}',
                      style: TextStyle(
                        color: qchatSecondary(context),
                        fontSize: 11,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}

class ChannelsPane extends StatelessWidget {
  const ChannelsPane({super.key});

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(26, 20, 20, 12),
        child: Text(
          'Channels',
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 16,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
      Expanded(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(26, 0, 26, 24),
          children: [
            for (final channel in QChatDemoData.channels())
              _ChannelCard(channel: channel),
          ],
        ),
      ),
    ],
  );
}

class _ChannelCard extends StatelessWidget {
  const _ChannelCard({required this.channel});
  final QChatChannel channel;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 18),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(7),
          child: SizedBox(
            height: 190,
            child: Stack(
              fit: StackFit.expand,
              children: [
                DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: channel.gradientColors,
                    ),
                  ),
                ),
                const Center(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: QChatColors.white70,
                      shape: BoxShape.circle,
                    ),
                    child: SizedBox(
                      width: 48,
                      height: 48,
                      child: Center(
                        child: QChatIcon(
                          'play',
                          size: 24,
                          color: QChatColors.ink,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        Text(
          channel.title,
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 14,
            fontWeight: FontWeight.w500,
          ),
        ),
        const SizedBox(height: 3),
        Text(
          '${channel.author}  ·  ${channel.views} views',
          style: TextStyle(color: qchatMuted(context), fontSize: 11.5),
        ),
      ],
    ),
  );
}

class DiscoverSearchPane extends StatefulWidget {
  const DiscoverSearchPane({super.key});

  @override
  State<DiscoverSearchPane> createState() => _DiscoverSearchPaneState();
}

class _DiscoverSearchPaneState extends State<DiscoverSearchPane> {
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final query = _controller.text.trim().toLowerCase();
    final contacts = QChatDemoData.contacts()
        .where((c) => c.name.toLowerCase().contains(query))
        .toList();
    final programs = QChatDemoData.recentPrograms()
        .where((p) => p.name.toLowerCase().contains(query))
        .toList();
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(26, 20, 26, 14),
          child: Row(
            children: [
              Expanded(
                child: QChatSearchField(
                  controller: _controller,
                  hint: 'Search QChat',
                  autofocus: true,
                  onChanged: (_) => setState(() {}),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: query.isEmpty
              ? Center(
                  child: Text(
                    'Search contacts, chats and Mini Programs',
                    style: TextStyle(color: qchatMuted(context), fontSize: 13),
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.fromLTRB(26, 0, 26, 24),
                  children: [
                    if (contacts.isNotEmpty)
                      _SearchSection(
                        title: 'Contacts',
                        children: [
                          for (final contact in contacts)
                            _SearchRow(
                              avatar: contact.avatar,
                              icon: contact.isOfficial ? 'wechat' : null,
                              title: contact.name,
                              subtitle: contact.wechatId,
                            ),
                        ],
                      ),
                    if (programs.isNotEmpty)
                      _SearchSection(
                        title: 'Mini Programs',
                        children: [
                          for (final app in programs)
                            _SearchRow(
                              avatar: '',
                              icon: 'miniProgram',
                              title: app.name,
                              subtitle: 'Mini Program',
                            ),
                        ],
                      ),
                    if (contacts.isEmpty && programs.isEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 40),
                        child: Center(
                          child: Text(
                            'No results for “${_controller.text}”',
                            style: TextStyle(
                              color: qchatMuted(context),
                              fontSize: 13,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
        ),
      ],
    );
  }
}

class _SearchSection extends StatelessWidget {
  const _SearchSection({required this.title, required this.children});
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: TextStyle(color: qchatMuted(context), fontSize: 11.5),
        ),
        const SizedBox(height: 6),
        Container(
          decoration: BoxDecoration(
            color: qchatFill(context).withValues(alpha: .55),
            borderRadius: BorderRadius.circular(6),
          ),
          child: Column(children: children),
        ),
      ],
    ),
  );
}

class _SearchRow extends StatelessWidget {
  const _SearchRow({
    required this.avatar,
    required this.icon,
    required this.title,
    required this.subtitle,
  });

  final String avatar;
  final String? icon;
  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
    child: Row(
      children: [
        if (icon != null)
          WeChatSquareIcon(
            size: 34,
            kind: icon == 'miniProgram' ? 'miniProgram' : 'wechat',
          )
        else
          QChatAvatar(size: 34, asset: avatar, label: title),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(color: qchatInk(context), fontSize: 13),
              ),
              Text(
                subtitle,
                style: TextStyle(color: qchatMuted(context), fontSize: 11),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}

class GamesPane extends StatelessWidget {
  const GamesPane({super.key});

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(26, 20, 20, 12),
        child: Text(
          'Games',
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 16,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
      Expanded(
        child: GridView.count(
          padding: const EdgeInsets.fromLTRB(26, 0, 26, 24),
          crossAxisCount: 3,
          mainAxisSpacing: 12,
          crossAxisSpacing: 12,
          childAspectRatio: 1.45,
          children: [
            for (final game in QChatDemoData.games()) _GameTile(game: game),
          ],
        ),
      ),
    ],
  );
}
