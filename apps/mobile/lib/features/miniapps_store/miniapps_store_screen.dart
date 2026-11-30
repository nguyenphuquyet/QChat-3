import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/design_system/components.dart';
import '../../core/design_system/qchat_animations.dart';
import '../../core/localization/strings.dart';
import 'miniapp_library.dart';
import 'store_api.dart';
import 'store_app_icon.dart';
import 'store_labels.dart';

/// Opens one store app. The caller installs it when needed and pushes the page,
/// so a tap on a tile is enough to start a Mini App (WeChat behaviour).
typedef MiniAppOpenApp = Future<void> Function(StoreApp app);

/// Opens one row of the local library (recent or favorite). The caller opens
/// the installed version, or installs the latest release first.
typedef MiniAppOpenLibraryEntry =
    Future<void> Function(MiniAppLibraryEntry entry);

/// The Mini App hub, reading `/api/v1/store/apps` and the local library.
///
/// It is laid out like WeChat's Mini Program panel instead of a store page:
///
/// * a search field,
/// * 最近使用 — the apps this device opened last,
/// * my apps — favorites and installed apps, with a manage tile,
/// * discover — the store listing grouped by category.
///
/// A tap opens: [onOpen] / [onOpenInstalled] download and launch as needed, and
/// the tile shows a spinner until the caller returns. The detail screen (with
/// the permission disclosure) stays behind the row's "more" action and a long
/// press, because opening must not require a detour through it.
class MiniAppsStoreScreen extends ConsumerStatefulWidget {
  const MiniAppsStoreScreen({
    super.key,
    this.api,
    this.library,
    this.onOpen,
    this.onOpenInstalled,
    this.onMore,
    this.onLibrary,
  });

  /// Injected in tests; the route builder leaves it null and the screen reads
  /// the authenticated client from the provider.
  final StoreApi? api;

  /// The local index behind 最近使用 and my apps. Without it the screen is the
  /// store listing only.
  final MiniAppLibrary? library;

  /// Tap on a store app: install if needed, then open.
  final MiniAppOpenApp? onOpen;

  /// Tap on a local entry: open the installed version, or install it first.
  final MiniAppOpenLibraryEntry? onOpenInstalled;

  /// The "more" action and long press: the detail screen with permissions.
  final ValueChanged<StoreApp>? onMore;

  /// Opens the library (management, updates, cache, settings).
  final VoidCallback? onLibrary;

  @override
  ConsumerState<MiniAppsStoreScreen> createState() =>
      _MiniAppsStoreScreenState();
}

class _MiniAppsStoreScreenState extends ConsumerState<MiniAppsStoreScreen> {
  final _search = TextEditingController();

  /// App ids with a tap in flight; the tile spins and ignores a second tap.
  final Set<String> _busy = <String>{};

  StoreApi? _api;
  bool _loading = true;
  bool _refreshing = false;
  StoreFailure? _error;
  List<StoreApp> _apps = const [];
  String _query = '';

  MiniAppLibrary? get _library => widget.library;

