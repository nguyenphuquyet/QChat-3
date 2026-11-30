import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/design_system/components.dart';
import '../../core/design_system/qchat_animations.dart';
import '../../core/localization/strings.dart';
import 'store_api.dart';

/// Discover tab of the Mini App store, reading `/api/v1/store/apps`.
///
/// The store is a read-only projection (ADR 031), so this screen never writes:
/// it loads the stable listing once, filters it locally by search and category,
/// and hands the selected app to the caller. The detail, install and library
/// surfaces are separate screens; this one only answers "what is in the store".
class MiniAppsStoreScreen extends ConsumerStatefulWidget {
  const MiniAppsStoreScreen({super.key, this.api, this.onOpen});

  /// Injected in tests; the route builder leaves it null and the screen reads
  /// the authenticated client from the provider.
  final StoreApi? api;
  final ValueChanged<StoreApp>? onOpen;

  @override
  ConsumerState<MiniAppsStoreScreen> createState() =>
      _MiniAppsStoreScreenState();
}

class _MiniAppsStoreScreenState extends ConsumerState<MiniAppsStoreScreen> {
  final _search = TextEditingController();

  StoreApi? _api;
  bool _loading = true;
  bool _refreshing = false;
  StoreFailure? _error;
  List<StoreApp> _apps = const [];
  String _query = '';
  String _category = '';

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
    try {
      final apps = await _store.list();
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

  List<String> get _categories {
    final seen = <String>{};
    for (final app in _apps) {
      if (app.category.isNotEmpty) seen.add(app.category);
    }
    final list = seen.toList()..sort();
    return list;
  }

  List<StoreApp> get _visible {
    final query = _query.trim().toLowerCase();
    return _apps
        .where((app) {
          if (_category.isNotEmpty && app.category != _category) return false;
          if (query.isEmpty) return true;
          return app.name.toLowerCase().contains(query) ||
              app.description.toLowerCase().contains(query) ||
              app.developerName.toLowerCase().contains(query);
        })
        .toList(growable: false);
  }

  void _selectCategory(String category) {
    setState(() => _category = _category == category ? '' : category);
  }

  @override
  Widget build(BuildContext context) {
    return QChatPage(
      title: tr(context, 'miniAppsTitle'),
      glassHeader: false,
      leading: QChatIconButton(
        'back',
        label: tr(context, 'back'),
        onTap: () => Navigator.of(context).maybePop(),
      ),
      trailing: QChatIconButton(
        'refresh',
        label: tr(context, 'miniAppsRefresh'),
        onTap: () => unawaited(_load(pull: true)),
      ),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
            child: QChatTextInput(
              controller: _search,
              hint: tr(context, 'miniAppsSearchHint'),
              onChanged: (value) => setState(() => _query = value),
            ),
          ),
          if (_categories.isNotEmpty) _categoryBar(context),
          Container(height: .5, color: ink(context).withValues(alpha: .07)),
          Expanded(child: _content(context)),
        ],
      ),
    );
  }

  Widget _categoryBar(BuildContext c) => SizedBox(
    height: 40,
    child: ListView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.fromLTRB(14, 6, 14, 6),
      children: [
        _CategoryChip(
          label: tr(c, 'miniAppsAll'),
          selected: _category.isEmpty,
          onTap: () => _selectCategory(''),
        ),
        for (final category in _categories)
          _CategoryChip(
            label: storeCategoryLabel(c, category),
            selected: _category == category,
            onTap: () => _selectCategory(category),
          ),
      ],
    ),
  );

  Widget _content(BuildContext c) {
    if (_loading) {
      return Center(child: QChatLoading(label: tr(c, 'miniAppsLoading')));
    }
    if (_error != null) {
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
                _error!.code,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 11.5,
                  color: QChatColors.muted,
                ),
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
    final visible = _visible;
    if (visible.isEmpty) {
      return QChatEmptyState(
        _query.isEmpty && _category.isEmpty
            ? tr(c, 'miniAppsEmpty')
            : tr(c, 'miniAppsNoResults'),
        icon: 'miniApps',
      );
    }
    return QChatRefresh(
      onRefresh: () => _load(pull: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 28),
        itemCount: visible.length + 1,
        itemBuilder: (context, index) {
          if (index == visible.length) {
            if (_refreshing) {
              return const Padding(
                padding: EdgeInsets.symmetric(vertical: 18),
                child: Center(child: QChatDots()),
              );
            }
            return const SizedBox.shrink();
          }
          final app = visible[index];
          return _StoreAppCard(
            app: app,
            onTap: widget.onOpen == null ? null : () => widget.onOpen!(app),
          );
        },
      ),
    );
  }
}

