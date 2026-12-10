import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/cupertino.dart' show CupertinoPage;
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:go_router/go_router.dart';

import 'app/providers.dart';
import 'core/links/deep_link.dart';
import 'core/links/link_gateway.dart';
import 'core/network/connection_banner.dart';
import 'core/design_system/components.dart';
import 'core/design_system/reference_widgets.dart';
import 'core/localization/strings.dart';
import 'core/updates/app_update.dart';
import 'features/auth/auth_screen.dart';
import 'features/chats/home_screen.dart';
import 'features/chats/chat_screen.dart';
import 'features/chats/media_screen.dart';
import 'features/contacts/friends_screen.dart';
import 'features/groups/group_screen.dart';
import 'features/groups/groups_screen.dart';
import 'features/moments/moments_screen.dart';
import 'features/profile/profile_screen.dart';
import 'features/profile/user_profile_screen.dart';
import 'features/profile/contact_note_screen.dart';
import 'features/profile/contact_settings_screen.dart';
import 'features/scan/scan_screen.dart';
import 'features/settings/settings_screen.dart';
import 'features/calls/call_screen.dart';
import 'features/payments/payments_screen.dart';
import 'features/payments/red_packet_covers_screen.dart';
import 'features/payments/red_packet_cover_studio_screen.dart';
import 'features/payments/red_packet_designer_screen.dart';
import 'features/stickers/sticker_import_screen.dart';
import 'features/stickers/sticker_library_screen.dart';
import 'features/stickers/sticker_pack_screen.dart';
import 'features/chats/red_packet_design.dart';
import 'features/payments/money_screen.dart';
import 'features/payments/wallet_screen.dart';
import 'features/payments/transfer_screen.dart';
import 'features/miniapps_host/miniapp_crash_reporter.dart';
import 'features/miniapps_host/miniapp_reporting.dart';
import 'features/miniapps_host/miniapp_telemetry.dart';
import 'features/miniapps_store/miniapps_routes.dart';
import 'features/search/search_screen.dart';

GoRoute qchatRoute({
  required String path,
  required Widget Function(BuildContext, GoRouterState) builder,
}) => GoRoute(
  path: path,
  pageBuilder: (context, state) =>
      CupertinoPage<void>(key: state.pageKey, child: builder(context, state)),
);

/// The image/video viewer moves its media with a shared element (Hero). It must
/// not use the Cupertino slide transition as well, otherwise the slide and the
/// media zoom play on top of each other on open and on dismiss. Only the black
/// backdrop fades, so the media zoom stays the single visible motion.
GoRoute qchatMediaRoute() => GoRoute(
  path: '/media/:id',
  pageBuilder: (context, state) => CustomTransitionPage<void>(
    key: state.pageKey,
    child: MediaScreen(
      id: state.pathParameters['id']!,
      sourceTag: state.extra is String ? state.extra as String : null,
    ),
    transitionDuration: const Duration(milliseconds: 240),
    reverseTransitionDuration: const Duration(milliseconds: 240),
    transitionsBuilder: (context, animation, secondaryAnimation, child) =>
        FadeTransition(opacity: animation, child: child),
  ),
);

void main() {
  // The crash hooks are installed inside the guarded zone, but the handler that
  // reports an escaped async error needs the same instance, so it is captured
  // here. Binding and `runApp` must share one zone; initializing the binding
  // outside and running the app inside would trigger Flutter's zone mismatch.
  MiniAppCrashReporter? crashReporter;
  runZonedGuarded(
    () async {
      WidgetsFlutterBinding.ensureInitialized();
      if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
        await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
      }
      final container = ProviderContainer();
      final reporter = container.read(miniAppCrashReporterProvider);
      reporter.install();
      crashReporter = reporter;
      // A previous run's flush is best effort: there is no persisted buffer, so
      // this only gives a provider created before the first event a chance to
      // settle. The real flush points are background and close.
      unawaited(container.read(miniAppTelemetryProvider).flush());
      runApp(
        UncontrolledProviderScope(
          container: container,
          child: const QChatApp(),
        ),
      );
    },
    (error, stack) => crashReporter?.reportZoneError(error, stack),
  );
}

