/// Opens one installed Mini Program in the native WeChat runtime (Slice 6).
///
/// The screen owns no runtime code itself. This file reads the verified install
/// marker, then pushes a host page whose child is [WechatRuntimeView]: Android
/// and iOS boot the bundle with `WechatRuntimeHost` and report ready, errors and
/// navigation back through a method channel. A package that is missing,
/// unreadable or no longer matches its install marker is reported as a code,
/// never replaced by a blank page.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:path/path.dart' as p;

import '../../core/design_system/components.dart';
import '../../core/localization/strings.dart';
import '../miniapps_store/store_app_icon.dart';
import 'miniapp_crash_reporter.dart';
import 'miniapp_host_screen.dart';
import 'miniapp_install_paths.dart';
import 'miniapp_installer.dart';
import 'miniapp_telemetry.dart';
import 'wechat_runtime_view.dart';

/// A launch failure that already has a code for the support screen.
class MiniAppLaunchError implements Exception {
  const MiniAppLaunchError(this.code, this.message);

  final String code;
  final String message;

  @override
  String toString() => '$code: $message';
}

/// The installed bundle one launch needs.
class InstalledMiniApp {
  const InstalledMiniApp({
    required this.appId,
    required this.version,
    required this.name,
    required this.entry,
    required this.versionDir,
    this.packageSha256 = '',
    this.backgroundColor = '#FFFFFF',
  });

  final String appId;
  final String version;
  final String name;

  /// The declared entry route from the bundle manifest.
  final String entry;

  /// The directory the native host boots.
  final String versionDir;

  /// The store digest recorded by the installer, for telemetry identity.
  final String packageSha256;

  /// `window.backgroundColor` from the bundle's `app-config.json`, normalised
  /// to `#RRGGBB`. The starting card uses it so opening an app never flashes
  /// the platform white before the native host paints its first page.
  final String backgroundColor;
}

/// Read a verified installed bundle from disk.
///
/// The installer is the only writer of these bytes; this function only reads
/// them, and it checks the marker first so a half-written or tampered directory
/// is refused instead of handed to the native host.
Future<InstalledMiniApp> readInstalledMiniApp({
  required String versionDir,
  required String appId,
  required String version,
}) async {
  final root = Directory(versionDir);
  if (!await root.exists()) {
    throw const MiniAppLaunchError(
      'LAUNCH_NOT_INSTALLED',
      'The installed version directory is missing.',
    );
  }

  final marker = await _readJson(p.join(versionDir, 'install.json'));
  if (marker == null || marker['format'] != 'qchat-miniapp-install') {
    throw const MiniAppLaunchError(
      'LAUNCH_NOT_INSTALLED',
      'The install marker is missing or unreadable.',
    );
  }
  if (marker['appId'] != appId || marker['version'] != version) {
    throw const MiniAppLaunchError(
      'LAUNCH_PACKAGE_UNREADABLE',
      'The installed marker does not describe this app and version.',
    );
  }

  final manifest = await _readJson(p.join(versionDir, 'manifest.json'));
  if (manifest == null) {
    throw const MiniAppLaunchError(
      'LAUNCH_PACKAGE_UNREADABLE',
      'The installed bundle has no manifest.json.',
    );
  }
  if (manifest['format'] != miniAppBundleFormat) {
    throw const MiniAppLaunchError(
      'LAUNCH_PACKAGE_UNREADABLE',
      'The installed bundle is not a $miniAppBundleFormat package.',
    );
  }
  final entry = manifest['entryPage'];
  if (entry is! String || entry.isEmpty) {
    throw const MiniAppLaunchError(
      'LAUNCH_PACKAGE_UNREADABLE',
      'The installed bundle declares no entry page.',
    );
  }
  final name = manifest['name'];

  final appConfig = await _readJson(p.join(versionDir, 'app-config.json'));
  final window = appConfig?['window'];

  return InstalledMiniApp(
    appId: appId,
    version: version,
    name: name is String && name.trim().isNotEmpty ? name : appId,
    entry: entry,
    versionDir: versionDir,
    packageSha256: marker['packageSha256'] is String
        ? marker['packageSha256'] as String
        : '',
    backgroundColor: _pageBackground(window),
  );
}

/// `window.backgroundColor` in the same `#RGB` / `#RRGGBB` shape the native
/// hosts accept, or white when the bundle does not declare a usable value.
String _pageBackground(Object? window) {
  if (window is! Map) return '#FFFFFF';
  final value = window['backgroundColor'];
  if (value is! String) return '#FFFFFF';
  var digits = value.trim();
  if (!digits.startsWith('#')) return '#FFFFFF';
  digits = digits.substring(1);
  if (digits.length != 3 && digits.length != 6) return '#FFFFFF';
  if (!RegExp(r'^[0-9a-fA-F]+$').hasMatch(digits)) return '#FFFFFF';
  if (digits.length == 3) {
    digits = digits.split('').map((char) => '$char$char').join();
  }
  return '#${digits.toUpperCase()}';
}

