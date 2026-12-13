import 'dart:typed_data';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/cupertino.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../data/app_model.dart';
import '../../data/demo_data.dart';
import '../../data/qchat_models.dart';
import '../../core/localization/strings.dart';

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
          tr(context, 'Discover'),
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 16,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
      _DiscoverRow(
        icon: 'moments',
        label: tr(context, 'Moments'),
        selected:
            model.section == AppSection.discover &&
            model.discoverSection == DiscoverSection.moments,
        onTap: () => model.setDiscoverSection(DiscoverSection.moments),
      ),
      _DiscoverRow(
        icon: 'channels',
        label: tr(context, 'Channels'),
        selected:
            model.section == AppSection.discover &&
            model.discoverSection == DiscoverSection.channels,
        onTap: () => model.setDiscoverSection(DiscoverSection.channels),
      ),
      _DiscoverRow(
        icon: 'search',
        label: tr(context, 'Search'),
        selected:
            model.section == AppSection.discover &&
            model.discoverSection == DiscoverSection.search,
        onTap: () => model.setDiscoverSection(DiscoverSection.search),
      ),
      _DiscoverRow(
        icon: 'game',
        label: tr(context, 'Game'),
        selected:
            model.section == AppSection.discover &&
            model.discoverSection == DiscoverSection.game,
        onTap: () => model.setDiscoverSection(DiscoverSection.game),
      ),
      _DiscoverRow(
        icon: 'miniProgram',
        label: tr(context, 'Mini Programs'),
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
    final tint = qchatHover(context).withValues(alpha: .55);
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
              : (_hover ? tint : tint.withValues(alpha: 0)),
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
    DiscoverSection.miniPrograms => MiniProgramsPane(model: model),
    DiscoverSection.moments => MomentsPane(model: model),
    DiscoverSection.channels => const ChannelsPane(),
    DiscoverSection.search => DiscoverSearchPane(model: model),
    DiscoverSection.game => const GamesPane(),
  };
}

class MiniProgramsPane extends StatefulWidget {
  const MiniProgramsPane({super.key, required this.model});
  final AppModel model;

  @override
  State<MiniProgramsPane> createState() => _MiniProgramsPaneState();
}