class QChatApp extends ConsumerStatefulWidget {
  const QChatApp({super.key});
  @override
  ConsumerState<QChatApp> createState() => _QChatAppState();
}

class _QChatAppState extends ConsumerState<QChatApp>
    with WidgetsBindingObserver {
  late final GoRouter router;

  /// The router's navigator. The update dialog is opened from here after the
  /// first frame, when the navigator exists and can host a route.
  final _navigatorKey = GlobalKey<NavigatorState>();

  /// Read once: a flush during `dispose` must not depend on a live `ref`.
  late final MiniAppTelemetry _telemetry = ref.read(miniAppTelemetryProvider);
  late final LinkGateway _links = ref.read(linkGatewayProvider);
  StreamSubscription<String>? _linkSubscription;
  String? _pendingConversation;

  /// The route an external link asked for, held until the account is usable.
  String? _pendingLink;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_telemetry.flush());
    router = GoRouter(
      navigatorKey: _navigatorKey,
      initialLocation: '/login',
      refreshListenable: ref.read(clientProvider).sessionExpired,
      redirect: (_, state) =>
          ref.read(clientProvider).sessionExpired.value &&
              state.uri.path != '/login'
          ? '/login'
          : null,
      routes: [
        qchatRoute(path: '/login', builder: (_, s) => const AuthScreen()),
        qchatRoute(path: '/home', builder: (_, s) => const HomeScreen()),
        qchatRoute(path: '/search', builder: (_, s) => const SearchScreen()),
        qchatRoute(
          path: '/chat/:id',
          builder: (_, s) => ChatScreen(id: s.pathParameters['id']!),
        ),
        qchatRoute(
          path: '/friends',
          builder: (_, s) => FriendsScreen(query: s.uri.queryParameters['q']),
        ),
        qchatRoute(
          path: '/friends/requests',
          builder: (_, s) => const FriendsScreen(requestsOnly: true),
        ),
        qchatRoute(path: '/groups/new', builder: (_, s) => const GroupScreen()),
        qchatRoute(path: '/groups', builder: (_, s) => const GroupsScreen()),
        qchatRoute(
          path: '/moments',
          builder: (_, s) =>
              MomentsScreen(authorId: s.uri.queryParameters['authorId']),
        ),
        qchatRoute(path: '/profile', builder: (_, s) => const ProfileScreen()),
        qchatRoute(
          path: '/user',
          builder: (_, s) => UserProfileScreen(
            qchatId: s.uri.queryParameters['q'],
            from: s.uri.queryParameters['from'],
          ),
        ),
        qchatRoute(
          path: '/user/:id',
          builder: (_, s) => UserProfileScreen(id: s.pathParameters['id']),
        ),
        qchatRoute(
          path: '/user/:id/note',
          builder: (_, s) =>
              ContactNoteScreen(userId: s.pathParameters['id']!),
        ),
        qchatRoute(
          path: '/user/:id/settings',
          builder: (_, s) =>
              ContactSettingsScreen(userId: s.pathParameters['id']!),
        ),
        qchatRoute(
          path: '/qr',
          builder: (_, s) => const ProfileScreen(qr: true),
        ),
        qchatRoute(path: '/scan', builder: (_, s) => const ScanScreen()),
        qchatRoute(
          path: '/payments',
          builder: (_, s) => const PaymentsScreen(),
        ),
        qchatRoute(
          path: '/payments/money',
          builder: (_, s) => const MoneyScreen(),
        ),
        qchatRoute(
          path: '/payments/wallet',
          builder: (_, s) => const WalletScreen(),
        ),
        qchatRoute(
          path: '/payments/transfer',
          builder: (_, s) => TransferScreen(
            to: s.uri.queryParameters['to'] ?? '',
            name: s.uri.queryParameters['name'] ?? '',
            avatarId: s.uri.queryParameters['avatar'] ?? '',
            conversationId: s.uri.queryParameters['conversation'],
            redPacket: s.uri.queryParameters['red'] == '1',
            group: s.uri.queryParameters['group'] == '1',
          ),
        ),
        qchatRoute(
          path: '/red-packets/covers',
          builder: (_, s) => RedPacketCoversScreen(
            pick: s.uri.queryParameters['pick'] == '1',
          ),
        ),
        qchatRoute(
          path: '/red-packets/covers/market',
          builder: (_, s) => const RedPacketCoverMarketScreen(),
        ),
        qchatRoute(
          path: '/red-packets/designer',
          builder: (_, s) => const RedPacketDesignerScreen(),
        ),
        qchatRoute(
          path: '/red-packets/designer/cover',
          builder: (_, s) => RedPacketCoverStudioScreen(
            cover: s.extra is RedPacketCoverData
                ? s.extra as RedPacketCoverData
                : null,
          ),
        ),
        qchatRoute(
          path: '/stickers',
          builder: (_, _) => const StickerLibraryScreen(),
        ),
        qchatRoute(
          path: '/stickers/:id',
          builder: (_, s) =>
              StickerPackScreen(packId: s.pathParameters['id']!),
        ),
        qchatRoute(
          path: '/stickers/:id/import',
          builder: (_, s) =>
              StickerImportScreen(packId: s.pathParameters['id']!),
        ),
        qchatRoute(
          path: '/red-packets/designers/:id',
          builder: (_, s) => RedPacketDesignerProfileScreen(
            designerId: s.pathParameters['id']!,
          ),
        ),
        qchatRoute(
          path: '/settings',
          builder: (_, s) => const SettingsScreen(),
        ),
        qchatRoute(
          path: '/settings/:kind',
          builder: (_, s) =>
              SettingsDetailScreen(kind: s.pathParameters['kind']!),
        ),
        qchatRoute(
          path: '/feature/:kind',
          builder: (_, s) => FeatureScreen(kind: s.pathParameters['kind']!),
        ),
        qchatRoute(
          path: '/miniApps',
          builder: (_, s) => const MiniAppsStoreRoute(),
        ),
        // Only `library` and `category` are static routes before `:appId`, so
        // neither is ever read as an app id. `category` is the chevron target on
        // a discover card: a full page of one category, never a modal list. The
        // old debug spike page was retired with the legacy independent runtime
        // (Slice 6).
        qchatRoute(
          path: '/miniApps/library',
          builder: (_, s) => const MiniAppsLibraryRoute(),
        ),
        qchatRoute(
          path: '/miniApps/category',
          builder: (_, s) => const MiniAppsCategoryRoute(),
        ),
        qchatRoute(
          path: '/miniApps/:appId',
          builder: (_, s) =>
              MiniAppsDetailRoute(appId: s.pathParameters['appId']!),
        ),
        qchatRoute(
          path: '/sessions',
          builder: (_, s) => const DataListScreen(kind: 'sessions'),
        ),
        qchatRoute(
          path: '/favorites',
          builder: (_, s) => const DataListScreen(kind: 'favorites'),
        ),
        qchatMediaRoute(),
        qchatRoute(
          path: '/about',
          builder: (c, s) => QChatPage(
            title: 'QChat',
            glassHeader: false,
            leading: QChatIconButton(
              'back',
              label: tr(c, 'back'),
              onTap: () => c.pop(),
            ),
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('QChat 1.1.1'),
                  const SizedBox(height: 16),
                  Text(tr(c, 'aboutIntro')),
                  const SizedBox(height: 16),
                  Text(tr(c, 'aboutDevelopedBy')),
                ],
              ),
            ),
          ),
        ),
      ],
    );
    final client = ref.read(clientProvider);
    final push = ref.read(pushProvider);
    push.openConversation = _openFromPush;
    push.isConversationOpen = (id) =>
        router.routerDelegate.currentConfiguration.uri.path == '/chat/$id';
    client.onBeforeLogout = push.unregister;
    // A tap that happened while the sign-in screen was up opens once the
    // account is usable.
    client.session.addListener(_flushPushRoute);
    client.session.addListener(_flushLinkRoute);
    unawaited(push.start());
    // Deep links start after the router exists: a cold-start link is stored
    // until the session is restored, and a warm one navigates at once.
    _linkSubscription = _links.links.listen(_openLink);
    unawaited(_links.start());
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_startup());
    });
  }

  /// Restore the saved session first, then check for an update. Waiting for the
  /// restore keeps a `router.go('/home')` from replacing the dialog route.
  Future<void> _startup() async {
    await restore();
    await WidgetsBinding.instance.endOfFrame;
    if (!mounted) return;
    await _checkForUpdate();
  }

  /// The public update check runs on every launch. A forced release opens a
  /// dialog that cannot be dismissed; an optional one can be postponed.
  Future<void> _checkForUpdate() async {
    final update = await AppUpdate.check();
    if (!mounted || update == null) return;
    final context = _navigatorKey.currentContext;
    if (context == null || !context.mounted) return;
    await showAppUpdateDialog(context, update);
  }

  /// A notification tapped before the saved session finished restoring is
  /// remembered and opened as soon as the app knows who is signed in.
  void _openFromPush(String conversationId) {
    _pendingConversation = conversationId;
    _flushPushRoute();
  }

  void _flushPushRoute() {
    final id = _pendingConversation;
    if (id == null || ref.read(clientProvider).userId == null) return;
    _pendingConversation = null;
    router.go('/chat/$id');
  }

  /// An `qchat://` or `https://…/u/…` link the operating system delivered.
  ///
  /// The route waits for the session: a link tapped from a cold start usually
  /// arrives before the saved token has been restored, and navigating to
  /// `/chat/…` while the login screen is up would be replaced by `/home`.
  void _openLink(String link) {
    final uri = Uri.tryParse(link);
    if (uri == null) return;
    final route = qchatLinkRoute(uri);
    if (route == null) return;
    _pendingLink = route;
    _flushLinkRoute();
  }

  void _flushLinkRoute() {
    final route = _pendingLink;
    if (route == null || ref.read(clientProvider).userId == null) return;
    _pendingLink = null;
    router.go(route);
  }

  Future<void> restore() async {
    try {
      if (await ref.read(clientProvider).restore() && mounted) {
        router.go('/home');
        _flushPushRoute();
        // A link outranks the home screen: it is what the user tapped.
        _flushLinkRoute();
      }
    } catch (_) {}
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.detached) {
      // Backgrounding is the last reliable moment: the OS may kill the process
      // without calling `dispose`.
      unawaited(_telemetry.flush());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_telemetry.flush());
    unawaited(_linkSubscription?.cancel() ?? Future<void>.value());
    router.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext c) {
    final prefs = ref.watch(preferencesProvider);
    final dark = prefs.dark;
    return WidgetsApp.router(
      title: 'QChat',
      debugShowCheckedModeBanner: false,
      color: dark ? QChatColors.darkBackground : QChatColors.background,
      textStyle: TextStyle(
        color: dark ? QChatColors.darkInk : QChatColors.ink,
        fontSize: 16,
        height: 1.35,
        decoration: TextDecoration.none,
      ),
      builder: (context, child) => QChatTheme(
        dark: dark,
        child: ConnectionBanner(
          client: ref.read(clientProvider),
          child: CallHost(child: child ?? const SizedBox.shrink()),
        ),
      ),
      locale: Locale(prefs.locale),
      supportedLocales: const [Locale('en'), Locale('vi'), Locale('zh')],
      localizationsDelegates: const [
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        // The photo picker is drawn by wechat_assets_picker, whose Material
        // widgets look their labels up through MaterialLocalizations.
        GlobalMaterialLocalizations.delegate,
      ],
      routerConfig: router,
    );
  }
}