/// A normalised `#RRGGBB` page background as a Flutter colour.
///
/// The starting card sits over the native view while the entry page loads; the
/// Mini Program's own background is what WeChat shows there, not the platform
/// white. `null` keeps the theme surface when the value is malformed.
Color? _sessionBackground(String hex) {
  if (hex.length != 7 || !hex.startsWith('#')) return null;
  final value = int.tryParse(hex.substring(1), radix: 16);
  if (value == null) return null;
  return Color(0xFF000000 | value);
}

Future<Map<String, Object?>?> _readJson(String path) async {
  try {
    final value = jsonDecode(await File(path).readAsString());
    return value is Map<String, Object?> ? value : null;
  } on Object {
    return null;
  }
}

/// Open [appId] at [version] in the native WeChat runtime.
///
/// Android and iOS only: the page host is a platform view, so another platform
/// gets an explicit message instead of a runtime that cannot render. The caller
/// owns the navigation route; this function returns when the app is closed.
///
/// The session is a full-screen route that slides up from the bottom, which is
/// how WeChat opens a Mini Program: it covers the hub completely and the only
/// way back is the capsule's close half. [iconUrl] is the store icon shown on
/// the starting screen, and [onAbout] reaches the detail page from the capsule
/// menu.
Future<void> openInstalledMiniApp(
  BuildContext context, {
  required String appId,
  required String version,
  String? title,
  String? iconUrl,
  Future<void> Function()? onAbout,
  Future<void> Function()? onOpened,
  MiniAppTelemetry? telemetry,
  MiniAppCrashReporter? crashReporter,
}) async {
  if (!Platform.isAndroid && !Platform.isIOS) {
    showQChatToast(context, tr(context, 'miniAppsOpenMobileOnly'));
    return;
  }

  MiniAppPackageIdentity? identity;
  try {
    final versionDir = await MiniAppInstallPaths.versionDir(
      appId: appId,
      version: version,
    );
    final installed = await readInstalledMiniApp(
      versionDir: versionDir,
      appId: appId,
      version: version,
    );
    identity = MiniAppPackageIdentity(
      appId: installed.appId,
      version: installed.version,
      sha256: installed.packageSha256,
    );
    telemetry?.recordEvent(MiniAppTelemetryEventName.open, identity);
    crashReporter?.setActive(identity);
    if (!context.mounted) return;
    await onOpened?.call();
    if (!context.mounted) return;

    final name = title?.trim();
    final about = onAbout;
    await Navigator.of(context).push<void>(
      _miniAppSessionRoute(
        _MiniAppSessionScreen(
          installed: installed,
          title: name != null && name.isNotEmpty ? name : installed.name,
          iconUrl: iconUrl ?? '',
          onAbout: about == null ? null : () => unawaited(about()),
          identity: identity,
          telemetry: telemetry,
          crashReporter: crashReporter,
        ),
      ),
    );
  } on MiniAppLaunchError catch (error) {
    if (identity != null) {
      telemetry?.recordEvent(
        MiniAppTelemetryEventName.launchFailure,
        identity,
        errorCode: error.code,
      );
    }
    if (!context.mounted) return;
    showQChatToast(
      context,
      '${tr(context, 'miniAppsOpenFailed')} ${error.code}',
    );
  } on Object catch (error) {
    if (identity != null) {
      telemetry?.recordEvent(
        MiniAppTelemetryEventName.launchFailure,
        identity,
        errorCode: 'LAUNCH_FAILED',
      );
    }
    if (!context.mounted) return;
    showQChatToast(
      context,
      '${tr(context, 'miniAppsOpenFailed')} (${error.runtimeType})',
    );
  } finally {
    crashReporter?.setActive(null);
  }
}

/// The name this route registers, so a session is recognisable in logs and
/// tests instead of being an anonymous page.
const String miniAppSessionRouteName = 'miniAppSession';