  StoreApi get _store =>
      _api ??= widget.api ?? StoreApi(ref.read(clientProvider).dio);

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load({bool pull = false}) async {
    if (pull) {
      setState(() => _refreshing = true);
    } else {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    final library = _library;
    if (library != null) {
      try {
        await library.load();
      } on Object {
        // The store listing must still render when the local index cannot be
        // read; the library screen shows the local error by itself.
      }
    }
    try {
      final apps = await _store.list();
      if (library != null) {
        try {
          await library.mergeStore(apps);
        } on Object {
          // Same rule: a local index write is not a store failure.
        }
      }
      if (!mounted) return;
      setState(() {
        _apps = apps;
        _loading = false;
        _refreshing = false;
        _error = null;
      });
    } on StoreFailure catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error;
        _loading = false;
        _refreshing = false;
      });
    }
  }

  /// Reload the local index after an open, so 最近使用 moves the app to the
  /// front without a store round trip.
  Future<void> _reloadLibrary() async {
    final library = _library;
    if (library == null || !mounted) return;
    try {
      await library.load();
    } on Object {
      // The open already happened; a failed refresh only leaves the row where
      // it was.
    }
    if (mounted) setState(() {});
  }

  Future<void> _open(MiniAppOpenApp? callback, StoreApp app) async {
    if (callback == null || _busy.contains(app.appId)) return;
    setState(() => _busy.add(app.appId));
    try {
      await callback(app);
    } on Object {
      if (mounted) {
        showQChatToast(context, tr(context, 'miniAppsOpenFailed'));
      }
    } finally {
      if (mounted) setState(() => _busy.remove(app.appId));
      await _reloadLibrary();
    }
  }

  Future<void> _openEntry(MiniAppLibraryEntry entry) async {
    final callback = widget.onOpenInstalled;
    if (callback == null || _busy.contains(entry.appId)) return;
    setState(() => _busy.add(entry.appId));
    try {
      await callback(entry);
    } on Object {
      if (mounted) {
        showQChatToast(context, tr(context, 'miniAppsOpenFailed'));
      }
    } finally {
      if (mounted) setState(() => _busy.remove(entry.appId));
      await _reloadLibrary();
    }
  }

  List<StoreApp> get _visible {
    final query = _query.trim().toLowerCase();
    if (query.isEmpty) return _apps;
    return _apps
        .where(
          (app) =>
              app.name.toLowerCase().contains(query) ||
              app.description.toLowerCase().contains(query) ||
              app.developerName.toLowerCase().contains(query) ||
              app.category.toLowerCase().contains(query),
        )
        .toList(growable: false);
  }

  /// The favorites first, then every other installed app, one row per app.
  List<MiniAppLibraryEntry> _mine(MiniAppLibrary library) {
    final seen = <String>{};
    final list = <MiniAppLibraryEntry>[];
    for (final entry in [...library.favorites, ...library.installed]) {
      if (seen.add(entry.appId)) list.add(entry);
    }
    return list.take(7).toList(growable: false);
  }

  /// Store apps grouped by category, translated, with the uncategorized group
  /// last. WeChat's discover panel lists by category; this keeps the same shape
  /// for a store that returns one.
  List<(String, List<StoreApp>)> _grouped(List<StoreApp> apps) {
    final groups = <String, List<StoreApp>>{};
    for (final app in apps) {
      groups.putIfAbsent(app.category, () => []).add(app);
    }
    final keys = groups.keys.toList()
      ..sort((a, b) {
        if (a.isEmpty) return 1;
        if (b.isEmpty) return -1;
        return storeCategoryLabel(
          context,
          a,
        ).compareTo(storeCategoryLabel(context, b));
      });
    return [
      for (final key in keys)
        (
          key.isEmpty
              ? tr(context, 'miniAppsAll')
              : storeCategoryLabel(context, key),
          groups[key]!,
        ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    return QChatPage(
      title: tr(context, 'miniAppsTitle'),
      glassHeader: false,
      trailingWidth: widget.onLibrary == null ? 64 : 100,
      leading: QChatIconButton(
        'back',
        label: tr(context, 'back'),
        onTap: () => Navigator.of(context).maybePop(),
      ),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (widget.onLibrary != null)
            QChatIconButton(
              'download',
              label: tr(context, 'miniAppsLibrary'),
              onTap: widget.onLibrary,
            ),
          QChatIconButton(
            'refresh',
            label: tr(context, 'miniAppsRefresh'),
            onTap: () => unawaited(_load(pull: true)),
          ),
        ],
      ),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 8, 14, 2),
            child: QChatTextInput(
              controller: _search,
              hint: tr(context, 'miniAppsSearchHint'),
              onChanged: (value) => setState(() => _query = value),
            ),
          ),
          Expanded(child: _content(context)),
        ],
      ),
    );
  }

  Widget _content(BuildContext c) {
    if (_loading) {
      return Center(child: QChatLoading(label: tr(c, 'miniAppsLoading')));
    }
    if (_error != null) return _errorView(c);

    final query = _query.trim();
    if (query.isNotEmpty) {
      final results = _visible;
      if (results.isEmpty) {
        return QChatEmptyState(tr(c, 'miniAppsNoResults'), icon: 'miniApps');
      }
      return QChatRefresh(
        onRefresh: () => _load(pull: true),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 28),
          children: [
            for (final app in results) _discoverRow(c, app),
            if (_refreshing) _refreshDots(),
          ],
        ),
      );
    }

    final library = _library;
    final children = <Widget>[];
    if (library != null) {
      final recents = library.recent.take(6).toList(growable: false);
      if (recents.isNotEmpty) {
        children.add(_SectionTitle(tr(c, 'miniAppsRecent')));
        children.add(
          SizedBox(
            height: 94,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.fromLTRB(14, 0, 14, 0),
              itemCount: recents.length,
              separatorBuilder: (_, _) => const SizedBox(width: 6),
              itemBuilder: (_, index) {
                final entry = recents[index];
                return _AppTile(
                  appId: entry.appId,
                  name: entry.name,
                  iconUrl: entry.iconUrl,
                  busy: _busy.contains(entry.appId),
                  badge: entry.hasUpdate,
                  onTap: () => unawaited(_openEntry(entry)),
                  onLongPress: () => _moreEntry(entry),
                );
              },
            ),
          ),
        );
      }

      children.add(_SectionTitle(tr(c, 'miniAppsMyApps')));
      final mine = _mine(library);
      if (mine.isEmpty && widget.onLibrary == null) {
        children.add(
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 2, 16, 8),
            child: Text(
              tr(c, 'miniAppsLibraryEmpty'),
              style: const TextStyle(
                fontSize: 12.5,
                height: 1.4,
                color: QChatColors.muted,
              ),
            ),
          ),
        );
      } else {
        children.add(
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 0, 8, 0),
            child: Wrap(
              children: [
                for (final entry in mine)
                  _AppTile(
                    appId: entry.appId,
                    name: entry.name,
                    iconUrl: entry.iconUrl,
                    busy: _busy.contains(entry.appId),
                    badge: entry.hasUpdate,
                    onTap: () => unawaited(_openEntry(entry)),
                    onLongPress: () => _moreEntry(entry),
                  ),
                if (widget.onLibrary != null)
                  _ManageTile(
                    label: tr(c, 'miniAppsManage'),
                    onTap: widget.onLibrary!,
                  ),
              ],
            ),
          ),
        );
      }
      children.add(
        Container(
          height: .5,
          margin: const EdgeInsets.fromLTRB(14, 8, 14, 0),
          color: ink(c).withValues(alpha: .07),
        ),
      );
    }

    if (_apps.isEmpty) {
      children.add(QChatEmptyState(tr(c, 'miniAppsEmpty'), icon: 'miniApps'));
    } else {
      children.add(_SectionTitle(tr(c, 'miniAppsDiscover')));
      for (final (label, apps) in _grouped(_apps)) {
        children.add(_CategoryHeader(label: label, count: apps.length));
        for (final app in apps) {
          children.add(_discoverRow(c, app));
        }
      }
    }
    if (_refreshing) children.add(_refreshDots());

    return QChatRefresh(
      onRefresh: () => _load(pull: true),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.only(bottom: 28),
        children: children,
      ),
    );
  }

  Widget _discoverRow(BuildContext c, StoreApp app) {
    final library = _library;
    return _DiscoverRow(
      app: app,
      installed: library?.entry(app.appId)?.isInstalled ?? false,
      update: library?.entry(app.appId)?.hasUpdate ?? false,
      busy: _busy.contains(app.appId),
      onTap: () => unawaited(_open(widget.onOpen, app)),
      onLongPress: widget.onMore == null ? null : () => widget.onMore!(app),
      onMore: widget.onMore == null ? null : () => widget.onMore!(app),
    );
  }

  void _moreEntry(MiniAppLibraryEntry entry) {
    final onMore = widget.onMore;
    if (onMore == null) return;
    for (final app in _apps) {
      if (app.appId == entry.appId) {
        onMore(app);
        return;
      }
    }
    // An app that is not in the current listing has no detail payload; the
    // library screen still shows and manages it.
    widget.onLibrary?.call();
  }

  Widget _refreshDots() => const Padding(
    padding: EdgeInsets.symmetric(vertical: 18),
    child: Center(child: QChatDots()),
  );

  Widget _errorView(BuildContext c) {
    final error = _error!;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const QChatIcon('miniApps', size: 46, color: QChatColors.muted),
            const SizedBox(height: 16),
            Text(
              tr(c, 'miniAppsError'),
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w600,
                color: ink(c),
              ),
            ),
            const SizedBox(height: 6),
            Text(
              error.code,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 11.5, color: QChatColors.muted),
            ),
            const SizedBox(height: 18),
            QChatButton(
              tr(c, 'miniAppsRetry'),
              onTap: () => unawaited(_load()),
            ),
          ],
        ),
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
    child: Text(
      text,
      style: TextStyle(
        fontSize: 13,
        height: 1.2,
        fontWeight: FontWeight.w600,
        color: ink(context),
      ),
    ),
  );
}

