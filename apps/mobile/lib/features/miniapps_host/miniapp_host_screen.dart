import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:qchat_miniapp_webview/qchat_miniapp_webview.dart';

import '../../core/design_system/components.dart';
import '../../core/localization/strings.dart';
import 'miniapp_service_host.dart';

/// One Mini App page, drawn by the system WebView (ADR 011/012/018).
///
/// The screen owns the bridge binding, the loading and error surfaces and the
/// teardown. It never renders Mini App content itself: the page tree arrives as
/// a `view.render` bridge event from the service runtime.
///
/// Chrome is WeChat's, not QChat's: the page is full screen, edge to edge, with
/// no title bar. The only host control is the capsule in the top-right corner —
/// `···` opens the session menu and `◎` closes the Mini App. While the page is
/// loading, the capsule floats over a white screen that shows the app icon and
/// its name, which is what WeChat shows between the tap and the first frame.
///
/// The page host is implemented on Android and iOS (ADR 011/018); the platform
/// view itself is selected by `MiniAppWebView`. Building on another platform is
/// an error, not a silent fallback.
class MiniAppHostScreen extends StatefulWidget {
  const MiniAppHostScreen({
    super.key,
    required this.appId,
    required this.version,
    required this.route,
    required this.sessionId,
    required this.pageId,
    required this.title,
    this.icon,
    this.onAbout,
    this.pageMeta,
    this.onReady,
    this.onEvent,
    this.onNetworkStatusChange,
    this.onKeyboardHeightChange,
    this.onDispose,
  });

  /// Manifest app id, e.g. `com.example.hello`.
  final String appId;

  /// Installed semantic version.
  final String version;

  /// Page route in `build/view.json`, e.g. `pages/index/index`.
  final String route;

  /// Host session id; the app allocates it, never the page.
  final String sessionId;

  /// Host page id (`p1`, `p2`, ...).
  final String pageId;

  /// App name, shown under the icon while the page starts and in the menu.
  final String title;

  /// The app icon shown while the page starts. The launcher passes the store
  /// tile so the loading screen and the hub cannot disagree about it; a caller
  /// without one gets the generic Mini App glyph.
  final Widget? icon;

  /// Opens the app's detail page. WeChat's capsule menu links to the mini
  /// program profile; null hides that item.
  final VoidCallback? onAbout;

  /// The active page's `<page-meta>`, or null when it declares none.
  ///
  /// Only the values outside the WebView are used here: the colour behind the
  /// page and the status bar. The page paints its own background, `page-style`
  /// and root font size; QChat has no title bar to paint (ADR 041).
  final MiniAppPageMeta? pageMeta;

  /// Called once the page announced `view.ready`.
  ///
  /// The bridge is how the on-device service host talks back to this page: it
  /// sends `view.render` / `view.theme` / `view.destroy`, shows a toast or
  /// replaces the page with a real error code. Nothing is sent before this call,
  /// because the platform view drops a message it receives too early.
  final Future<void> Function(MiniAppHostBridge bridge)? onReady;

  /// Every bridge event the page sends, in arrival order.
  final void Function(String event, Map<String, Object?> payload)? onEvent;

  /// A connectivity change reported by the platform, for
  /// `wx.onNetworkStatusChange`.
  final void Function(bool isConnected, String networkType)? onNetworkStatusChange;

  /// The on-screen keyboard height, in logical pixels, for
  /// `wx.onKeyboardHeightChange`. It follows `MediaQuery.viewInsets`, so it
  /// reaches 0 when the keyboard closes.
  final void Function(double height)? onKeyboardHeightChange;

  /// Called when the screen is removed, before the platform view is destroyed.
  ///
  /// The service host closes its engine here instead of leaving a QuickJS /
  /// JavaScriptCore context alive for the rest of the process.
  final Future<void> Function()? onDispose;

  @override
  State<MiniAppHostScreen> createState() => _MiniAppHostScreenState();
}

