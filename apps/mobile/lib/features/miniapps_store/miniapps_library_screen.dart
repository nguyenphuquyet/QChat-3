import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/design_system/components.dart';
import '../../core/design_system/dialogs.dart';
import '../../core/localization/strings.dart';
import '../miniapps_host/miniapp_installer.dart';
import '../miniapps_host/miniapp_launcher.dart';
import '../miniapps_host/miniapp_package.dart';
import '../miniapps_host/miniapp_reporting.dart';
import 'miniapp_install_service.dart';
import 'miniapp_library.dart';
import 'store_api.dart';
import 'store_app_icon.dart';
import 'store_labels.dart';

/// The installed library: recent, favorites, installed apps, updates, cache and
/// the local auto-update setting (ADR 038 §3–§4).
///
/// Everything on this screen is per-device. The store is read-only, so the
/// screen merges the store's latest metadata into the local index and never
/// writes an app or a version back to the server.
class MiniAppsLibraryScreen extends ConsumerStatefulWidget {
  const MiniAppsLibraryScreen({
    super.key,
    this.library,
    this.api,
    this.installer,
    this.onOpen,
    this.onBrowseStore,
  });

  /// Injected in tests and by the router; the default is the device index.
  final MiniAppLibrary? library;

  /// Injected in tests; the route leaves it null and reads the authenticated
  /// client from the provider.
  final StoreApi? api;

  /// Injected in tests for the auto-update pass.
  final MiniAppInstallerFlow? installer;

  /// Opens one installed app; the default is the on-device launcher.
  final void Function(MiniAppLibraryEntry entry)? onOpen;

  final VoidCallback? onBrowseStore;

  @override
  ConsumerState<MiniAppsLibraryScreen> createState() =>
      _MiniAppsLibraryScreenState();
}

class _MiniAppsLibraryScreenState extends ConsumerState<MiniAppsLibraryScreen> {
  late final MiniAppLibrary _library = widget.library ?? MiniAppLibrary();
  StoreApi? _api;
  MiniAppInstallerFlow? _installer;

  bool _loading = true;
  bool _busy = false;
  String? _error;
  String? _storeCode;
  MiniAppAutoUpdateReport? _autoReport;

  StoreApi get _store =>
      _api ??= widget.api ?? StoreApi(ref.read(clientProvider).dio);

  MiniAppInstallerFlow get _updater =>
      _installer ??=
          widget.installer ??
          MiniAppInstallService(
            api: _store,
            installer: MiniAppInstaller(),
            telemetry: ref.read(miniAppTelemetryProvider),
          );

  @override
  void initState() {
    super.initState();
    unawaited(_refresh());
  }

