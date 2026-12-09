import 'dart:async';

import 'package:flutter/cupertino.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/design_system/components.dart';
import '../../core/design_system/qchat_animations.dart';
import '../../core/localization/strings.dart';
import 'miniapp_library.dart';
import 'store_api.dart';
import 'store_app_icon.dart';
import 'store_cache.dart';
import 'store_labels.dart';

/// Opens one store app. The caller installs it when needed and pushes the page,
/// so a tap on a tile is enough to start a Mini App (WeChat behaviour).
typedef MiniAppOpenApp = Future<void> Function(StoreApp app);

/// Opens one row of the local library (recent or favorite). The caller opens
/// the installed version, or installs the latest release first.
typedef MiniAppOpenLibraryEntry =
    Future<void> Function(MiniAppLibraryEntry entry);

/// The Mini App hub, drawn as WeChat's Mini Program panel.
///
/// The page is the grey WeChat background with white rounded cards stacked on
/// it, not a store page:
///
/// * the search field sits under the header,
/// * 最近使用 (recent) is one card with a chevron in its title row,
/// * 我的常用 (frequently used) is one card whose title row links to the
///   library ("My mini programs ›"),
/// * 发现小程序 (discover) is a small grey label over one card per category,
///   each with a title row and up to two app rows.
///
/// A tap opens: [onOpen] / [onOpenInstalled] download and launch as needed, and
/// the tile shows a spinner until the caller returns. The detail screen (with
/// the permission disclosure) stays behind a long press, because opening must
/// not require a detour through it. The capsule menu inside a session is the
/// WeChat route to the same detail screen.
class MiniAppsStoreScreen extends ConsumerStatefulWidget {
  const MiniAppsStoreScreen({
    super.key,
    this.api,
    this.library,
    this.cache,
    this.onOpen,
    this.onOpenInstalled,
    this.onMore,
    this.onLibrary,
    this.category,
    this.onCategory,
  });

  /// Injected in tests; the route builder leaves it null and the screen reads
  /// the authenticated client from the provider.
  final StoreApi? api;

  /// The local index behind 最近使用 and 我的常用. Without it the screen is the
  /// discover panel only.
  final MiniAppLibrary? library;

  /// The last successful listing. The panel paints from it before the network
  /// answers and keeps its rows when the request fails; null disables the cache
  /// (tests that do not care about it).
  final StoreCatalogCache? cache;

  /// Tap on a store app: install if needed, then open.
  final MiniAppOpenApp? onOpen;

  /// Tap on a local entry: open the installed version, or install it first.
  final MiniAppOpenLibraryEntry? onOpenInstalled;

  /// A long press on an app: the detail screen with permissions.
  final ValueChanged<StoreApp>? onMore;

  /// Opens the library (management, updates, cache, settings). WeChat puts it
  /// on the header's person icon and on 我的常用's "My mini programs" link.
  final VoidCallback? onLibrary;

  /// When set, the panel is the dedicated category page: it lists every app in
  /// this category instead of the hub's local and discover sections. The empty
  /// string is the uncategorised group.
  final String? category;

  /// The chevron on a discover card. The route pushes the category page; null
  /// hides the chevron.
  final ValueChanged<String>? onCategory;

  @override
  ConsumerState<MiniAppsStoreScreen> createState() =>
      _MiniAppsStoreScreenState();
}

class _MiniAppsStoreScreenState extends ConsumerState<MiniAppsStoreScreen> {
  final _search = TextEditingController();

  /// App ids with a tap in flight; the tile spins and ignores a second tap.
  final Set<String> _busy = <String>{};

  StoreApi? _api;
  bool _storeLoading = true;
  bool _refreshing = false;
  StoreFailure? _error;
  List<StoreApp> _apps = const [];
  bool _stale = false;
  String _query = '';

  MiniAppLibrary? get _library => widget.library;

  StoreApi get _store =>
      _api ??= widget.api ?? StoreApi(ref.read(clientProvider).dio);

  @override
  void initState() {
    super.initState();
    _search.addListener(_onSearchChanged);
    unawaited(_load());
  }

