import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/design_system/components.dart';
import '../../core/localization/strings.dart';
import '../miniapps_host/miniapp_installer.dart';
import '../miniapps_host/miniapp_launcher.dart';
import '../miniapps_host/miniapp_package.dart';
import '../miniapps_host/miniapp_reporting.dart';
import 'miniapp_install_service.dart';
import 'miniapp_library.dart';
import 'miniapps_detail_screen.dart';
import 'miniapps_library_screen.dart';
import 'miniapps_store_screen.dart';
import 'store_api.dart';
import 'store_providers.dart';

/// The `/miniApps` route: the WeChat-style hub.
///
/// The screen hands a tap back here instead of pushing itself, so the route owns
/// install-if-needed, the launcher and the failure toasts, and the screen stays
/// testable in isolation. A tap always opens: an installed app launches
/// immediately, a missing one is downloaded, verified (with the signature
/// downgraded to a warning, [MiniAppSignaturePolicy.warn]) and then launched.
class MiniAppsStoreRoute extends ConsumerWidget {
  const MiniAppsStoreRoute({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => MiniAppsStoreScreen(
    api: ref.watch(storeApiProvider),
    library: ref.watch(miniAppLibraryProvider),
    cache: ref.watch(storeCatalogCacheProvider),
    onOpen: (app) => _openStoreApp(context, ref, app),
    onOpenInstalled: (entry) => _openLibraryEntry(context, ref, entry),
    onMore: (app) => context.push('/miniApps/${app.appId}'),
    onLibrary: () => context.push('/miniApps/library'),
  );

  Future<void> _openStoreApp(
    BuildContext context,
    WidgetRef ref,
    StoreApp app,
  ) async {
    final library = ref.read(miniAppLibraryProvider);
    try {
      await library.load();
    } on Object {
      // A missing index only means "not installed"; the tap still installs.
    }
    if (!context.mounted) return;
    final entry = library.entry(app.appId);
    final installed = entry?.installedVersion;
    if (installed != null) {
      await _open(
        context,
        ref,
        appId: app.appId,
        version: installed,
        title: entry?.name ?? app.name,
        iconUrl: app.iconUrl,
        library: library,
      );
      return;
    }
    await _installThenOpen(
      context,
      ref,
      appId: app.appId,
      title: entry?.name ?? app.name,
      iconUrl: app.iconUrl,
      library: library,
    );
  }

  Future<void> _openLibraryEntry(
    BuildContext context,
    WidgetRef ref,
    MiniAppLibraryEntry entry,
  ) async {
    final library = ref.read(miniAppLibraryProvider);
    if (!library.isLoaded) {
      try {
        await library.load();
      } on Object {
        // Fall through to the installer, which writes the real marker.
      }
    }
    if (!context.mounted) return;
    final installed = library.entry(entry.appId)?.installedVersion;
    if (installed != null) {
      await _open(
        context,
        ref,
        appId: entry.appId,
        version: installed,
        title: entry.name,
        iconUrl: entry.iconUrl,
        library: library,
      );
      return;
    }
    await _installThenOpen(
      context,
      ref,
      appId: entry.appId,
      title: entry.name,
      iconUrl: entry.iconUrl,
      library: library,
    );
  }

  Future<void> _installThenOpen(
    BuildContext context,
    WidgetRef ref, {
    required String appId,
    required String title,
    required String iconUrl,
    required MiniAppLibrary library,
  }) async {
    final service = MiniAppInstallService(
      api: ref.read(storeApiProvider),
      installer: MiniAppInstaller(),
      telemetry: ref.read(miniAppTelemetryProvider),
    );
    try {
      final result = await service.install(appId, update: false);
      try {
        await library.recordInstall(result);
      } on Object {
        // The installer already wrote the package; the next library load
        // rescans the markers.
      }
      if (!context.mounted) return;
      // A tolerated signature problem is surfaced once, at install time, and is
      // also recorded in the installer's marker.
      if (result.signatureWarning.isNotEmpty) {
        showQChatToast(
          context,
          tr(
            context,
            'miniAppsSignatureWarning',
          ).replaceAll('{code}', result.signatureWarning),
        );
      }
      await _open(
        context,
        ref,
        appId: result.appId,
        version: result.version,
        title: title,
        iconUrl: iconUrl,
        library: library,
      );
    } on MiniAppInstallFailure catch (error) {
      if (context.mounted) _failed(context, error.code);
    } on MiniAppPackageError catch (error) {
      if (context.mounted) _failed(context, error.code);
    } on StoreFailure catch (error) {
      if (context.mounted) _failed(context, error.code);
    }
  }

  Future<void> _open(
    BuildContext context,
    WidgetRef ref, {
    required String appId,
    required String version,
    required String title,
    required String iconUrl,
    required MiniAppLibrary library,
  }) async {
    // The capsule menu's "About" opens the store detail over the session. The
    // `from=session` marker keeps its Open button from starting a second
    // WebView: it returns to the session already running underneath.
    final router = GoRouter.of(context);
    await openInstalledMiniApp(
      context,
      appId: appId,
      version: version,
      title: title,
      iconUrl: iconUrl,
      onAbout: () => router.push('/miniApps/$appId?from=session'),
      telemetry: ref.read(miniAppTelemetryProvider),
      crashReporter: ref.read(miniAppCrashReporterProvider),
      onOpened: () => library.recordOpened(appId),
    );
  }

  void _failed(BuildContext context, String code) {
    if (!context.mounted) return;
    showQChatToast(context, '${tr(context, 'miniAppsOpenFailed')} $code');
  }
}

/// One store app: detail, permission disclosure and install/update.
///
/// The screen reads the installed version from the shared index, so a cold
/// start on `/miniApps/:appId` shows **Open** for an app already on the device
/// instead of offering an install that would overwrite it.
class MiniAppsDetailRoute extends ConsumerWidget {
  const MiniAppsDetailRoute({super.key, required this.appId});

  final String appId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Pushed from a running session's capsule menu: "Open" then returns to the
    // session instead of starting a second WebView over it.
    final fromSession =
        GoRouterState.of(context).uri.queryParameters['from'] == 'session';
    return MiniAppsDetailScreen(
      appId: appId,
      api: ref.watch(storeApiProvider),
      library: ref.watch(miniAppLibraryProvider),
      onOpen: fromSession
          ? () {
              if (context.canPop()) context.pop();
            }
          : null,
    );
  }
}

/// The library: updates, installed apps, favorites, recent, cache and settings.
class MiniAppsLibraryRoute extends ConsumerWidget {
  const MiniAppsLibraryRoute({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => MiniAppsLibraryScreen(
    api: ref.watch(storeApiProvider),
    library: ref.watch(miniAppLibraryProvider),
    onBrowseStore: () =>
        context.canPop() ? context.pop() : context.go('/miniApps'),
  );
}
