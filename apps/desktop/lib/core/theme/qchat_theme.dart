import 'package:flutter/cupertino.dart';

import 'qchat_colors.dart';

/// Inherited appearance for every QChat desktop surface.
///
/// The shell resolves `brightness` once and all controls read the matching
/// tokens through the `qchat*` helpers below. No Material [ThemeData] is used.
class QChatTheme extends StatelessWidget {
  const QChatTheme({
    super.key,
    required this.dark,
    required this.child,
    this.fontScale = 1,
    this.language = 'en',
  });

  final bool dark;
  final double fontScale;

  /// UI language code (`en`, `vi`, `zh`). Read it through `tr(context, ...)`
  /// from `core/localization/strings.dart` instead of hard-coding labels.
  final String language;
  final Widget child;

  static const _fontFamily = 'Segoe UI';
  // Windows ships Segoe UI for Latin text but not for Chinese; the fallback
  // list keeps demo contact names and WeChat System copy readable.
  static const _fallback = ['Microsoft YaHei UI', 'Microsoft YaHei'];

  @override
  Widget build(BuildContext context) {
    final ink = dark ? QChatColors.darkInk : QChatColors.ink;
    final text = TextStyle(
      color: ink,
      fontSize: 14 * fontScale,
      height: 1.35,
      fontFamily: _fontFamily,
      fontFamilyFallback: _fallback,
      decoration: TextDecoration.none,
    );
    return _QChatThemeScope(
      dark: dark,
      fontScale: fontScale,
      language: language,
      child: CupertinoTheme(
        data: CupertinoThemeData(
          brightness: dark ? Brightness.dark : Brightness.light,
          primaryColor: QChatColors.green,
          primaryContrastingColor: QChatColors.white,
          barBackgroundColor: qchatSurfaceOf(dark),
          scaffoldBackgroundColor: qchatBackgroundOf(dark),
          textTheme: CupertinoTextThemeData(
            textStyle: text,
            navTitleTextStyle: text.copyWith(
              fontSize: 17 * fontScale,
              fontWeight: FontWeight.w600,
            ),
            navActionTextStyle: text.copyWith(fontSize: 15 * fontScale),
          ),
        ),
        child: DefaultTextStyle(style: text, child: child),
      ),
    );
  }
}

class _QChatThemeScope extends InheritedWidget {
  const _QChatThemeScope({
    required this.dark,
    required this.fontScale,
    required this.language,
    required super.child,
  });

  final bool dark;
  final double fontScale;
  final String language;

  @override
  bool updateShouldNotify(_QChatThemeScope oldWidget) =>
      oldWidget.dark != dark ||
      oldWidget.fontScale != fontScale ||
      oldWidget.language != language;
}

bool qchatDark(BuildContext context) {
  final scope = context.dependOnInheritedWidgetOfExactType<_QChatThemeScope>();
  return scope?.dark ?? false;
}

double qchatFontScale(BuildContext context) {
  final scope = context.dependOnInheritedWidgetOfExactType<_QChatThemeScope>();
  return scope?.fontScale ?? 1;
}

/// The window's UI language code. `tr(context, ...)` reads it.
String qchatLanguage(BuildContext context) {
  final scope = context.dependOnInheritedWidgetOfExactType<_QChatThemeScope>();
  return scope?.language ?? 'en';
}

Color qchatBackgroundOf(bool dark) =>
    dark ? QChatColors.darkCanvas : QChatColors.canvas;
Color qchatSurfaceOf(bool dark) =>
    dark ? QChatColors.darkContent : QChatColors.content;
Color qchatInkOf(bool dark) => dark ? QChatColors.darkInk : QChatColors.ink;
Color qchatMutedOf(bool dark) =>
    dark ? QChatColors.darkMuted : QChatColors.muted;
Color qchatLineOf(bool dark) => dark ? QChatColors.darkLine : QChatColors.line;
Color qchatHoverOf(bool dark) =>
    dark ? QChatColors.darkHover : QChatColors.hover;
Color qchatFillOf(bool dark) => dark ? QChatColors.darkFill : QChatColors.fill;

Color qchatSurface(BuildContext context) => qchatSurfaceOf(qchatDark(context));
Color qchatInk(BuildContext context) => qchatInkOf(qchatDark(context));
Color qchatMuted(BuildContext context) => qchatMutedOf(qchatDark(context));
Color qchatSecondary(BuildContext context) =>
    qchatDark(context) ? QChatColors.darkSecondary : QChatColors.secondary;
Color qchatLine(BuildContext context) => qchatLineOf(qchatDark(context));

/// Hover tints are always animated from the same colour at alpha 0
/// (`hover.withValues(alpha: 0)`), never from [QChatColors.transparent].
/// `AnimatedContainer` lerps every channel including alpha, so fading from
/// `0x00000000` to a light tint passes through translucent black and shows up
/// as a dark flash when the pointer enters or leaves a row.
Color qchatHover(BuildContext context) => qchatHoverOf(qchatDark(context));
Color qchatFill(BuildContext context) => qchatFillOf(qchatDark(context));
Color qchatCanvas(BuildContext context) =>
    qchatBackgroundOf(qchatDark(context));