  @override
  void dispose() {
    _search.removeListener(_onSearchChanged);
    _search.dispose();
    super.dispose();
  }

  void _onSearchChanged() {
    if (!mounted) return;
    setState(() => _query = _search.text);
  }

  /// Paint what the device already has, then ask the store.
  ///
  /// The local index and the cached listing are both on disk, so the panel is
  /// on screen in one frame; the listing request fills the discover cards in
  /// the background. A failed request never blanks the panel: cached rows and
  /// the local cards stay, and the code is reported inline.
  ///
  /// Neither disk read gates the request: a slow disk or a slow provider must
  /// not add its latency to the network call, so both start at once.
  Future<void> _load({bool pull = false}) async {
    if (pull) {
      setState(() => _refreshing = true);
    } else {
      setState(() {
        _storeLoading = true;
        _error = null;
      });
    }
    unawaited(_loadLibrary());
    if (_apps.isEmpty) unawaited(_loadCache());
    await _loadStore();
  }

  Future<void> _loadLibrary() async {
    final library = _library;
    if (library == null) return;
    try {
      await library.load();
    } on Object {
      // The discover panel must still render when the local index cannot be
      // read; the library screen shows the local error by itself.
    }
    if (mounted) setState(() {});
  }

  Future<void> _loadCache() async {
    final cache = widget.cache;
    if (cache == null) return;
    final cached = await cache.read();
    if (cached == null || cached.isEmpty || !mounted) return;
    // A late read must not overwrite rows the store already delivered.
    if (_apps.isNotEmpty && !_stale) return;
    setState(() {
      _apps = cached;
      // With the request already failed, these rows are the saved fallback.
      _stale = _error != null;
    });
  }

  Future<void> _loadStore() async {
    final library = _library;
    try {
      final apps = await _store.list();
      if (library != null) {
        try {
          await library.mergeStore(apps);
          final removed = await library.pruneMissing(
            apps,
            isGone: _store.isGone,
          );
          if (removed.isNotEmpty && mounted) {
            showQChatToast(
              context,
              tr(
                context,
                'miniAppsRemovedFromStore',
              ).replaceAll('{n}', '${removed.length}'),
            );
          }
        } on Object {
          // Same rule: a local index write is not a store failure.
        }
      }
      if (!mounted) return;
      setState(() {
        _apps = apps;
        _storeLoading = false;
        _refreshing = false;
        _error = null;
        _stale = false;
      });
      unawaited(widget.cache?.write(apps) ?? Future<void>.value());
    } on StoreFailure catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error;
        _storeLoading = false;
        _refreshing = false;
        _stale = _apps.isNotEmpty;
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
    final category = widget.category;
    final query = _query.trim().toLowerCase();
    return _apps
        .where((app) {
          if (category != null && app.category != category) return false;
          if (query.isEmpty) return true;
          return app.name.toLowerCase().contains(query) ||
              app.description.toLowerCase().contains(query) ||
              app.developerName.toLowerCase().contains(query) ||
              app.category.toLowerCase().contains(query);
        })
        .toList(growable: false);
  }

  /// The favorites first, then every other installed app, one row per app.
  List<MiniAppLibraryEntry> _mine(MiniAppLibrary library) {
    final seen = <String>{};
    final list = <MiniAppLibraryEntry>[];
    for (final entry in [...library.favorites, ...library.installed]) {
      if (seen.add(entry.appId)) list.add(entry);
    }
    return list.take(8).toList(growable: false);
  }