class _MiniAppHostScreenState extends State<MiniAppHostScreen> {
  final MiniAppWebViewController _controller = MiniAppWebViewController();
  bool _ready = false;
  String? _errorCode;
  String? _errorMessage;
  String? _loadingTitle;
  bool _loadingMask = false;
  double _keyboardInset = 0;

  MiniAppWebViewRequest get _request => MiniAppWebViewRequest(
    appId: widget.appId,
    version: widget.version,
    route: widget.route,
    sessionId: widget.sessionId,
    pageId: widget.pageId,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // The keyboard is the host window's bottom inset. Follow it here so the page
    // gets `wx.onKeyboardHeightChange` even though it never sees a Flutter inset.
    final inset = MediaQuery.maybeViewInsetsOf(context)?.bottom ?? 0;
    if (inset == _keyboardInset) return;
    _keyboardInset = inset;
    widget.onKeyboardHeightChange?.call(inset);
  }

  @override
  void dispose() {
    // The platform view may already be gone; teardown must never throw here.
    widget.onDispose?.call().catchError((Object _) {});
    _controller.destroy().catchError((Object _) {});
    _controller.dispose();
    super.dispose();
  }

  void _onMessage(String messageJson) {
    final Object? decoded;
    try {
      decoded = jsonDecode(messageJson);
    } catch (_) {
      return;
    }
    if (decoded is! Map<String, Object?>) return;
    final event = decoded['event'];
    if (event is! String) return;
    final payload = decoded['payload'];
    final map = payload is Map<String, Object?>
        ? payload
        : const <String, Object?>{};

    widget.onEvent?.call(event, map);
    switch (event) {
      case 'view.ready':
        if (_ready) return;
        setState(() => _ready = true);
        final onReady = widget.onReady;
        if (onReady == null) return;
        final bridge = MiniAppHostBridge(
          send: _controller.send,
          reportError: _showError,
          toast: _showToast,
          showLoading: _showLoading,
          hideLoading: _hideLoading,
          readUserAgent: _controller.userAgent,
          openAppAuthorizeSetting: _controller.openAppAuthorizeSetting,
          openSystemBluetoothSetting: _controller.openSystemBluetoothSetting,
          openDialer: _controller.makePhoneCall,
          openSmsComposer: _controller.sendSms,
          readNetworkType: _controller.networkType,
          setKeepScreenOn: _controller.setKeepScreenOn,
          readScreenBrightness: _controller.screenBrightness,
          writeScreenBrightness: _controller.setScreenBrightness,
          readBatteryInfo: _controller.batteryInfo,
          readAppAuthorizeSetting: _controller.appAuthorizeSetting,
          readSystemSetting: _controller.systemSetting,
        );
        onReady(bridge).catchError((Object error) {
          _showError('RUNTIME_CRASH', 'The service runtime failed: $error');
        });
      case 'view.error':
        final code = map['code'];
        final message = map['message'];
        _showError(
          code is String ? code : 'RUNTIME_CRASH',
          message is String ? message : 'The page rejected a message.',
        );
    }
  }

  void _showError(String code, String message) {
    if (!mounted) return;
    setState(() {
      _errorCode = code;
      _errorMessage = message;
      _loadingTitle = null;
      _loadingMask = false;
    });
  }

  void _showToast(String message) {
    if (!mounted) return;
    showQChatToast(context, message);
  }

  /// `wx.showLoading`: a HUD above the page. `mask` blocks the page behind it,
  /// exactly like WeChat; without a mask the page stays interactive.
  void _showLoading(String title, bool mask) {
    if (!mounted) return;
    setState(() {
      _loadingTitle = title;
      _loadingMask = mask;
    });
  }

  void _hideLoading() {
    if (!mounted || _loadingTitle == null) return;
    setState(() {
      _loadingTitle = null;
      _loadingMask = false;
    });
  }

  void _close() {
    final navigator = Navigator.of(context);
    if (navigator.canPop()) navigator.pop();
  }

