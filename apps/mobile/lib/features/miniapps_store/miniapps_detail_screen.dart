import 'dart:async';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/design_system/components.dart';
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

/// One store app: description, compatibility and the permissions it declares,
/// with the single action that matches its installed state.
///
/// The screen owns no package bytes. Install and update go through
/// [MiniAppInstallService], which downloads with a bare client, verifies the
/// store hash and hands the bytes to the installer; a failure leaves the
/// previous version installed and shows the real code.
///
/// Opening is a callback: the router or the default mobile launcher supplies it
/// once the native WeChat host can boot the installed bundle. A build without a
/// launcher shows the installed state without promising a page it cannot render.
class MiniAppsDetailScreen extends ConsumerStatefulWidget {
  const MiniAppsDetailScreen({
    super.key,
    required this.appId,
    this.api,
    this.installService,
    this.installedVersion,
    this.library,
    this.onOpen,
    this.onInstalled,
  });

  final String appId;

  /// Injected in tests; the route leaves them null and reads the authenticated
  /// client from the provider.
  final StoreApi? api;
  final MiniAppInstallerFlow? installService;

  /// The version already on this device, from the local library index.
  final String? installedVersion;

  /// The local index, when the caller has one. Installs and opens update it.
  final MiniAppLibrary? library;

  /// Called when the caller can actually open an installed version.
  final VoidCallback? onOpen;

  /// Called after a successful install or update.
  final ValueChanged<MiniAppInstallResult>? onInstalled;

  @override
  ConsumerState<MiniAppsDetailScreen> createState() =>
      _MiniAppsDetailScreenState();
}

class _MiniAppsDetailScreenState extends ConsumerState<MiniAppsDetailScreen> {
  StoreApi? _api;
  MiniAppInstallerFlow? _service;

  StoreAppDetail? _detail;
  StoreFailure? _error;
  MiniAppInstallFailure? _installFailure;
  MiniAppInstallStage? _stage;
  String? _installedVersion;
  bool _loading = true;

  StoreApi get _store =>
      _api ??= widget.api ?? StoreApi(ref.read(clientProvider).dio);

  MiniAppInstallerFlow get _installer => _service ??=
      widget.installService ??
      MiniAppInstallService(
        api: _store,
        installer: MiniAppInstaller(),
        telemetry: ref.read(miniAppTelemetryProvider),
      );

