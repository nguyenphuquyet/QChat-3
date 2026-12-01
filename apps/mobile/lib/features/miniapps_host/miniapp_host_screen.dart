import 'dart:convert';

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
    this.onReady,
    this.onEvent,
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

  /// Called once the page announced `view.ready`.
  ///
  /// The bridge is how the on-device service host talks back to this page: it
  /// sends `view.render` / `view.theme` / `view.destroy`, shows a toast or
  /// replaces the page with a real error code. Nothing is sent before this call,
  /// because the platform view drops a message it receives too early.
  final Future<void> Function(MiniAppHostBridge bridge)? onReady;

  /// Every bridge event the page sends, in arrival order.
  final void Function(String event, Map<String, Object?> payload)? onEvent;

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

  MiniAppWebViewRequest get _request => MiniAppWebViewRequest(
    appId: widget.appId,
    version: widget.version,
    route: widget.route,
    sessionId: widget.sessionId,
    pageId: widget.pageId,
  );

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
    });
  }

  void _showToast(String message) {
    if (!mounted) return;
    showQChatToast(context, message);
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
    final background = qchatSurface(context);
    final brightness = qchatBrightnessOfColor(background);
    final topInset = MediaQuery.paddingOf(context).top;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle(
        statusBarColor: QChatColors.transparent,
        systemNavigationBarColor: QChatColors.transparent,
        systemNavigationBarDividerColor: QChatColors.transparent,
        systemStatusBarContrastEnforced: false,
        systemNavigationBarContrastEnforced: false,
        statusBarBrightness: brightness,
        statusBarIconBrightness: brightness == Brightness.dark
            ? Brightness.light
            : Brightness.dark,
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
/// pulsing dot under it and the name in the middle of the screen.
class _StartingView extends StatelessWidget {
  const _StartingView({
    required this.title,
    required this.background,
    this.icon,
  });

  final String title;
  final Color background;
  final Widget? icon;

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
                width: 108,
                height: 108,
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
                                size: 46,
                                color: QChatColors.green,
                              )
                            : SizedBox.square(
                                dimension: 68,
                                child: Center(child: glyph),
                              ),
                      ),
                    ),
                    const Positioned(left: 18, bottom: 4, child: _PulseDot()),
                  ],
                ),
              ),
              const SizedBox(height: 22),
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

/// The small green dot of WeChat's starting screen: a slow breathe, not a
/// spinner, so the icon stays at the centre of the frame.
class _PulseDot extends StatefulWidget {
  const _PulseDot();

  @override
  State<_PulseDot> createState() => _PulseDotState();
}

class _PulseDotState extends State<_PulseDot>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 8,
    height: 8,
    child: FadeTransition(
      opacity: Tween<double>(begin: .2, end: 1).animate(_controller),
      child: const DecoratedBox(
        decoration: BoxDecoration(
          color: QChatColors.green,
          shape: BoxShape.circle,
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