  /// The capsule's `···` menu: the app profile and the WeChat close action.
  void _showMenu() {
    qchatSheet(context, [
      if (widget.onAbout != null)
        (tr(context, 'miniAppsAbout'), widget.onAbout!),
      (tr(context, 'miniAppsClose'), _close),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final dark = qchatDark(context);
    final meta = widget.pageMeta;
    final background =
        _metaColor(meta?.backgroundColor) ?? qchatSurface(context);
    // `<page-meta>` paints its own page; this colour only shows behind the
    // WebView (during a transition and at the system bar). WeChat's
    // `navigation-bar-background-color` tints the status bar area.
    final statusBarColor =
        _metaColor(meta?.navigationBarBackgroundColor) ?? background;
    final barBrightness = qchatBrightnessOfColor(statusBarColor);
    // WeChat names the glyph colour, not the bar: `black` text needs a light
    // bar, so the icon brightness is the inverse of the style name.
    final iconBrightness = switch (meta?.navigationBarTextStyle) {
      'black' => Brightness.dark,
      'white' => Brightness.light,
      _ => barBrightness == Brightness.dark
          ? Brightness.light
          : Brightness.dark,
    };
    final topInset = MediaQuery.paddingOf(context).top;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle(
        statusBarColor: QChatColors.transparent,
        systemNavigationBarColor: QChatColors.transparent,
        systemNavigationBarDividerColor: QChatColors.transparent,
        systemStatusBarContrastEnforced: false,
        systemNavigationBarContrastEnforced: false,
        statusBarBrightness: barBrightness,
        statusBarIconBrightness: iconBrightness,
        systemNavigationBarIconBrightness: dark
            ? Brightness.light
            : Brightness.dark,
      ),
      child: ColoredBox(
        color: background,
        child: Stack(
          fit: StackFit.expand,
          children: [
            MiniAppWebView(
              request: _request,
              controller: _controller,
              onMessage: _onMessage,
              onError: _showError,
              onNetworkStatusChange: widget.onNetworkStatusChange,
            ),
            if (_errorCode != null)
              _HostError(
                code: _errorCode!,
                message: _errorMessage!,
                background: background,
                onClose: _close,
              )
            else if (!_ready)
              _StartingView(
                title: widget.title,
                background: background,
                icon: widget.icon,
              ),
            // `wx.showLoading` draws WeChat's HUD. The mask blocks the page
            // behind it; without a mask the page keeps receiving touches.
            if (_loadingTitle != null && _errorCode == null)
              Positioned.fill(
                child: IgnorePointer(
                  ignoring: !_loadingMask,
                  child: ColoredBox(
                    color: _loadingMask
                        ? const Color(0x33000000)
                        : const Color(0x00000000),
                    child: QChatLoading(label: _loadingTitle),
                  ),
                ),
              ),
            // The capsule is host chrome: it stays above every surface, so a
            // page that paints its own header can never hide the close button.
            Positioned(
              top: topInset + 6,
              right: 12,
              child: QChatCapsule(
                menuLabel: tr(context, 'miniAppsMoreActions'),
                closeLabel: tr(context, 'miniAppsClose'),
                onMenu: _showMenu,
                onClose: _close,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The white screen WeChat shows while a Mini App starts: a ringed app icon, a
/// small green dot travelling around the ring, and the name under it.
class _StartingView extends StatelessWidget {
  const _StartingView({
    required this.title,
    required this.background,
    this.icon,
  });

  final String title;
  final Color background;
  final Widget? icon;

  /// The ring's diameter. WeChat's starting icon is about 15 % of the screen
  /// width (≈65–72 pt on a 430 pt phone), not the oversized badge a store page
  /// would use.
  static const double ring = 66;

  @override
  Widget build(BuildContext context) {
    final glyph = icon;
    return ColoredBox(
      color: background,
      child: Align(
        // WeChat places the starting block above the middle of the screen: the
        // icon sits at about 40% of the height, not on the centre line.
        alignment: const Alignment(0, -.2),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                width: ring,
                height: ring,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Positioned.fill(
                      child: Container(
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: qchatFill(context),
                          border: Border.all(
                            color: qchatLine(context),
                            width: .5,
                          ),
                        ),
                        alignment: Alignment.center,
                        child: glyph == null
                            ? const QChatIcon(
                                'miniApps',
                                size: 28,
                                color: QChatColors.green,
                              )
                            : SizedBox.square(
                                dimension: 50,
                                child: Center(child: glyph),
                              ),
                      ),
                    ),
                    const Positioned.fill(child: _OrbitDot()),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              Text(
                title,
                maxLines: 2,
                textAlign: TextAlign.center,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 21,
                  height: 1.25,
                  fontWeight: FontWeight.w600,
                  color: ink(context),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The green dot of WeChat's starting screen: it travels around the icon ring
/// instead of pulsing, so the screen is visibly alive while the icon stays put.
class _OrbitDot extends StatefulWidget {
  const _OrbitDot();

  @override
  State<_OrbitDot> createState() => _OrbitDotState();
}

class _OrbitDotState extends State<_OrbitDot>
    with SingleTickerProviderStateMixin {
  /// Where the dot sits when the screen first appears: the lower left of the
  /// ring, which is the frame the reference screenshot shows.
  static const double _startTurns = .625;

  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1500),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Reduced motion freezes the dot on its first frame instead of orbiting.
    if (MediaQuery.disableAnimationsOf(context)) {
      _controller.stop();
    } else if (!_controller.isAnimating) {
      _controller.repeat();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: AnimatedBuilder(
      animation: _controller,
      builder: (context, child) => Transform.rotate(
        angle: (_controller.value + _startTurns) * 2 * math.pi,
        child: child,
      ),
      child: Align(
        alignment: Alignment.topCenter,
        // Sits in the gap between the icon and the ring border, the way the
        // reference screenshot shows it, not on the border itself.
        child: Padding(
          padding: const EdgeInsets.only(top: 2),
          child: DecoratedBox(
            decoration: const BoxDecoration(
              color: QChatColors.green,
              shape: BoxShape.circle,
            ),
            child: const SizedBox.square(
              key: Key('miniAppsStartingDot'),
              dimension: 4.5,
            ),
          ),
        ),
      ),
    ),
  );
}

/// A host or page failure, shown with the real code instead of a generic
/// message: it is the only diagnostic a release build can give a support
/// request.
class _HostError extends StatelessWidget {
  const _HostError({
    required this.code,
    required this.message,
    required this.background,
    required this.onClose,
  });

  final String code;
  final String message;
  final Color background;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: background,
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 72),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const QChatIcon(
                'miniApps',
                size: 46,
                color: QChatColors.muted,
              ),
              const SizedBox(height: 18),
              Text(
                tr(context, 'miniappHostError'),
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w600,
                  color: qchatInk(context),
                ),
              ),
              const SizedBox(height: 10),
              Text(
                code,
                style: TextStyle(fontSize: 13, color: qchatMuted(context)),
              ),
              const SizedBox(height: 6),
              Text(
                message,
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 14,
                  height: 1.4,
                  color: qchatMuted(context),
                ),
              ),
              const SizedBox(height: 22),
              QChatButton(tr(context, 'close'), onTap: onClose),
            ],
          ),
        ),
      ),
    );
  }
}

/// Parse a `<page-meta>` colour: `#RGB`, `#RRGGBB` or `#RRGGBBAA`.
///
/// The view validates the value before it reaches the host; this guard keeps a
/// malformed payload from painting an arbitrary colour.
Color? _metaColor(String? value) {
  if (value == null || !value.startsWith('#')) return null;
  final hex = value.substring(1);
  if (hex.length == 3) {
    final expanded = hex.split('').map((digit) => '$digit$digit').join();
    final parsed = int.tryParse(expanded, radix: 16);
    return parsed == null ? null : Color(0xFF000000 | parsed);
  }
  if (hex.length != 6 && hex.length != 8) return null;
  final parsed = int.tryParse(hex, radix: 16);
  if (parsed == null) return null;
  return hex.length == 6 ? Color(0xFF000000 | parsed) : Color(parsed);
}