  @override
  void initState() {
    super.initState();
    _installedVersion = widget.installedVersion;
    unawaited(_load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final library = widget.library;
    if (library != null) {
      try {
        await library.load();
        final installed = library.entry(widget.appId)?.installedVersion;
        if (!mounted) return;
        if (installed != null) {
          setState(() => _installedVersion = installed);
        }
      } on Object {
        // The local index is a cache; a readable detail still renders without
        // it, and the next attempt can rescan the installer markers.
      }
    }
    try {
      final detail = await _store.detail(widget.appId);
      if (!mounted) return;
      setState(() {
        _detail = detail;
        _loading = false;
      });
      await _mergeLibrary(detail);
    } on StoreFailure catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error;
        _loading = false;
      });
    }
  }

  Future<void> _install() async {
    if (_stage != null) return;
    setState(() {
      _installFailure = null;
      _stage = MiniAppInstallStage.downloading;
    });
    try {
      final result = await _installer.install(
        widget.appId,
        update: _installedVersion != null,
        onStage: (stage) {
          if (mounted) setState(() => _stage = stage);
        },
      );
      if (!mounted) return;
      setState(() {
        _installedVersion = result.version;
        _stage = null;
      });
      await _recordInstall(result);
      widget.onInstalled?.call(result);
    } on MiniAppInstallFailure catch (error) {
      _fail(error);
    } on MiniAppPackageError catch (error) {
      _fail(MiniAppInstallFailure(error.code, message: error.message));
    } on StoreFailure catch (error) {
      _fail(MiniAppInstallFailure(error.code, message: error.message));
    }
  }

  void _fail(MiniAppInstallFailure error) {
    if (!mounted) return;
    setState(() {
      _installFailure = error;
      _stage = null;
    });
  }

  Future<void> _mergeLibrary(StoreAppDetail detail) async {
    final library = widget.library;
    if (library == null) return;
    try {
      await library.load();
      await library.mergeStoreDetail(detail);
    } on Object {
      // The detail screen renders the store response; the local index is a
      // cache and cannot turn a readable detail into an error.
    }
  }

  Future<void> _recordInstall(MiniAppInstallResult result) async {
    final library = widget.library;
    if (library == null) return;
    try {
      await library.recordInstall(result);
    } on Object {
      // The installer already wrote the package. A failed index write leaves
      // the app installed; the next library load rescans the markers.
    }
  }

  Future<void> _openInstalled(StoreAppDetail detail) async {
    final version = _installedVersion ?? detail.version;
    await openInstalledMiniApp(
      context,
      appId: detail.appId,
      version: version,
      title: detail.name,
      iconUrl: detail.iconUrl,
      telemetry: ref.read(miniAppTelemetryProvider),
      crashReporter: ref.read(miniAppCrashReporterProvider),
      onOpened: widget.library == null
          ? null
          : () => widget.library!.recordOpened(detail.appId),
    );
  }

  @override
  Widget build(BuildContext context) {
    return QChatPage(
      title: _detail?.name ?? tr(context, 'miniAppsTitle'),
      glassHeader: false,
      leading: QChatIconButton(
        'back',
        label: tr(context, 'back'),
        onTap: () => Navigator.of(context).maybePop(),
      ),
      child: _content(context),
    );
  }

  Widget _content(BuildContext c) {
    if (_loading) {
      return Center(child: QChatLoading(label: tr(c, 'miniAppsLoading')));
    }
    final error = _error;
    if (error != null || _detail == null) {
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
                error?.code ?? 'INVALID_RESPONSE',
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
    final detail = _detail!;
    final supported = satisfiesRuntimeVersion(
      detail.package.minRuntimeVersion,
      miniAppHostRuntimeVersion,
    );
    final installed = _installedVersion == null
        ? null
        : compareMiniAppVersions(_installedVersion!, detail.version);
    final upToDate = installed != null && installed >= 0;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 32),
      children: [
        _Header(detail: detail),
        if (detail.description.isNotEmpty) ...[
          const SizedBox(height: 18),
          Text(
            detail.description,
            style: TextStyle(fontSize: 14, height: 1.5, color: ink(c)),
          ),
        ],
        const SizedBox(height: 20),
        _Fact(label: tr(c, 'miniAppsDeveloper'), value: detail.developerName),
        _Fact(label: tr(c, 'miniAppsVersion'), value: 'v${detail.version}'),
        _Fact(
          label: tr(c, 'miniAppsMinRuntime'),
          value: detail.package.minRuntimeVersion,
        ),
        if (detail.category.isNotEmpty)
          _Fact(
            label: tr(c, 'miniAppsCategory'),
            value: storeCategoryLabel(c, detail.category),
          ),
        if (upToDate && _installedVersion != detail.version)
          _Fact(
            label: tr(c, 'miniAppsInstalledVersion'),
            value: 'v$_installedVersion',
          ),
        const SizedBox(height: 22),
        Text(
          tr(c, 'miniAppsPermissions'),
          style: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w600,
            color: ink(c),
          ),
        ),
        const SizedBox(height: 8),
        if (detail.package.permissions.isEmpty)
          Text(
            tr(c, 'miniAppsNoPermissions'),
            style: const TextStyle(
              fontSize: 13,
              height: 1.4,
              color: QChatColors.muted,
            ),
          )
        else ...[
          for (final permission in detail.package.permissions)
            _Permission(id: permission),
          const SizedBox(height: 6),
          Text(
            tr(c, 'miniAppsPermissionsNote'),
            style: const TextStyle(
              fontSize: 11.5,
              height: 1.4,
              color: QChatColors.muted,
            ),
          ),
        ],
        if (detail.supportUrl.isNotEmpty || detail.privacyUrl.isNotEmpty) ...[
          const SizedBox(height: 22),
          if (detail.supportUrl.isNotEmpty)
            _Fact(label: tr(c, 'miniAppsSupport'), value: detail.supportUrl),
          if (detail.privacyUrl.isNotEmpty)
            _Fact(label: tr(c, 'miniAppsPrivacy'), value: detail.privacyUrl),
        ],
        const SizedBox(height: 26),
        _action(c, detail, supported: supported, upToDate: upToDate),
      ],
    );
  }

  Widget _action(
    BuildContext c,
    StoreAppDetail detail, {
    required bool supported,
    required bool upToDate,
  }) {
    final failure = _installFailure;
    final stage = _stage;
    final children = <Widget>[];
    final canOpen =
        widget.onOpen != null || Platform.isAndroid || Platform.isIOS;
    if (!supported) {
      children.add(QChatButton(tr(c, 'miniAppsUnavailable'), onTap: null));
      children.add(const SizedBox(height: 8));
      children.add(
        Text(
          tr(c, 'miniAppsUnsupportedNote'),
          textAlign: TextAlign.center,
          style: const TextStyle(
            fontSize: 11.5,
            height: 1.4,
            color: QChatColors.muted,
          ),
        ),
      );
    } else if (stage != null) {
      children.add(
        QChatButton(_stageLabel(c, stage), loading: true, onTap: null),
      );
    } else if (upToDate) {
      children.add(
        Row(
          children: [
            Expanded(
              child: QChatButton(
                tr(c, 'miniAppsInstalled'),
                secondary: true,
                onTap: null,
              ),
            ),
            if (canOpen) ...[
              const SizedBox(width: 10),
              Expanded(
                child: QChatButton(
                  tr(c, 'miniAppsOpen'),
                  onTap: widget.onOpen ?? () => unawaited(_openInstalled(detail)),
                ),
              ),
            ],
          ],
        ),
      );
    } else {
      children.add(
        QChatButton(
          _installedVersion == null
              ? tr(c, 'miniAppsInstall')
              : tr(c, 'miniAppsUpdate'),
          onTap: () => unawaited(_install()),
        ),
      );
    }
    if (failure != null) {
      children.add(const SizedBox(height: 10));
      children.add(
        Text(
          tr(
            c,
            failure.code.startsWith('DOWNLOAD')
                ? 'miniAppsDownloadFailed'
                : 'miniAppsInstallFailed',
          ),
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 13, color: QChatColors.danger),
        ),
      );
      children.add(const SizedBox(height: 4));
      children.add(
        Text(
          failure.code,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 11.5, color: QChatColors.muted),
        ),
      );
    }
    if (_installedVersion != null && !upToDate && !supported) {
      children.add(const SizedBox(height: 6));
      children.add(
        Text(
          'v$_installedVersion',
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 11.5, color: QChatColors.muted),
        ),
      );
    }
    return Column(children: children);
  }

  String _stageLabel(BuildContext c, MiniAppInstallStage stage) =>
      switch (stage) {
        MiniAppInstallStage.downloading => tr(c, 'miniAppsDownloading'),
        MiniAppInstallStage.verifying => tr(c, 'miniAppsVerifying'),
        MiniAppInstallStage.installing => tr(c, 'miniAppsInstalling'),
      };
}