class _MiniProgramsPaneState extends State<MiniProgramsPane> {
  final _search = TextEditingController();
  final _scroll = ScrollController();
  bool _searching = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && widget.model.isRemote) widget.model.loadStoreApps();
    });
  }

  @override
  void dispose() {
    _search.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _openApp(QChatStoreApp app) => showQChatDialog<void>(
    context,
    title: app.name,
    width: 400,
    content: _StoreAppDetail(app: app),
    actions: [
      QChatDialogAction<String>(label: tr(context, 'Close'), value: 'close'),
    ],
  );

  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final query = _search.text.trim().toLowerCase();
    List<QChatMiniProgram> filter(List<QChatMiniProgram> list) => query.isEmpty
        ? list
        : list.where((e) => e.name.toLowerCase().contains(query)).toList();
    final recent = filter(QChatDemoData.recentPrograms());
    final common = filter(QChatDemoData.commonPrograms());
    final storeApps = model.storeApps
        .where((app) => query.isEmpty || app.name.toLowerCase().contains(query))
        .toList(growable: false);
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
                    hint: tr(context, 'Search Mini Programs'),
                    autofocus: true,
                    onChanged: (_) => setState(() {}),
                  ),
                ),
              QChatIconButton(
                icon: _searching ? 'close' : 'search',
                tooltip: _searching
                    ? tr(context, 'Close search')
                    : tr(context, 'Search'),
                onTap: () => setState(() {
                  _searching = !_searching;
                  if (!_searching) _search.clear();
                }),
              ),
              QChatIconButton(
                icon: 'folderOpen',
                tooltip: tr(context, 'Open in a new window'),
                onTap: () => showQChatToast(
                  context,
                  tr(context, 'Mini Programs can open in a dedicated window.'),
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
              children: model.isRemote
                  ? [
                      _MiniProgramCard(
                        title: '小程序',
                        action: tr(context, 'Store'),
                        onAction: () => model.loadStoreApps(force: true),
                        children: model.storeLoading
                            ? const [
                                SizedBox(
                                  height: 62,
                                  child: Center(child: QChatSpinner(size: 16)),
                                ),
                              ]
                            : storeApps.isEmpty
                            ? [
                                SizedBox(
                                  height: 62,
                                  child: Align(
                                    alignment: Alignment.centerLeft,
                                    child: Text(
                                      tr(
                                        context,
                                        model.storeError ??
                                            'No Mini App is published on this '
                                                'server yet.',
                                      ),
                                      style: TextStyle(
                                        color: qchatMuted(context),
                                        fontSize: 12,
                                      ),
                                    ),
                                  ),
                                ),
                              ]
                            : [
                                for (final app in storeApps)
                                  _StoreAppTile(
                                    app: app,
                                    onTap: () => _openApp(app),
                                  ),
                              ],
                      ),
                      const SizedBox(height: 14),
                      _GamesCard(),
                    ]
                  : [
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

class _StoreAppTile extends StatelessWidget {
  const _StoreAppTile({required this.app, required this.onTap});
  final QChatStoreApp app;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 70,
    child: QChatPressable(
      borderRadius: BorderRadius.circular(4),
      onTap: onTap,
      child: Column(
        children: [
          AppDisc(
            size: 46,
            colors: const [Color(0xff18c05b), Color(0xff079e49)],
            label: app.name.isEmpty ? 'A' : app.name.substring(0, 1),
            glyph: 'miniProgram',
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
    ),
  );
}

class _StoreAppDetail extends StatelessWidget {
  const _StoreAppDetail({required this.app});
  final QChatStoreApp app;

  @override
  Widget build(BuildContext context) {
    final meta = [
      if (app.developerName.isNotEmpty) app.developerName,
      if (app.version.isNotEmpty) 'v${app.version}',
      if (app.category.isNotEmpty) app.category,
    ].join(' · ');
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            AppDisc(
              size: 42,
              colors: const [Color(0xff18c05b), Color(0xff079e49)],
              label: app.name.isEmpty ? 'A' : app.name.substring(0, 1),
              glyph: 'miniProgram',
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    app.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: qchatInk(context),
                      fontSize: 14,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  if (meta.isNotEmpty)
                    Text(
                      meta,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: qchatMuted(context),
                        fontSize: 11,
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
        if (app.description.isNotEmpty) ...[
          const SizedBox(height: 12),
          Text(
            app.description,
            style: TextStyle(
              color: qchatInk(context),
              fontSize: 12.5,
              height: 1.5,
            ),
          ),
        ],
        if (app.permissions.isNotEmpty) ...[
          const SizedBox(height: 12),
          Text(
            trf(context, 'Permissions: {list}', {
              'list': app.permissions.join(', '),
            }),
            style: TextStyle(
              color: qchatMuted(context),
              fontSize: 11,
              height: 1.45,
            ),
          ),
        ],
        const SizedBox(height: 14),
        Text(
          tr(
            context,
            'The store listing is live from this server. Running a Mini App '
            'needs the Mini App runtime, which this desktop build does not '
            'ship yet.',
          ),
          style: TextStyle(
            color: qchatMuted(context),
            fontSize: 11,
            height: 1.5,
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
    this.onAction,
  });

  final String title;
  final String action;
  final List<Widget> children;
  final VoidCallback? onAction;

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
              onTap: onAction ?? () => showQChatToast(context, action),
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
              onTap: () =>
                  showQChatToast(context, tr(context, 'Game recommendations')),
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
  const MomentsPane({super.key, required this.model});
  final AppModel model;

  @override
  State<MomentsPane> createState() => _MomentsPaneState();
}

class _MomentsPaneState extends State<MomentsPane> {
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && widget.model.isRemote) {
        widget.model.loadMoments();
      }
    });
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _compose() async {
    await showQChatDialog<void>(
      context,
      title: tr(context, 'New Moment'),
      width: 440,
      content: _MomentComposer(model: widget.model),
      actions: [
        QChatDialogAction<String>(label: tr(context, 'Cancel'), value: ''),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final moments = model.moments;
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
                    asset: model.me == null ? qchatSelfAvatar : null,
                    mediaId: model.me?.avatarId ?? '',
                    label: model.selfName,
                    radius: 6,
                    border: QChatColors.white,
                  ),
                ),
                Positioned(
                  right: 26,
                  top: 18,
                  child: QChatIconButton(
                    icon: 'camera',
                    tooltip: tr(context, 'Post a moment'),
                    color: QChatColors.white,
                    iconSize: 18,
                    size: 32,
                    onTap: _compose,
                  ),
                ),
                Positioned(
                  left: 26,
                  bottom: 18,
                  child: Text(
                    model.selfName,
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
          if (moments.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 26, vertical: 20),
              child: Text(
                model.isRemote
                    ? tr(
                        context,
                        'No moments yet. Post the first one with the camera button above.',
                      )
                    : tr(context, 'No moments to show.'),
                style: TextStyle(
                  color: qchatMuted(context),
                  fontSize: 13,
                  height: 1.5,
                ),
              ),
            ),
          for (final moment in moments)
            _MomentPost(
              moment: moment,
              model: model,
              onLike: () => model.toggleMomentLike(moment),
              onDelete: () => _delete(moment),
            ),
          const SizedBox(height: 30),
        ],
      ),
    );
  }

  Future<void> _delete(QChatMoment moment) async {
    final ok = await showQChatConfirm(
      context,
      title: tr(context, 'Delete Moment'),
      message: tr(
        context,
        'This removes the moment for everyone who can see it.',
      ),
      confirmLabel: tr(context, 'Delete'),
      danger: true,
    );
    if (ok) await widget.model.deleteMoment(moment);
  }
}

class _MomentPost extends StatelessWidget {
  const _MomentPost({
    required this.moment,
    required this.model,
    required this.onLike,
    required this.onDelete,
  });

  final QChatMoment moment;
  final AppModel model;
  final VoidCallback onLike;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(24, 0, 26, 22),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        QChatAvatar(
          size: 40,
          asset: moment.avatar.isEmpty ? null : moment.avatar,
          mediaId: moment.avatarId,
          label: moment.author,
          radius: 4,
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      moment.author,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: QChatColors.blue,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                  if (moment.mine)
                    QChatIconButton(
                      icon: 'trash',
                      size: 26,
                      iconSize: 14,
                      tooltip: tr(context, 'Delete moment'),
                      onTap: onDelete,
                    ),
                ],
              ),
              if (moment.text.isNotEmpty)
                Text(
                  moment.text,
                  style: TextStyle(
                    color: qchatInk(context),
                    fontSize: 13,
                    height: 1.5,
                  ),
                ),
              if (moment.mediaIds.isNotEmpty) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 5,
                  runSpacing: 5,
                  children: [
                    for (final mediaId in moment.mediaIds)
                      _MomentMedia(model: model, mediaId: mediaId),
                  ],
                ),
              ] else if (moment.images.isNotEmpty) ...[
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
                    trDate(context, moment.time),
                    style: TextStyle(color: qchatMuted(context), fontSize: 11),
                  ),
                  const Spacer(),
                ],
              ),
              Container(
                margin: const EdgeInsets.only(top: 3),
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                decoration: BoxDecoration(
                  color: qchatFill(context).withValues(alpha: .72),
                  borderRadius: BorderRadius.circular(3),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    GestureDetector(
                      onTap: onLike,
                      child: Row(
                        children: [
                          QChatIcon(
                            'heart',
                            size: 14,
                            color: moment.liked
                                ? QChatColors.red
                                : qchatSecondary(context),
                          ),
                          const SizedBox(width: 4),
                          Text(
                            '${moment.likes}',
                            style: TextStyle(
                              color: moment.liked
                                  ? QChatColors.red
                                  : qchatSecondary(context),
                              fontSize: 11,
                            ),
                          ),
                        ],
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

class _MomentMedia extends StatefulWidget {
  const _MomentMedia({required this.model, required this.mediaId});
  final AppModel model;
  final String mediaId;

  @override
  State<_MomentMedia> createState() => _MomentMediaState();
}

class _MomentMediaState extends State<_MomentMedia> {
  Uint8List? _bytes;

  @override
  void initState() {
    super.initState();
    _bytes = widget.model.mediaBytes(widget.mediaId);
    if (_bytes == null) _load();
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
      return Container(
        width: 84,
        height: 84,
        decoration: BoxDecoration(
          color: qchatFill(context),
          borderRadius: BorderRadius.circular(3),
        ),
        child: Center(
          child: QChatIcon('image', size: 20, color: qchatMuted(context)),
        ),
      );
    }
    return ClipRRect(
      borderRadius: BorderRadius.circular(3),
      child: Image.memory(
        bytes,
        width: 84,
        height: 84,
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) =>
            Container(width: 84, height: 84, color: qchatFill(context)),
      ),
    );
  }
}

class _MomentComposer extends StatefulWidget {
  const _MomentComposer({required this.model});
  final AppModel model;

  @override
  State<_MomentComposer> createState() => _MomentComposerState();
}

class _MomentComposerState extends State<_MomentComposer> {
  final _text = TextEditingController();
  final List<XFile> _files = [];
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    final files = await openFiles(
      acceptedTypeGroups: [
        XTypeGroup(
          label: tr(context, 'Images'),
          extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'],
        ),
      ],
    );
    if (files.isEmpty) return;
    setState(() {
      _files.addAll(files.take(9 - _files.length));
    });
  }

  Future<void> _post() async {
    if (_busy) return;
    if (_text.text.trim().isEmpty && _files.isEmpty) {
      setState(() => _error = tr(context, 'Write something or add a photo.'));
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final images = <Uint8List>[];
    for (final file in _files) {
      images.add(await file.readAsBytes());
    }
    if (!mounted) return;
    final error = await widget.model.postMoment(
      text: _text.text.trim(),
      images: images,
    );
    if (!mounted) return;
    if (error != null) {
      setState(() {
        _busy = false;
        _error = error;
      });
      return;
    }
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          height: 110,
          decoration: BoxDecoration(
            color: qchatFill(context),
            borderRadius: BorderRadius.circular(6),
            border: Border.all(color: qchatLine(context), width: .6),
          ),
          child: CupertinoTextField(
            controller: _text,
            autofocus: true,
            maxLines: null,
            expands: true,
            padding: const EdgeInsets.all(10),
            placeholder: tr(context, 'What is on your mind?'),
            placeholderStyle: TextStyle(
              color: qchatMuted(context),
              fontSize: 13,
            ),
            style: TextStyle(color: qchatInk(context), fontSize: 13),
            cursorColor: QChatColors.green,
            decoration: null,
            onChanged: (_) => setState(() {}),
          ),
        ),
        if (_files.isNotEmpty) ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (var i = 0; i < _files.length; i++)
                Stack(
                  children: [
                    Container(
                      width: 54,
                      height: 54,
                      decoration: BoxDecoration(
                        color: qchatFill(context),
                        borderRadius: BorderRadius.circular(4),
                        border: Border.all(
                          color: qchatLine(context),
                          width: .6,
                        ),
                      ),
                      child: Center(
                        child: Text(
                          _files[i].name,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: qchatMuted(context),
                            fontSize: 8,
                          ),
                        ),
                      ),
                    ),
                    Positioned(
                      right: 0,
                      top: 0,
                      child: GestureDetector(
                        onTap: () => setState(() => _files.removeAt(i)),
                        child: Container(
                          width: 16,
                          height: 16,
                          decoration: const BoxDecoration(
                            color: QChatColors.black38,
                            shape: BoxShape.circle,
                          ),
                          child: const Center(
                            child: QChatIcon(
                              'close',
                              size: 10,
                              color: QChatColors.white,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
            ],
          ),
        ],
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
            QChatButton(
              text: tr(context, 'Add photos'),
              height: 28,
              width: 96,
              padding: EdgeInsets.zero,
              onTap: _busy ? null : _pick,
            ),
            const Spacer(),
            QChatButton(
              text: _busy ? tr(context, 'Posting…') : tr(context, 'Post'),
              primary: true,
              enabled: !_busy,
              height: 28,
              width: 74,
              padding: EdgeInsets.zero,
              onTap: _post,
            ),
          ],
        ),
      ],
    );
  }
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
          tr(context, 'Channels'),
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
          trf(context, '{name}  ·  {views} views', {
            'name': channel.author,
            'views': channel.views,
          }),
          style: TextStyle(color: qchatMuted(context), fontSize: 11.5),
        ),
      ],
    ),
  );
}