  Future<void> _refresh() async {
    setState(() {
      _loading = !_library.isLoaded;
      _error = null;
      _storeCode = null;
    });
    try {
      await _library.load();
    } on Object catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.runtimeType.toString();
        _loading = false;
      });
      return;
    }
    try {
      final apps = await _store.list();
      await _library.mergeStore(apps);
    } on StoreFailure catch (error) {
      // The local library still works without the store; the merge is only for
      // names, icons and the update comparison.
      _storeCode = error.code;
    } on Object catch (error) {
      _storeCode = error.runtimeType.toString();
    }
    MiniAppAutoUpdateReport? report;
    if (_library.settings.autoUpdate) {
      report = await _library.applyAutoUpdates(_updater);
    }
    if (!mounted) return;
    setState(() {
      _autoReport = report;
      _loading = false;
    });
  }

  Future<void> _open(MiniAppLibraryEntry entry) async {
    final installed = entry.installedVersion;
    if (widget.onOpen != null) {
      if (installed == null) return;
      await _library.recordOpened(entry.appId);
      if (mounted) setState(() {});
      widget.onOpen!(entry);
      return;
    }
    // A row in the updates section (or a stale recent/favorite row) installs the
    // store's latest release before the launcher runs. A failed update still
    // opens the version on the device and names the real code, so a tap never
    // dead-ends.
    if (installed != null && !entry.hasUpdate) {
      await _launch(entry.appId, installed, entry);
      return;
    }
    try {
      final result = await _updater.install(
        entry.appId,
        update: installed != null,
      );
      try {
        await _library.recordInstall(result);
      } on Object {
        // The installer already wrote the package; the next load rescans.
      }
      if (!mounted) return;
      setState(() {});
      await _launch(result.appId, result.version, entry);
    } on MiniAppInstallFailure catch (error) {
      await _openAfterFailedUpdate(entry, installed, error.code);
    } on MiniAppPackageError catch (error) {
      await _openAfterFailedUpdate(entry, installed, error.code);
    } on StoreFailure catch (error) {
      await _openAfterFailedUpdate(entry, installed, error.code);
    }
  }

  Future<void> _openAfterFailedUpdate(
    MiniAppLibraryEntry entry,
    String? installed,
    String code,
  ) async {
    if (!mounted) return;
    showQChatToast(
      context,
      '${tr(context, 'miniAppsUpdateFailed')} $code',
    );
    if (installed != null) await _launch(entry.appId, installed, entry);
  }

  Future<void> _launch(
    String appId,
    String version,
    MiniAppLibraryEntry entry,
  ) => openInstalledMiniApp(
    context,
    appId: appId,
    version: version,
    title: entry.name,
    iconUrl: entry.iconUrl,
    telemetry: ref.read(miniAppTelemetryProvider),
    crashReporter: ref.read(miniAppCrashReporterProvider),
    onOpened: () async {
      await _library.recordOpened(entry.appId);
      if (mounted) setState(() {});
    },
  );

  Future<void> _toggleFavorite(MiniAppLibraryEntry entry) async {
    await _library.setFavorite(entry.appId, !entry.favorite);
    if (mounted) setState(() {});
  }

  Future<void> _uninstall(MiniAppLibraryEntry entry) async {
    final confirmed = await confirmAction(
      context,
      tr(context, 'miniAppsUninstall'),
      tr(context, 'miniAppsUninstallConfirm'),
    );
    if (!confirmed || !mounted) return;
    await _library.uninstall(entry.appId);
    if (!mounted) return;
    setState(() {});
    showQChatToast(context, tr(context, 'miniAppsUninstalled'));
  }

  Future<void> _clearCache() async {
    if (_busy || _library.cacheBytes == 0) return;
    final confirmed = await confirmAction(
      context,
      tr(context, 'miniAppsClearCache'),
      tr(context, 'miniAppsCacheNote'),
    );
    if (!confirmed || !mounted) return;
    setState(() => _busy = true);
    final freed = await _library.clearCache();
    if (!mounted) return;
    setState(() => _busy = false);
    showQChatToast(
      context,
      tr(context, 'miniAppsCacheCleared').replaceAll(
        '{size}',
        formatMiniAppBytes(freed),
      ),
    );
  }

  Future<void> _setAutoUpdate(bool value) async {
    await _library.setAutoUpdate(value);
    if (!mounted) return;
    setState(() {});
    if (!value) return;
    final report = await _library.applyAutoUpdates(_updater);
    if (!mounted) return;
    setState(() => _autoReport = report);
  }

  void _showActions(MiniAppLibraryEntry entry) {
    qchatSheet(context, [
      (tr(context, 'miniAppsOpen'), () => unawaited(_open(entry))),
      (
        tr(context, entry.favorite ? 'miniAppsUnfavorite' : 'miniAppsFavorite'),
        () => unawaited(_toggleFavorite(entry)),
      ),
      (tr(context, 'miniAppsUninstall'), () => unawaited(_uninstall(entry))),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    return QChatPage(
      title: tr(context, 'miniAppsLibrary'),
      glassHeader: false,
      leading: QChatIconButton(
        'back',
        label: tr(context, 'back'),
        onTap: () => Navigator.of(context).maybePop(),
      ),
      trailing: QChatIconButton(
        'refresh',
        label: tr(context, 'miniAppsRefresh'),
        onTap: () => unawaited(_refresh()),
      ),
      child: _content(context),
    );
  }

  Widget _content(BuildContext c) {
    if (_loading) {
      return Center(child: QChatLoading(label: tr(c, 'miniAppsLoading')));
    }
    final error = _error;
    if (error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const QChatIcon('miniApps', size: 46, color: QChatColors.muted),
              const SizedBox(height: 16),
              Text(
                tr(c, 'miniAppsLibraryLoadFailed'),
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w600,
                  color: ink(c),
                ),
              ),
              const SizedBox(height: 6),
              Text(
                error,
                style: const TextStyle(fontSize: 11.5, color: QChatColors.muted),
              ),
              const SizedBox(height: 18),
              QChatButton(
                tr(c, 'miniAppsRetry'),
                onTap: () => unawaited(_refresh()),
              ),
            ],
          ),
        ),
      );
    }

    final installed = _library.installed;
    final updates = _library.updates;
    final favorites = _library.favorites;
    final recent = _library.recent;
    final children = <Widget>[
      if (_storeCode != null) _Note('${tr(c, 'miniAppsError')} $_storeCode'),
      if (_autoReport != null) _autoUpdateNote(c, _autoReport!),
      if (updates.isNotEmpty) ...[
        _sectionTitle(c, 'miniAppsUpdatesTab', updates.length),
        for (final entry in updates)
          _row(c, entry, update: true, onActions: () => _showActions(entry)),
      ],
      if (installed.isNotEmpty) ...[
        _sectionTitle(c, 'miniAppsInstalled', installed.length),
        for (final entry in installed)
          _row(c, entry, onActions: () => _showActions(entry)),
      ],
      if (favorites.isNotEmpty) ...[
        _sectionTitle(c, 'miniAppsFavorites', favorites.length),
        for (final entry in favorites)
          _row(c, entry, onActions: () => _showActions(entry)),
      ],
      if (recent.isNotEmpty) ...[
        _sectionTitle(c, 'miniAppsRecent', recent.length),
        _localNote(c),
        for (final entry in recent)
          _row(c, entry, onActions: () => _showActions(entry)),
      ],
      _sectionTitle(c, 'miniAppsSettings', null),
      QChatCell(
        title: Text(
          tr(c, 'miniAppsAutoUpdate'),
          style: TextStyle(fontSize: 14, color: ink(c)),
        ),
        subtitle: Text(
          tr(c, 'miniAppsAutoUpdateNote'),
          style: const TextStyle(
            fontSize: 11.5,
            height: 1.35,
            color: QChatColors.muted,
          ),
        ),
        trailing: QChatSwitch(
          value: _library.settings.autoUpdate,
          onChanged: (value) => unawaited(_setAutoUpdate(value)),
        ),
      ),
      QChatCell(
        title: Text(
          tr(c, 'miniAppsCache'),
          style: TextStyle(fontSize: 14, color: ink(c)),
        ),
        subtitle: Text(
          '${formatMiniAppBytes(_library.cacheBytes)} · '
          '${tr(c, 'miniAppsCacheNote')}',
          style: const TextStyle(
            fontSize: 11.5,
            height: 1.35,
            color: QChatColors.muted,
          ),
        ),
        trailing: QChatButton(
          tr(c, 'miniAppsClearCache'),
          secondary: true,
          loading: _busy,
          onTap: _library.cacheBytes == 0 ? null : () => unawaited(_clearCache()),
        ),
      ),
      _localNote(c),
    ];

    if (installed.isEmpty && favorites.isEmpty && recent.isEmpty) {
      children.add(
        Padding(
          padding: const EdgeInsets.only(top: 24),
          child: Column(
            children: [
              QChatEmptyState(
                tr(c, 'miniAppsLibraryEmpty'),
                icon: 'miniApps',
              ),
              if (widget.onBrowseStore != null)
                QChatButton(
                  tr(c, 'miniAppsBrowseStore'),
                  onTap: widget.onBrowseStore,
                ),
            ],
          ),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(0, 8, 0, 32),
      children: children,
    );
  }

  Widget _sectionTitle(BuildContext c, String key, int? count) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 18, 16, 8),
    child: Row(
      children: [
        Text(
          tr(c, key),
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w600,
            color: ink(c),
          ),
        ),
        if (count != null) ...[
          const SizedBox(width: 6),
          Text(
            '$count',
            style: const TextStyle(fontSize: 12, color: QChatColors.muted),
          ),
        ],
      ],
    ),
  );

  Widget _localNote(BuildContext c) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
    child: Text(
      tr(c, 'miniAppsLocalOnly'),
      style: const TextStyle(fontSize: 11, color: QChatColors.muted),
    ),
  );

  Widget _autoUpdateNote(BuildContext c, MiniAppAutoUpdateReport report) {
    if (report.isEmpty) return const SizedBox.shrink();
    final failed = report.failed.isEmpty
        ? null
        : '${tr(c, 'miniAppsAutoUpdateFailed')}: '
              '${report.failed.first.code}';
    final text = report.updated.isEmpty
        ? failed
        : '${tr(c, 'miniAppsAutoUpdated').replaceAll('{n}', '${report.updated.length}')}'
              '${failed == null ? '' : ' · $failed'}';
    if (text == null) return const SizedBox.shrink();
    return _Note(text);
  }

  Widget _row(
    BuildContext c,
    MiniAppLibraryEntry entry, {
    bool update = false,
    VoidCallback? onActions,
  }) {
    final installed = entry.installedVersion;
    final latest = entry.latestVersion;
    final subtitle = update && installed != null && latest != null
        ? 'v$installed → v$latest'
        : installed == null
        ? entry.appId
        : 'v$installed · ${formatMiniAppBytes(entry.installedBytes)}';
    return QChatCell(
      image: StoreAppIcon(
        appId: entry.appId,
        name: entry.name,
        iconUrl: entry.iconUrl,
        size: 42,
      ),
      title: Text(
        entry.name,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          fontSize: 14.5,
          fontWeight: FontWeight.w500,
          color: ink(c),
        ),
      ),
      subtitle: Text(
        entry.category.isEmpty
            ? subtitle
            : '$subtitle · ${storeCategoryLabel(c, entry.category)}',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(fontSize: 11.5, color: QChatColors.muted),
      ),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (entry.favorite)
            const Padding(
              padding: EdgeInsets.only(right: 2),
              child: QChatIcon('star', size: 14, color: QChatColors.green),
            ),
          if (onActions != null)
            QChatIconButton(
              'more',
              label: tr(c, 'miniAppsMoreActions'),
              onTap: onActions,
            ),
        ],
      ),
      onTap: installed == null ? null : () => unawaited(_open(entry)),
    );
  }
}

class _Note extends StatelessWidget {
  const _Note(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.fromLTRB(16, 10, 16, 2),
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
    decoration: BoxDecoration(
      color: qchatFill(context),
      borderRadius: BorderRadius.circular(9),
    ),
    child: Text(
      text,
      style: const TextStyle(
        fontSize: 11.5,
        height: 1.35,
        color: QChatColors.muted,
      ),
    ),
  );
}