class _Header extends StatelessWidget {
  const _Header({required this.detail});

  final StoreAppDetail detail;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        StoreAppIcon(
          appId: detail.appId,
          name: detail.name,
          iconUrl: detail.iconUrl,
          size: 64,
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                detail.name,
                style: TextStyle(
                  fontSize: 18,
                  height: 1.2,
                  fontWeight: FontWeight.w600,
                  color: ink(context),
                ),
              ),
              const SizedBox(height: 4),
              Text(
                '${tr(context, 'miniAppsBy')} ${detail.developerName}',
                style: const TextStyle(
                  fontSize: 12.5,
                  color: QChatColors.muted,
                ),
              ),
              if (detail.category.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  storeCategoryLabel(context, detail.category),
                  style: TextStyle(
                    fontSize: 12,
                    height: 1.2,
                    color: QChatColors.green.withValues(alpha: .9),
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 120,
          child: Text(
            label,
            style: const TextStyle(fontSize: 13, color: QChatColors.muted),
          ),
        ),
        Expanded(
          child: Text(
            value,
            style: TextStyle(fontSize: 13, height: 1.35, color: ink(context)),
          ),
        ),
      ],
    ),
  );
}

class _Permission extends StatelessWidget {
  const _Permission({required this.id});

  final String id;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: QChatIcon(
              'check',
              size: 15,
              color: QChatColors.green.withValues(alpha: .9),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  miniAppPermissionLabel(context, id),
                  style: TextStyle(
                    fontSize: 13,
                    height: 1.35,
                    color: ink(context),
                  ),
                ),
                if (miniAppPermissionLabel(context, id) != id)
                  Text(
                    id,
                    style: const TextStyle(
                      fontSize: 10.5,
                      color: QChatColors.muted,
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