/// A Mini App opens as a full-screen cover that slides up from the bottom.
///
/// That is WeChat's motion: the hub stays underneath, the page starts at the
/// bottom edge and covers the status bar, and the capsule is the way out. A
/// [PageRouteBuilder] keeps the transition ours instead of taking Material's
/// `MaterialPageRoute` (forbidden in this app); `fullscreenDialog` marks the
/// route as a modal cover for semantics and the iOS back gesture.
Route<void> _miniAppSessionRoute(Widget screen) => PageRouteBuilder<void>(
  fullscreenDialog: true,
  settings: const RouteSettings(name: miniAppSessionRouteName),
  transitionDuration: const Duration(milliseconds: 320),
  reverseTransitionDuration: const Duration(milliseconds: 260),
  pageBuilder: (_, _, _) => screen,
  transitionsBuilder: (_, animation, _, child) => SlideTransition(
    position: Tween<Offset>(
      begin: const Offset(0, 1),
      end: Offset.zero,
    ).animate(
      CurvedAnimation(
        parent: animation,
        curve: Curves.easeOutCubic,
        reverseCurve: Curves.easeInCubic,
      ),
    ),
    child: child,
  ),
);

class _MiniAppSessionScreen extends StatefulWidget {
  const _MiniAppSessionScreen({
    required this.installed,
    required this.title,
    required this.iconUrl,
    required this.identity,
    this.onAbout,
    this.telemetry,
    this.crashReporter,
  });

  final InstalledMiniApp installed;
  final String title;
  final String iconUrl;
  final VoidCallback? onAbout;
  final MiniAppPackageIdentity identity;
  final MiniAppTelemetry? telemetry;
  final MiniAppCrashReporter? crashReporter;

  @override
  State<_MiniAppSessionScreen> createState() => _MiniAppSessionScreenState();
}

class _MiniAppSessionScreenState extends State<_MiniAppSessionScreen> {
  /// How long the native host has to load the entry page before the screen
  /// replaces the white starting view with a diagnostic.
  static const Duration _launchTimeout = Duration(seconds: 25);
  static const int _logTailLimit = 40;

  bool _started = false;
  bool _launched = false;
  String? _errorCode;
  String? _errorMessage;

  final List<String> _logTail = <String>[];
  Timer? _watchdog;

  @override
  void initState() {
    super.initState();
    _watchdog = Timer(_launchTimeout, _onLaunchTimeout);
  }

  @override
  void dispose() {
    _watchdog?.cancel();
    _watchdog = null;
    super.dispose();
  }

  void _onReady() {
    if (!mounted) return;
    _watchdog?.cancel();
    _watchdog = null;
    // A late ready after a timeout must not paint over the failure.
    if (_errorCode != null || _started) return;
    setState(() => _started = true);
    if (_launched) return;
    _launched = true;
    widget.telemetry?.recordEvent(
      MiniAppTelemetryEventName.launchSuccess,
      widget.identity,
    );
  }

  /// The native host kept loading or booting without ever reporting an entry
  /// page. Without this the user stared at the starting view forever; the code
  /// and the last host lines make the failure supportable.
  void _onLaunchTimeout() {
    if (!mounted || _started || _errorCode != null) return;
    final tail = _logTail.isEmpty
        ? ''
        : '\n\n${_logTail.skip(_logTail.length - 8).join('\n')}';
    _onError(
      'LAUNCH_TIMEOUT',
      'The entry page did not finish loading within '
      '${_launchTimeout.inSeconds}s.$tail',
    );
  }

  void _onLog(String line) {
    final text = line.trim();
    if (text.isEmpty) return;
    _logTail.add(text);
    if (_logTail.length > _logTailLimit) {
      _logTail.removeRange(0, _logTail.length - _logTailLimit);
    }
  }

  void _onError(String code, String message) {
    if (!mounted) return;
    _watchdog?.cancel();
    _watchdog = null;
    if (_errorCode != null) return;
    setState(() {
      _errorCode = code;
      _errorMessage = message;
    });
    if (_launched) {
      widget.telemetry?.recordEvent(
        MiniAppTelemetryEventName.runtimeError,
        widget.identity,
        errorCode: code,
      );
      return;
    }
    _launched = true;
    widget.telemetry?.recordEvent(
      MiniAppTelemetryEventName.launchFailure,
      widget.identity,
      errorCode: code,
    );
  }

  @override
  Widget build(BuildContext context) {
    return MiniAppHostScreen(
      title: widget.title,
      icon: StoreAppIcon(
        appId: widget.installed.appId,
        name: widget.title,
        iconUrl: widget.iconUrl,
        size: 50,
      ),
      onAbout: widget.onAbout,
      started: _started,
      errorCode: _errorCode,
      errorMessage: _errorMessage,
      background: _sessionBackground(widget.installed.backgroundColor),
      child: WechatRuntimeView(
        appId: widget.installed.appId,
        version: widget.installed.version,
        versionDir: widget.installed.versionDir,
        backgroundColor: widget.installed.backgroundColor,
        onReady: _onReady,
        onError: _onError,
        onLog: _onLog,
      ),
    );
  }
}
