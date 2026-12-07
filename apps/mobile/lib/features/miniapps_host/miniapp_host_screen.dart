/// The QChat chrome around one native WeChat Mini Program page (Slice 6).
///
/// The page itself is a native platform view; this screen only draws WeChat's
/// host chrome: an edge-to-edge surface, the top-right capsule (`···` opens the
/// session menu, `◎` closes), a starting card until the native host reports
/// ready, and a real error code if the host refuses the bundle. No Mini App
/// JavaScript runs in Dart.
library;

import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../../core/design_system/components.dart';
import '../../core/localization/strings.dart';

class MiniAppHostScreen extends StatelessWidget {
  const MiniAppHostScreen({
    super.key,
    required this.title,
    required this.child,
    this.icon,
    this.onAbout,
    this.started = true,
    this.busy = false,
    this.errorCode,
    this.errorMessage,
    this.background,
  });

  /// App name, shown under the icon while the page starts and in the menu.
  final String title;

  /// The native runtime view.
  final Widget child;

  /// The app icon shown while the page starts.
  final Widget? icon;

  /// Opens the app's detail page; null hides that menu item.
  final VoidCallback? onAbout;

  /// True once the native host has booted the entry page.
  final bool started;

  /// True while a page the native host is opening loads its first frame.
  ///
  /// The host's own loading covers the gap instead of a cross-fade: the entry
  /// page keeps [_StartingView] until [started], so this only shows for a
  /// `switchTab` first visit, a `redirectTo`, a `reLaunch` or a `navigateTo`.
  final bool busy;

  /// A startup failure reported by the native host, if any.
  final String? errorCode;
  final String? errorMessage;

  /// Overrides the colour behind the page.
  final Color? background;

  void _close(BuildContext context) {
    final navigator = Navigator.of(context);
    if (navigator.canPop()) navigator.pop();
  }

  void _showMenu(BuildContext context) {
    qchatSheet(context, [
      if (onAbout != null) (tr(context, 'miniAppsAbout'), onAbout!),
      (tr(context, 'miniAppsClose'), () => _close(context)),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final dark = qchatDark(context);
    final surface = background ?? qchatSurface(context);
    final topInset = MediaQuery.paddingOf(context).top;
    final code = errorCode;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle(
        statusBarColor: QChatColors.transparent,
        systemNavigationBarColor: QChatColors.transparent,
        systemNavigationBarDividerColor: QChatColors.transparent,
        systemStatusBarContrastEnforced: false,
        systemNavigationBarContrastEnforced: false,
        statusBarIconBrightness: dark ? Brightness.light : Brightness.dark,
        statusBarBrightness: dark ? Brightness.dark : Brightness.light,
        systemNavigationBarIconBrightness:
            dark ? Brightness.light : Brightness.dark,
      ),
      child: ColoredBox(
        color: surface,
        child: Stack(
          fit: StackFit.expand,
          children: [
            child,
            if (code != null)
              _HostError(
                code: code,
                message: errorMessage ?? '',
                background: surface,
                onClose: () => _close(context),
              )
            else if (!started)
              _StartingView(
                title: title,
                background: surface,
                icon: icon,
              )
            else if (busy)
              // WeChat's HUD over the page that is still on screen: a dark
              // rounded tile with the spinner and its label, from the design
              // system (QChatLoading), not a bespoke animation. The tile takes
              // the touches while the next page loads.
              AbsorbPointer(
                child: QChatLoading(label: tr(context, 'miniAppsPageLoading')),
              ),
            Positioned(
              top: topInset + 6,
              right: 12,
              child: QChatCapsule(
                menuLabel: tr(context, 'miniAppsMoreActions'),
                closeLabel: tr(context, 'miniAppsClose'),
                onMenu: () => _showMenu(context),
                onClose: () => _close(context),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The white screen WeChat shows while a Mini Program starts.
class _StartingView extends StatelessWidget {
  const _StartingView({
    required this.title,
    required this.background,
    this.icon,
  });

  final String title;
  final Color background;
  final Widget? icon;

  static const double ring = 66;

  @override
  Widget build(BuildContext context) {
    final glyph = icon;
    return ColoredBox(
      color: background,
      child: Align(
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

class _OrbitDot extends StatefulWidget {
  const _OrbitDot();

  @override
  State<_OrbitDot> createState() => _OrbitDotState();
}

class _OrbitDotState extends State<_OrbitDot>
    with SingleTickerProviderStateMixin {
  static const double _startTurns = .625;

  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1500),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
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
              if (message.isNotEmpty) ...[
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
              ],
              const SizedBox(height: 22),
              QChatButton(tr(context, 'close'), onTap: onClose),
            ],
          ),
        ),
      ),
    );
  }
}