class DiscoverSearchPane extends StatefulWidget {
  const DiscoverSearchPane({super.key, required this.model});
  final AppModel model;

  @override
  State<DiscoverSearchPane> createState() => _DiscoverSearchPaneState();
}

class _DiscoverSearchPaneState extends State<DiscoverSearchPane> {
  final _controller = TextEditingController();
  Map<String, dynamic> _result = const {};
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
        _result = const {};
        _busy = false;
      });
      return;
    }
    setState(() => _busy = true);
    final result = await widget.model.globalSearch(value);
    if (!mounted || generation != _generation) return;
    setState(() {
      _result = result;
      _busy = false;
    });
  }

  List<Map<String, dynamic>> _rows(String key) {
    final value = _result[key];
    if (value is! List) return const [];
    return [
      for (final row in value)
        if (row is Map) Map<String, dynamic>.from(row),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final query = _controller.text.trim();
    final friends = _rows('friends');
    final conversations = _rows('conversations');
    final messages = _rows('messages');
    final empty = friends.isEmpty && conversations.isEmpty && messages.isEmpty;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(26, 20, 26, 14),
          child: Row(
            children: [
              Expanded(
                child: QChatSearchField(
                  controller: _controller,
                  hint: tr(context, 'Search QChat'),
                  autofocus: true,
                  onChanged: _search,
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: query.isEmpty
              ? Center(
                  child: Text(
                    tr(context, 'Search contacts, chats and messages'),
                    style: TextStyle(color: qchatMuted(context), fontSize: 13),
                  ),
                )
              : _busy
              ? const Center(child: QChatSpinner(size: 18))
              : ListView(
                  padding: const EdgeInsets.fromLTRB(26, 0, 26, 24),
                  children: [
                    if (friends.isNotEmpty)
                      _SearchSection(
                        title: tr(context, 'Contacts'),
                        children: [
                          for (final row in friends)
                            _SearchRow(
                              avatar: '',
                              icon: null,
                              title: _friendName(context, row),
                              subtitle: _friendId(context, row),
                              onTap: () {
                                final friend = row['friend'];
                                final id = friend is Map
                                    ? friend['id']?.toString() ?? ''
                                    : '';
                                if (id.isEmpty) return;
                                widget.model.selectContact(id);
                              },
                            ),
                        ],
                      ),
                    if (conversations.isNotEmpty)
                      _SearchSection(
                        title: tr(context, 'Chats'),
                        children: [
                          for (final row in conversations)
                            _SearchRow(
                              avatar: '',
                              icon: null,
                              title: _conversationTitle(context, row),
                              subtitle: tr(context, 'Chat'),
                              onTap: () {
                                final id = row['id']?.toString() ?? '';
                                if (id.isEmpty) return;
                                widget.model.selectChat(id);
                              },
                            ),
                        ],
                      ),
                    if (messages.isNotEmpty)
                      _SearchSection(
                        title: tr(context, 'Messages'),
                        children: [
                          for (final row in messages)
                            _SearchRow(
                              avatar: '',
                              icon: null,
                              title: row['text']?.toString() ?? '',
                              subtitle: _messageSender(context, row),
                              onTap: () {
                                final id = row['conversationId']?.toString();
                                if (id == null || id.isEmpty) return;
                                widget.model.selectChat(id);
                              },
                            ),
                        ],
                      ),
                    if (empty)
                      Padding(
                        padding: const EdgeInsets.only(top: 40),
                        child: Center(
                          child: Text(
                            trf(context, 'No results for “{query}”', {
                              'query': _controller.text,
                            }),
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

  static String _friendName(BuildContext context, Map<String, dynamic> row) {
    final friend = row['friend'];
    final remark = (row['remark']?.toString() ?? '').trim();
    if (remark.isNotEmpty) return remark;
    if (friend is Map) {
      final nickname = (friend['nickname']?.toString() ?? '').trim();
      if (nickname.isNotEmpty) return nickname;
    }
    return tr(context, 'QChat user');
  }

  static String _friendId(BuildContext context, Map<String, dynamic> row) {
    final friend = row['friend'];
    if (friend is Map) {
      return trf(context, 'QChat ID: {id}', {
        'id': friend['qchatId']?.toString() ?? '',
      });
    }
    return tr(context, 'Contact');
  }

  static String _conversationTitle(
    BuildContext context,
    Map<String, dynamic> row,
  ) {
    final title = (row['title']?.toString() ?? '').trim();
    if (title.isNotEmpty) return title;
    final members = row['members'];
    if (members is List) {
      final names = <String>[];
      for (final member in members) {
        if (member is! Map) continue;
        final user = member['user'];
        if (user is Map) {
          final nickname = (user['nickname']?.toString() ?? '').trim();
          if (nickname.isNotEmpty) names.add(nickname);
        }
      }
      if (names.isNotEmpty) return names.join(', ');
    }
    return tr(context, 'Conversation');
  }

  static String _messageSender(BuildContext context, Map<String, dynamic> row) {
    final sender = row['sender'];
    if (sender is Map) {
      return sender['nickname']?.toString() ?? tr(context, 'Message');
    }
    return tr(context, 'Message');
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
    this.onTap,
  });

  final String avatar;
  final String? icon;
  final String title;
  final String subtitle;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => QChatPressable(
    onTap: onTap,
    hoverColor: qchatHover(context).withValues(alpha: .55),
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
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(color: qchatInk(context), fontSize: 13),
              ),
              Text(
                subtitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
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
          tr(context, 'Games'),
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