class _CategoryHeader extends StatelessWidget {
  const _CategoryHeader({required this.label, required this.count});

  final String label;
  final int count;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
    child: Row(
      children: [
        Expanded(
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 12,
              height: 1.2,
              fontWeight: FontWeight.w500,
              color: QChatColors.muted,
            ),
          ),
        ),
        Text(
          '$count',
          style: const TextStyle(
            fontSize: 11,
            height: 1.2,
            color: QChatColors.muted,
          ),
        ),
      ],
    ),
  );
}

/// One icon tile in 最近使用 or my apps: icon on top, name below, like WeChat's
/// Mini Program panel.
class _AppTile extends StatefulWidget {
  const _AppTile({
    required this.appId,
    required this.name,
    required this.iconUrl,
    required this.busy,
    required this.badge,
    required this.onTap,
    this.onLongPress,
  });

  final String appId;
  final String name;
  final String iconUrl;
  final bool busy;

  /// Shows the small update dot on the icon.
  final bool badge;

  final VoidCallback onTap;
  final VoidCallback? onLongPress;

  @override
  State<_AppTile> createState() => _AppTileState();
}

class _AppTileState extends State<_AppTile> {
  bool _pressed = false;

  void _press(bool value) {
    if (_pressed == value || !mounted) return;
    setState(() => _pressed = value);
  }

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 78,
    child: GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: (_) => _press(true),
      onTapUp: (_) => _press(false),
      onTapCancel: () => _press(false),
      onTap: widget.busy ? null : widget.onTap,
      onLongPress: widget.onLongPress,
      child: AnimatedOpacity(
        duration: qchatDuration(context),
        opacity: _pressed ? .6 : 1,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  StoreAppIcon(
                    appId: widget.appId,
                    name: widget.name,
                    iconUrl: widget.iconUrl,
                    size: 56,
                  ),
                  if (widget.busy)
                    Positioned.fill(
                      child: Container(
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: const Color(0x66000000),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: const QChatDots(size: 18),
                      ),
                    ),
                  if (widget.badge && !widget.busy)
                    Positioned(
                      top: 1,
                      right: 1,
                      child: Container(
                        width: 9,
                        height: 9,
                        decoration: BoxDecoration(
                          color: QChatColors.danger,
                          shape: BoxShape.circle,
                          border: Border.all(
                            color: surface(context),
                            width: 1.5,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                widget.name,
                maxLines: 1,
                textAlign: TextAlign.center,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 11.5,
                  height: 1.2,
                  color: ink(context),
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// The "manage" tile that ends my apps and opens the library.
class _ManageTile extends StatefulWidget {
  const _ManageTile({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  State<_ManageTile> createState() => _ManageTileState();
}

class _ManageTileState extends State<_ManageTile> {
  bool _pressed = false;

  void _press(bool value) {
    if (_pressed == value || !mounted) return;
    setState(() => _pressed = value);
  }

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 78,
    child: GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: (_) => _press(true),
      onTapUp: (_) => _press(false),
      onTapCancel: () => _press(false),
      onTap: widget.onTap,
      child: AnimatedOpacity(
        duration: qchatDuration(context),
        opacity: _pressed ? .6 : 1,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 56,
                height: 56,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: qchatFill(context),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: ink(context).withValues(alpha: .07),
                    width: .5,
                  ),
                ),
                child: const QChatIcon(
                  'more',
                  size: 20,
                  color: QChatColors.muted,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                widget.label,
                maxLines: 1,
                textAlign: TextAlign.center,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 11.5,
                  height: 1.2,
                  color: QChatColors.muted,
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// One app in the discover list: tap opens, the more button and a long press
/// reach the detail screen.
class _DiscoverRow extends StatefulWidget {
  const _DiscoverRow({
    required this.app,
    required this.installed,
    required this.update,
    required this.busy,
    required this.onTap,
    this.onLongPress,
    this.onMore,
  });

  final StoreApp app;
  final bool installed;
  final bool update;
  final bool busy;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;
  final VoidCallback? onMore;

  @override
  State<_DiscoverRow> createState() => _DiscoverRowState();
}

class _DiscoverRowState extends State<_DiscoverRow> {
  bool _pressed = false;

  void _press(bool value) {
    if (_pressed == value || !mounted) return;
    setState(() => _pressed = value);
  }

  @override
  Widget build(BuildContext context) {
    final app = widget.app;
    final category = storeCategoryLabel(context, app.category);
    final meta = [
      if (category.isNotEmpty) category,
      'v${app.version}',
      '${tr(context, 'miniAppsBy')} ${app.developerName}',
    ].join(' · ');
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 0, 12, 8),
      decoration: BoxDecoration(
        color: _pressed ? _pressedSurface(context) : surface(context),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: ink(context).withValues(alpha: .06),
          width: .5,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: widget.busy ? null : (_) => _press(true),
        onTapUp: widget.busy ? null : (_) => _press(false),
        onTapCancel: widget.busy ? null : () => _press(false),
        onTap: widget.busy ? null : widget.onTap,
        onLongPress: widget.onLongPress,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 4, 10),
          child: Row(
            children: [
              Stack(
                children: [
                  StoreAppIcon(
                    appId: app.appId,
                    name: app.name,
                    iconUrl: app.iconUrl,
                    size: 46,
                  ),
                  if (widget.busy)
                    Positioned.fill(
                      child: Container(
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: const Color(0x66000000),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: const QChatDots(size: 16),
                      ),
                    ),
                ],
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      app.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 15,
                        height: 1.2,
                        fontWeight: FontWeight.w600,
                        color: ink(context),
                      ),
                    ),
                    if (app.description.isNotEmpty) ...[
                      const SizedBox(height: 3),
                      Text(
                        app.description,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 12,
                          height: 1.3,
                          color: QChatColors.muted,
                        ),
                      ),
                    ],
                    const SizedBox(height: 4),
                    Text(
                      meta,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 10.5,
                        height: 1.2,
                        color: QChatColors.muted,
                      ),
                    ),
                  ],
                ),
              ),
              if (widget.update)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 7,
                    vertical: 2.5,
                  ),
                  decoration: BoxDecoration(
                    color: QChatColors.green.withValues(alpha: .12),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    tr(context, 'miniAppsUpdate'),
                    style: const TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w600,
                      color: QChatColors.green,
                    ),
                  ),
                )
              else if (widget.installed)
                const Padding(
                  padding: EdgeInsets.only(left: 4),
                  child: QChatIcon(
                    'select',
                    size: 13,
                    color: QChatColors.muted,
                  ),
                ),
              if (widget.onMore != null)
                QChatIconButton(
                  'more',
                  label: tr(context, 'miniAppsMoreActions'),
                  size: 18,
                  onTap: widget.onMore,
                )
              else
                const SizedBox(width: 8),
            ],
          ),
        ),
      ),
    );
  }
}

Color _pressedSurface(BuildContext c) =>
    qchatDark(c) ? const Color(0xff262626) : const Color(0xfff2f2f2);
