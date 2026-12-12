import 'package:flutter/widgets.dart';

/// QChat's desktop palette. The values follow the WeChat 4.x desktop look:
/// a saturated brand green, a light grey shell and a lime outgoing bubble.
///
/// This app intentionally does not use Google's Material palette or widgets.
abstract final class QChatColors {
  // Brand -------------------------------------------------------------------
  static const green = Color(0xff07c160);
  static const greenDark = Color(0xff06ad56);
  static const greenSoft = Color(0xffd9f7e5);
  static const bubble = Color(0xff95ec69);
  static const bubbleDark = Color(0xff2f6b4f);
  static const blue = Color(0xff576b95);
  static const red = Color(0xfffa5151);
  static const orange = Color(0xfffa9d3b);
  static const purple = Color(0xff7b61ff);

  // Light shell -------------------------------------------------------------
  static const canvas = Color(0xffededed);
  static const rail = Color(0xfff2f2f2);
  static const sidebar = Color(0xfff7f7f7);
  static const content = Color(0xffffffff);
  static const ink = Color(0xff191919);
  static const secondary = Color(0xff5f5f5f);
  static const muted = Color(0xff9a9a9a);
  static const line = Color(0xffe7e7e7);
  static const hover = Color(0xffebebeb);
  static const fill = Color(0xfff2f2f2);
  static const white = Color(0xffffffff);
  static const white70 = Color(0xb3ffffff);
  static const black = Color(0xff000000);
  static const transparent = Color(0x00000000);
  static const black87 = Color(0xde000000);
  static const black54 = Color(0x8a000000);
  static const black38 = Color(0x61000000);
  static const black26 = Color(0x42000000);

  // Dark shell --------------------------------------------------------------
  static const darkCanvas = Color(0xff111111);
  static const darkRail = Color(0xff1b1b1b);
  static const darkSidebar = Color(0xff202020);
  static const darkContent = Color(0xff191919);
  static const darkInk = Color(0xffeeeeee);
  static const darkSecondary = Color(0xffc7c7c7);
  static const darkMuted = Color(0xff8f8f8f);
  static const darkLine = Color(0xff2d2d2d);
  static const darkHover = Color(0xff2a2a2a);
  static const darkFill = Color(0xff252525);

  // Window ------------------------------------------------------------------
  static const windowTint = Color(0xccffffff);
  static const windowTintDark = Color(0xcc202020);
  static const shadow = Color(0x33000000);
}
