import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'miniapps_detail_screen.dart';
import 'miniapps_library_screen.dart';
import 'miniapps_store_screen.dart';
import 'store_providers.dart';

/// The `/miniApps` route: the store, with the local Installed/Updates segments
/// and the library entry point.
///
/// The store hands an app to this route instead of pushing itself, so the route
/// owns the navigation and the screen stays testable in isolation.
class MiniAppsStoreRoute extends ConsumerWidget {
  const MiniAppsStoreRoute({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => MiniAppsStoreScreen(
    api: ref.watch(storeApiProvider),
    library: ref.watch(miniAppLibraryProvider),
    onOpen: (app) => context.push('/miniApps/${app.appId}'),
    onOpenInstalled: (entry) => context.push('/miniApps/${entry.appId}'),
    onLibrary: () => context.push('/miniApps/library'),
  );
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
  Widget build(BuildContext context, WidgetRef ref) => MiniAppsDetailScreen(
    appId: appId,
    api: ref.watch(storeApiProvider),
    library: ref.watch(miniAppLibraryProvider),
  );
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
