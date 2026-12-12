import 'package:flutter/cupertino.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../data/app_model.dart';
import '../../data/qchat_models.dart';

class FavoritesSidebar extends StatefulWidget {
  const FavoritesSidebar({super.key, required this.model});
  final AppModel model;

  @override
  State<FavoritesSidebar> createState() => _FavoritesSidebarState();
}

class _FavoritesSidebarState extends State<FavoritesSidebar> {
  late final TextEditingController _search = TextEditingController(
    text: widget.model.favoriteQuery,
  );

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
          child: QChatSearchField(
            controller: _search,
            hint: 'Search Favorites',
            onChanged: (v) => model.setQuery(favorites: v),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
          child: QChatPressable(
            borderRadius: BorderRadius.circular(5),
            hoverColor: qchatHover(context),
            onTap: () => _writeNote(context),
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
                  QChatIcon('pencil', size: 15, color: qchatSecondary(context)),
                  const SizedBox(width: 7),
                  Text(
                    'Write Note',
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
        _FavoritesTab(
          icon: 'grid',
          label: 'All Favorites',
          selected: model.favoritesTab == 'all',
          onTap: () => model.setFavoritesTab('all'),
        ),
        _FavoritesTab(
          icon: 'clock',
          label: 'Recently Used',
          selected: model.favoritesTab == 'recent',
          onTap: () => model.setFavoritesTab('recent'),
        ),
        _FavoritesTab(
          icon: 'miniProgram',
          label: 'Mini Programs',
          selected: model.favoritesTab == 'mini',
          onTap: () => model.setFavoritesTab('mini'),
        ),
        const Spacer(),
        Padding(
          padding: const EdgeInsets.fromLTRB(22, 0, 12, 10),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Text(
              '0B used, 2.0G left',
              style: TextStyle(color: qchatMuted(context), fontSize: 11),
            ),
          ),
        ),
      ],
    );
  }

  Future<void> _writeNote(BuildContext context) async {
    final controller = TextEditingController();
    await showQChatDialog<void>(
      context,
      title: 'Write Note',
      width: 380,
      content: Container(
        height: 120,
        decoration: BoxDecoration(
          color: qchatFill(context),
          borderRadius: BorderRadius.circular(6),
          border: Border.all(color: qchatLine(context), width: .6),
        ),
        child: CupertinoTextField(
          controller: controller,
          maxLines: null,
          expands: true,
          padding: const EdgeInsets.all(10),
          placeholder: 'Write something...',
          placeholderStyle: TextStyle(color: qchatMuted(context), fontSize: 13),
          style: TextStyle(color: qchatInk(context), fontSize: 13),
          cursorColor: QChatColors.green,
          decoration: null,
        ),
      ),
      actions: const [
        QChatDialogAction(label: 'Cancel', value: null),
        QChatDialogAction(label: 'Save', value: null, primary: true),
      ],
    );
    if (context.mounted && controller.text.trim().isNotEmpty) {
      showQChatToast(context, 'Note saved to Favorites');
    }
    controller.dispose();
  }
}

class _FavoritesTab extends StatefulWidget {
  const _FavoritesTab({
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
  State<_FavoritesTab> createState() => _FavoritesTabState();
}

class _FavoritesTabState extends State<_FavoritesTab> {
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
          height: 42,
          color: selected
              ? QChatColors.green
              : _hover
              ? qchatHover(context).withValues(alpha: .55)
              : QChatColors.transparent,
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Row(
            children: [
              QChatIcon(
                widget.icon,
                size: 18,
                color: selected ? color : qchatSecondary(context),
              ),
              const SizedBox(width: 11),
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: color, fontSize: 13.5),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class FavoritesPane extends StatelessWidget {
  const FavoritesPane({super.key, required this.model});
  final AppModel model;

  @override
  Widget build(BuildContext context) {
    final title = switch (model.favoritesTab) {
      'recent' => 'Recently Used',
      'mini' => 'Mini Programs',
      _ => 'All Favorites',
    };
    final items = model.filteredFavorites;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(28, 20, 28, 14),
          child: Text(
            title,
            style: TextStyle(
              color: qchatInk(context),
              fontSize: 16,
              fontWeight: FontWeight.w500,
            ),
          ),
        ),
        Expanded(
          child: model.favoritesTab == 'mini'
              ? _MiniProgramFavorites()
              : items.isEmpty
              ? Center(
                  child: Text(
                    'Nothing here yet',
                    style: TextStyle(color: qchatMuted(context), fontSize: 13),
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.fromLTRB(28, 0, 28, 24),
                  children: [
                    for (final item in items) _FavoriteCard(item: item),
                  ],
                ),
        ),
      ],
    );
  }
}

class _FavoriteCard extends StatefulWidget {
  const _FavoriteCard({required this.item});
  final QChatFavorite item;

  @override
  State<_FavoriteCard> createState() => _FavoriteCardState();
}

class _FavoriteCardState extends State<_FavoriteCard> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: () => showQChatToast(context, 'Opening ${item.title}'),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 100),
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.fromLTRB(16, 14, 14, 14),
          decoration: BoxDecoration(
            color: _hover
                ? (qchatDark(context)
                      ? const Color(0xff2b2b2b)
                      : const Color(0xfff2f2f2))
                : (qchatDark(context)
                      ? const Color(0xff252525)
                      : const Color(0xfff7f7f7)),
            borderRadius: BorderRadius.circular(6),
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.title,
                      style: TextStyle(
                        color: qchatInk(context),
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: 18),
                    Row(
                      children: [
                        QChatIcon('link', size: 13, color: qchatMuted(context)),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            item.source,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: qchatMuted(context),
                              fontSize: 11.5,
                            ),
                          ),
                        ),
                        Text(
                          item.date,
                          style: TextStyle(
                            color: qchatMuted(context),
                            fontSize: 11,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 16),
              Container(
                width: 76,
                height: 62,
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: item.gradientColors,
                  ),
                  borderRadius: BorderRadius.circular(3),
                ),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: const [
                    QChatIcon('cloud', size: 24, color: QChatColors.white),
                    SizedBox(height: 2),
                    Text(
                      '科技馆',
                      style: TextStyle(
                        color: QChatColors.white,
                        fontSize: 9,
                        fontWeight: FontWeight.w600,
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
}

class _MiniProgramFavorites extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Center(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        WeChatSquareIcon(size: 58, kind: 'miniProgram'),
        const SizedBox(height: 12),
        Text(
          'Favorite Mini Programs appear here',
          style: TextStyle(color: qchatMuted(context), fontSize: 13),
        ),
      ],
    ),
  );
}