/// Localized category name, falling back to the raw value for a category this
/// build does not translate yet.
String storeCategoryLabel(BuildContext context, String category) {
  if (category.isEmpty) return '';
  final key = 'miniAppsCat${category[0].toUpperCase()}${category.substring(1)}';
  final label = tr(context, key);
  return label == key
      ? '${category[0].toUpperCase()}${category.substring(1)}'
      : label;
}

class _CategoryChip extends StatelessWidget {
  const _CategoryChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: GestureDetector(
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: AnimatedContainer(
          duration: qchatDuration(context),
          alignment: Alignment.center,
          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 6),
          decoration: BoxDecoration(
            color: selected
                ? QChatColors.green.withValues(alpha: .12)
                : surface(context),
            borderRadius: BorderRadius.circular(999),
            border: Border.all(
              color: selected
                  ? QChatColors.green.withValues(alpha: .55)
                  : ink(context).withValues(alpha: .08),
              width: .5,
            ),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12.5,
              height: 1.1,
              fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
              color: selected ? QChatColors.green : QChatColors.muted,
            ),
          ),
        ),
      ),
    );
  }
}

class _StoreAppCard extends StatefulWidget {
  const _StoreAppCard({required this.app, required this.onTap});

  final StoreApp app;
  final VoidCallback? onTap;

  @override
  State<_StoreAppCard> createState() => _StoreAppCardState();
}

class _StoreAppCardState extends State<_StoreAppCard> {
  bool _pressed = false;

  void _press(bool value) {
    if (_pressed == value || !mounted) return;
    setState(() => _pressed = value);
  }

  @override
  Widget build(BuildContext context) {
    final app = widget.app;
    final category = storeCategoryLabel(context, app.category);
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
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
        onTapDown: widget.onTap == null ? null : (_) => _press(true),
        onTapUp: widget.onTap == null ? null : (_) => _press(false),
        onTapCancel: widget.onTap == null ? null : () => _press(false),
        onTap: widget.onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _StoreAppIcon(app: app),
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
                        fontSize: 15.5,
                        height: 1.2,
                        fontWeight: FontWeight.w600,
                        color: ink(context),
                      ),
                    ),
                    if (app.description.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        app.description,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 12.5,
                          height: 1.35,
                          color: QChatColors.muted,
                        ),
                      ),
                    ],
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        if (category.isNotEmpty)
                          Flexible(child: _CategoryPill(label: category)),
                        const SizedBox(width: 8),
                        Text(
                          'v${app.version}',
                          style: const TextStyle(
                            fontSize: 10.5,
                            color: QChatColors.muted,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            '${tr(context, 'miniAppsBy')} ${app.developerName}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            textAlign: TextAlign.right,
                            style: const TextStyle(
                              fontSize: 10.5,
                              color: QChatColors.muted,
                            ),
                          ),
                        ),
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

class _CategoryPill extends StatelessWidget {
  const _CategoryPill({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
    decoration: BoxDecoration(
      color: QChatColors.green.withValues(alpha: .11),
      borderRadius: BorderRadius.circular(4),
    ),
    child: Text(
      label,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: const TextStyle(
        fontSize: 10.5,
        height: 1.25,
        fontWeight: FontWeight.w500,
        color: QChatColors.green,
      ),
    ),
  );
}

Color _pressedSurface(BuildContext c) =>
    qchatDark(c) ? const Color(0xff262626) : const Color(0xfff2f2f2);

const _appTints = [
  Color(0xff07c160),
  Color(0xff168fe5),
  Color(0xfff5a33a),
  Color(0xffef6269),
  Color(0xff7970da),
  Color(0xff16b8bb),
];

class _StoreAppIcon extends StatelessWidget {
  const _StoreAppIcon({required this.app});

  final StoreApp app;

  /// One size on the discovery list; a larger icon belongs to the detail
  /// screen, which has its own header.
  static const double size = 52;

  Color get _tint {
    var hash = 7;
    for (final unit in '${app.appId}${app.name}'.codeUnits) {
      hash = (hash * 31 + unit) & 0x7fffffff;
    }
    return _appTints[hash % _appTints.length];
  }

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(size * .25);
    final base = _tint;
    final hsl = HSLColor.fromColor(base);
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            base,
            hsl.withLightness((hsl.lightness - .09).clamp(0.0, 1.0)).toColor(),
          ],
        ),
        borderRadius: radius,
      ),
      child: Text(
        app.name.isEmpty ? '?' : app.name.characters.first.toUpperCase(),
        style: TextStyle(
          fontSize: size * .4,
          height: 1,
          fontWeight: FontWeight.w600,
          color: QChatColors.white,
        ),
      ),
    );
    if (app.iconUrl.isEmpty) return fallback;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: radius,
        border: Border.all(
          color: ink(context).withValues(alpha: .06),
          width: .5,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: Image.network(
        app.iconUrl,
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) => fallback,
      ),
    );
  }
}