  /// Store apps grouped by category, translated, with the uncategorized group
  /// last. WeChat's discover panel lists by category; this keeps the same shape
  /// for a store that returns one. The raw key travels with the label so the
  /// chevron can open the category page.
  List<(String, String, List<StoreApp>)> _grouped(List<StoreApp> apps) {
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
          key,
          key.isEmpty
              ? tr(context, 'miniAppsAll')
              : storeCategoryLabel(context, key),
          groups[key]!,
        ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final canOpenLibrary = widget.onLibrary != null;
    final category = widget.category;
    final title = category == null
        ? tr(context, 'miniAppsTitle')
        : category.isEmpty
        ? tr(context, 'miniAppsAll')
        : storeCategoryLabel(context, category);
    return QChatPage(
      title: title,
      glassHeader: false,
      trailingWidth: canOpenLibrary ? 56 : 0,
      leading: QChatIconButton(
        'back',
        label: tr(context, 'back'),
        onTap: () => Navigator.of(context).maybePop(),
      ),
      trailing: canOpenLibrary
          ? QChatIconButton(
              'me',
              label: tr(context, 'miniAppsLibrary'),
              onTap: widget.onLibrary,
            )
          : null,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 8),
            child: _PanelSearch(controller: _search),
          ),
          Expanded(child: _content(context)),
        ],
      ),
    );
  }

  Widget _content(BuildContext c) {
    if (_query.trim().isNotEmpty) return _searchView(c);
    if (widget.category != null) return _categoryView(c);

    final library = _library;
    final children = <Widget>[];
    if (library != null) {
      final recents = library.recent.take(8).toList(growable: false);
      if (recents.isNotEmpty) {
        children.add(
          _HubCard(
            children: [
              _CardHeader(
                title: tr(c, 'miniAppsRecent'),
                onTrailing: widget.onLibrary,
              ),
              _TileGrid(
                children: [
                  for (final entry in recents)
                    _HubTile(
                      appId: entry.appId,
                      name: entry.name,
                      iconUrl: entry.iconUrl,
                      busy: _busy.contains(entry.appId),
                      badge: entry.hasUpdate,
                      onTap: () => unawaited(_openEntry(entry)),
                      onLongPress: () => _moreEntry(entry),
                    ),
                ],
              ),
            ],
          ),
        );
      }

      final mine = _mine(library);
      if (mine.isNotEmpty || widget.onLibrary != null) {
        children.add(
          _HubCard(
            children: [
              _CardHeader(
                title: tr(c, 'miniAppsFrequent'),
                action: widget.onLibrary == null
                    ? null
                    : tr(c, 'miniAppsMyApps'),
                onTrailing: widget.onLibrary,
              ),
              if (mine.isEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 2, 16, 14),
                  child: Text(
                    tr(c, 'miniAppsLibraryEmpty'),
                    style: const TextStyle(
                      fontSize: 12.5,
                      height: 1.4,
                      color: QChatColors.muted,
                    ),
                  ),
                )
              else
                _TileGrid(
                  children: [
                    for (final entry in mine)
                      _HubTile(
                        appId: entry.appId,
                        name: entry.name,
                        iconUrl: entry.iconUrl,
                        busy: _busy.contains(entry.appId),
                        badge: entry.hasUpdate,
                        onTap: () => unawaited(_openEntry(entry)),
                        onLongPress: () => _moreEntry(entry),
                      ),
                  ],
                ),
            ],
          ),
        );
      }
    }

    children.addAll(_discoverArea(c));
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

  /// Search over the listing. It reports a first-load spinner and a failed
  /// request the same way the discover area does, so the two never disagree.
  Widget _searchView(BuildContext c) {
    final results = _visible;
    final error = _error;
    final Widget body;
    if (results.isNotEmpty) {
      body = _HubCard(
        children: [for (final app in results) _discoverRow(c, app)],
      );
    } else if (_storeLoading && _apps.isEmpty) {
      body = const Padding(
        padding: EdgeInsets.symmetric(vertical: 64),
        child: Center(child: QChatLoading()),
      );
    } else if (error != null && _apps.isEmpty) {
      body = _storeErrorCard(c, error);
    } else {
      return QChatEmptyState(tr(c, 'miniAppsNoResults'), icon: 'miniApps');
    }
    return QChatRefresh(
      onRefresh: () => _load(pull: true),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.only(bottom: 28),
        children: [body, if (_refreshing) _refreshDots()],
      ),
    );
  }

  /// The dedicated category page: every app in the category, with the same
  /// install/open row as the discover cards. The hub's local and discover
  /// sections do not appear here.
  Widget _categoryView(BuildContext c) {
    final apps = _visible;
    final error = _error;
    final Widget body;
    if (apps.isNotEmpty) {
      body = _HubCard(
        children: [for (final app in apps) _discoverRow(c, app)],
      );
    } else if (_storeLoading && _apps.isEmpty) {
      body = const Padding(
        padding: EdgeInsets.symmetric(vertical: 64),
        child: Center(child: QChatLoading()),
      );
    } else if (error != null && _apps.isEmpty) {
      body = _storeErrorCard(c, error);
    } else {
      return QChatEmptyState(tr(c, 'miniAppsNoResults'), icon: 'miniApps');
    }
    return QChatRefresh(
      onRefresh: () => _load(pull: true),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.only(bottom: 28),
        children: [body, if (_refreshing) _refreshDots()],
      ),
    );
  }

  /// 发现小程序: cached or fetched cards, a bare spinner while the first request
  /// is in flight, and an inline card when it fails.
  ///
  /// Nothing here replaces the local cards above it: a slow or unreachable store
  /// must never blank 最近使用 or 我的常用.
  List<Widget> _discoverArea(BuildContext c) {
    if (_apps.isEmpty) {
      if (_storeLoading) {
        return const [
          Padding(
            padding: EdgeInsets.symmetric(vertical: 48),
            child: Center(child: QChatLoading()),
          ),
        ];
      }
      final error = _error;
      if (error != null) return [_storeErrorCard(c, error)];
      return [QChatEmptyState(tr(c, 'miniAppsEmpty'), icon: 'miniApps')];
    }
    return [
      if (_stale) _staleNotice(c),
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 8),
        child: Text(
          tr(c, 'miniAppsDiscover'),
          style: const TextStyle(
            fontSize: 13.5,
            height: 1.2,
            color: QChatColors.muted,
          ),
        ),
      ),
      for (final (key, label, apps) in _grouped(_apps))
        _categoryCard(c, key, label, apps),
    ];
  }

  /// Cached rows that the last request could not refresh: a quiet line (with
  /// the real code) and one tap to retry, not an error screen.
  Widget _staleNotice(BuildContext c) {
    final code = _error?.code;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 4, 12, 2),
      child: Row(
        children: [
          Expanded(
            child: Text(
              code == null
                  ? tr(c, 'miniAppsStale')
                  : '${tr(c, 'miniAppsStale')} ($code)',
              style: const TextStyle(
                fontSize: 12,
                height: 1.35,
                color: QChatColors.muted,
              ),
            ),
          ),
          GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => unawaited(_load(pull: true)),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
              child: Text(
                tr(c, 'miniAppsRetry'),
                style: const TextStyle(
                  fontSize: 12.5,
                  height: 1.2,
                  fontWeight: FontWeight.w500,
                  color: QChatColors.green,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// A failed listing, reported inside the panel: the icon, the message, the
  /// real code and a retry link.
  Widget _storeErrorCard(BuildContext c, StoreFailure error) => Container(
    margin: const EdgeInsets.fromLTRB(12, 6, 12, 8),
    padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
    decoration: BoxDecoration(
      color: surface(c),
      borderRadius: BorderRadius.circular(12),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            const QChatIcon('miniApps', size: 20, color: QChatColors.muted),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                tr(c, 'miniAppsError'),
                style: TextStyle(
                  fontSize: 14,
                  height: 1.25,
                  fontWeight: FontWeight.w600,
                  color: ink(c),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        Text(
          error.code,
          style: const TextStyle(
            fontSize: 11.5,
            height: 1.3,
            color: QChatColors.muted,
          ),
        ),
        const SizedBox(height: 8),
        GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: () => unawaited(_load(pull: true)),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Text(
              tr(c, 'miniAppsRetry'),
              style: const TextStyle(
                fontSize: 13,
                height: 1.2,
                fontWeight: FontWeight.w500,
                color: QChatColors.green,
              ),
            ),
          ),
        ),
      ],
    ),
  );

  /// One discover card: the category title row and up to six apps.
  ///
  /// The title row is a link to the dedicated category page; it never opens a
  /// modal list. The route supplies [MiniAppsStoreScreen.onCategory]; without it
  /// the row is inert and the chevron is hidden.
  Widget _categoryCard(
    BuildContext c,
    String key,
    String label,
    List<StoreApp> apps,
  ) {
    final rows = apps.take(6).toList(growable: false);
    return _HubCard(
      children: [
        _CardHeader(
          title: label,
          onTrailing: widget.onCategory == null
              ? null
              : () => widget.onCategory!(key),
        ),
        for (final app in rows) _discoverRow(c, app),
      ],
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
}

/// The panel's search field: a white pill with the magnifier and the hint
/// centred as one group while it is empty, WeChat's layout.
class _PanelSearch extends StatefulWidget {
  const _PanelSearch({required this.controller});

  final TextEditingController controller;

  @override
  State<_PanelSearch> createState() => _PanelSearchState();
}

class _PanelSearchState extends State<_PanelSearch> {
  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_changed);
  }

  @override
  void didUpdateWidget(covariant _PanelSearch oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_changed);
      widget.controller.addListener(_changed);
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_changed);
    super.dispose();
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext c) {
    final empty = widget.controller.text.isEmpty;
    return Container(
      height: 40,
      decoration: BoxDecoration(
        color: surface(c),
        borderRadius: BorderRadius.circular(8),
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        alignment: Alignment.center,
        children: [
          CupertinoTextField(
            key: const Key('miniAppsSearchField'),
            controller: widget.controller,
            padding: EdgeInsets.fromLTRB(empty ? 14 : 36, 9, 36, 9),
            placeholder: '',
            cursorColor: QChatColors.green,
            textAlign: TextAlign.start,
            style: TextStyle(fontSize: 16, height: 1.2, color: ink(c)),
            decoration: const BoxDecoration(color: QChatColors.transparent),
          ),
          if (empty)
            IgnorePointer(
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const QChatIcon(
                    'search',
                    size: 19,
                    color: QChatColors.muted,
                  ),
                  const SizedBox(width: 9),
                  Text(
                    tr(c, 'miniAppsSearchHint'),
                    style: const TextStyle(
                      fontSize: 16,
                      height: 1.2,
                      color: QChatColors.muted,
                    ),
                  ),
                ],
              ),
            )
          else
            Positioned(
              left: 12,
              child: IgnorePointer(
                child: QChatIcon(
                  'search',
                  size: 19,
                  color: QChatColors.muted,
                ),
              ),
            ),
          if (!empty)
            Positioned(
              right: 4,
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: widget.controller.clear,
                child: const Padding(
                  padding: EdgeInsets.all(6),
                  child: QChatIcon(
                    'close',
                    size: 17,
                    color: QChatColors.muted,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// One white rounded card of the panel.
class _HubCard extends StatelessWidget {
  const _HubCard({required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.fromLTRB(12, 4, 12, 8),
    decoration: BoxDecoration(
      color: surface(context),
      borderRadius: BorderRadius.circular(12),
    ),
    clipBehavior: Clip.antiAlias,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    ),
  );
}

/// A card title row: the section name on the left, an optional chevron (and a
/// grey action label) on the right. The whole row is the tap target.
class _CardHeader extends StatefulWidget {
  const _CardHeader({required this.title, this.action, this.onTrailing});

  final String title;

  /// Grey label before the chevron, e.g. "My mini programs".
  final String? action;

  /// Null hides the chevron and makes the row inert.
  final VoidCallback? onTrailing;

  @override
  State<_CardHeader> createState() => _CardHeaderState();
}

class _CardHeaderState extends State<_CardHeader> {
  bool _pressed = false;

  void _press(bool value) {
    if (_pressed == value || !mounted) return;
    setState(() => _pressed = value);
  }

  @override
  Widget build(BuildContext context) {
    final action = widget.action;
    final row = Padding(
      padding: const EdgeInsets.fromLTRB(16, 15, 12, 8),
      child: Row(
        children: [
          Expanded(
            child: Text(
              widget.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 16,
                height: 1.2,
                fontWeight: FontWeight.w600,
                color: ink(context),
              ),
            ),
          ),
          if (action != null) ...[
            Text(
              action,
              style: const TextStyle(
                fontSize: 13.5,
                height: 1.2,
                color: QChatColors.muted,
              ),
            ),
            const SizedBox(width: 2),
          ],
          if (widget.onTrailing != null)
            const QChatIcon(
              'chevronRight',
              size: 16,
              color: QChatColors.muted,
            ),
        ],
      ),
    );
    final onTap = widget.onTrailing;
    if (onTap == null) return row;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: (_) => _press(true),
      onTapUp: (_) => _press(false),
      onTapCancel: () => _press(false),
      onTap: onTap,
      child: AnimatedOpacity(
        duration: qchatDuration(context),
        opacity: _pressed ? .55 : 1,
        child: row,
      ),
    );
  }
}

/// Four tiles per row, the rest on the next row. A partial row keeps the same
/// cell width as a full one, like WeChat's panel.
class _TileGrid extends StatelessWidget {
  const _TileGrid({required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    const perRow = 4;
    final rows = <Widget>[];
    for (var start = 0; start < children.length; start += perRow) {
      rows.add(
        Padding(
          padding: const EdgeInsets.fromLTRB(8, 0, 8, 0),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (var index = 0; index < perRow; index++)
                Expanded(
                  child: start + index < children.length
                      ? children[start + index]
                      : const SizedBox.shrink(),
                ),
            ],
          ),
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Column(children: rows),
    );
  }
}

/// One icon tile: icon on top, name below, like WeChat's Mini Program panel.
class _HubTile extends StatefulWidget {
  const _HubTile({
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
  State<_HubTile> createState() => _HubTileState();
}

class _HubTileState extends State<_HubTile> {
  bool _pressed = false;

  void _press(bool value) {
    if (_pressed == value || !mounted) return;
    setState(() => _pressed = value);
  }

  @override
  Widget build(BuildContext context) => GestureDetector(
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
        padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 2),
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
                        shape: BoxShape.circle,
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
                        border: Border.all(color: surface(context), width: 1.5),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 7),
            Text(
              widget.name,
              maxLines: 1,
              textAlign: TextAlign.center,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 12.5,
                height: 1.2,
                color: ink(context),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

/// One app in a discover card: tap opens, a long press reaches the detail
/// screen.
class _DiscoverRow extends StatefulWidget {
  const _DiscoverRow({
    required this.app,
    required this.installed,
    required this.update,
    required this.busy,
    required this.onTap,
    this.onLongPress,
  });

  final StoreApp app;
  final bool installed;
  final bool update;
  final bool busy;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;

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
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: widget.busy ? null : (_) => _press(true),
      onTapUp: widget.busy ? null : (_) => _press(false),
      onTapCancel: widget.busy ? null : () => _press(false),
      onTap: widget.busy ? null : widget.onTap,
      onLongPress: widget.onLongPress,
      child: AnimatedContainer(
        duration: qchatDuration(context),
        color: _pressed ? _pressedSurface(context) : QChatColors.transparent,
        padding: const EdgeInsets.fromLTRB(16, 10, 14, 10),
        child: Row(
          children: [
            Stack(
              children: [
                StoreAppIcon(
                  appId: app.appId,
                  name: app.name,
                  iconUrl: app.iconUrl,
                  size: 56,
                ),
                if (widget.busy)
                  Positioned.fill(
                    child: Container(
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: const Color(0x66000000),
                        shape: BoxShape.circle,
                      ),
                      child: const QChatDots(size: 16),
                    ),
                  ),
              ],
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          app.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 16,
                            height: 1.2,
                            fontWeight: FontWeight.w500,
                            color: ink(context),
                          ),
                        ),
                      ),
                      if (widget.update)
                        Container(
                          margin: const EdgeInsets.only(left: 7),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 2,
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
                          padding: EdgeInsets.only(left: 5),
                          child: QChatIcon(
                            'select',
                            size: 13,
                            color: QChatColors.muted,
                          ),
                        ),
                    ],
                  ),
                  if (app.description.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      app.description,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13.5,
                        height: 1.3,
                        color: QChatColors.muted,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Color _pressedSurface(BuildContext c) =>
    qchatDark(c) ? const Color(0xff262626) : const Color(0xfff2f2f2);
