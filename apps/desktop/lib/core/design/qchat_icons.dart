import 'dart:math' as math;

import 'package:flutter/widgets.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// One glyph source for QChat's desktop UI.
///
/// WeChat's shell does not use Google's icon font, so every control references
/// a named glyph here. Lucide is only a glyph source; no Lucide widget or
/// Material widget is used.
class QChatIcon extends StatelessWidget {
  const QChatIcon(
    this.name, {
    super.key,
    this.size = 20,
    this.color = const Color(0xff191919),
    this.strokeWidth = 1.7,
  });

  final String name;
  final double size;
  final Color color;
  final double strokeWidth;

  IconData get glyph => switch (name) {
    'chats' => LucideIcons.messagesSquare,
    'contacts' => LucideIcons.usersRound,
    'favorites' => LucideIcons.box,
    'discover' => LucideIcons.compass,
    'mobile' => LucideIcons.smartphone,
    'menu' => LucideIcons.menu,
    'search' => LucideIcons.search,
    'plus' => LucideIcons.circlePlus,
    'pin' => LucideIcons.pin,
    'minimize' => LucideIcons.minus,
    'maximize' => LucideIcons.square,
    'restore' => LucideIcons.copy,
    'close' => LucideIcons.x,
    'settings' => LucideIcons.settings,
    'user' => LucideIcons.userRound,
    'bell' => LucideIcons.bell,
    'keyboard' => LucideIcons.keyboard,
    'plugin' => LucideIcons.puzzle,
    'info' => LucideIcons.info,
    'chevronRight' => LucideIcons.chevronRight,
    'chevronLeft' => LucideIcons.chevronLeft,
    'chevronDown' => LucideIcons.chevronDown,
    'check' => LucideIcons.check,
    'checkCircle' => LucideIcons.circleCheck,
    'verified' => LucideIcons.badgeCheck,
    'more' => LucideIcons.ellipsis,
    'moreVertical' => LucideIcons.ellipsisVertical,
    'smile' => LucideIcons.smile,
    'image' => LucideIcons.image,
    'images' => LucideIcons.images,
    'folder' => LucideIcons.folder,
    'folderOpen' => LucideIcons.folderOpen,
    'file' => LucideIcons.fileText,
    'scissors' => LucideIcons.scissors,
    'mic' => LucideIcons.mic,
    'micOff' => LucideIcons.micOff,
    'monitor' => LucideIcons.monitor,
    'volume' => LucideIcons.volume2,
    'volumeOff' => LucideIcons.volumeX,
    'phone' => LucideIcons.phone,
    'phoneOff' => LucideIcons.phoneOff,
    'video' => LucideIcons.video,
    'videoOff' => LucideIcons.videoOff,
    'clock' => LucideIcons.clock,
    'pencil' => LucideIcons.pencil,
    'link' => LucideIcons.link,
    'qr' => LucideIcons.qrCode,
    'scan' => LucideIcons.scanQrCode,
    'grid' => LucideIcons.grid2x2,
    'share' => LucideIcons.share2,
    'refresh' => LucideIcons.refreshCw,
    'lock' => LucideIcons.lock,
    'logout' => LucideIcons.logOut,
    'game' => LucideIcons.gamepad2,
    'play' => LucideIcons.play,
    'heart' => LucideIcons.heart,
    'message' => LucideIcons.messageSquare,
    'download' => LucideIcons.download,
    'external' => LucideIcons.externalLink,
    'sparkles' => LucideIcons.sparkles,
    'star' => LucideIcons.star,
    'camera' => LucideIcons.camera,
    'music' => LucideIcons.music,
    'globe' => LucideIcons.globe,
    'shield' => LucideIcons.shieldCheck,
    'database' => LucideIcons.database,
    'drive' => LucideIcons.hardDrive,
    'palette' => LucideIcons.palette,
    'language' => LucideIcons.languages,
    'type' => LucideIcons.type,
    'sun' => LucideIcons.sun,
    'moon' => LucideIcons.moon,
    'help' => LucideIcons.circleHelp,
    'swap' => LucideIcons.arrowLeftRight,
    'send' => LucideIcons.sendHorizontal,
    'eye' => LucideIcons.eye,
    'eyeOff' => LucideIcons.eyeOff,
    'trash' => LucideIcons.trash2,
    'wifi' => LucideIcons.wifi,
    'cloud' => LucideIcons.cloud,
    'location' => LucideIcons.mapPin,
    'sliders' => LucideIcons.slidersHorizontal,
    'bellRing' => LucideIcons.bellRing,
    'monitorPlay' => LucideIcons.monitorPlay,
    'power' => LucideIcons.power,
    'undo' => LucideIcons.undo2,
    'arrowRight' => LucideIcons.arrowRight,
    'arrowLeft' => LucideIcons.arrowLeft,
    'arrowUp' => LucideIcons.arrowUp,
    'calendar' => LucideIcons.calendarDays,
    'contact' => LucideIcons.contactRound,
    'at' => LucideIcons.atSign,
    'hash' => LucideIcons.hash,
    'wallet' => LucideIcons.wallet,
    'gift' => LucideIcons.gift,
    'receipt' => LucideIcons.receiptText,
    'card' => LucideIcons.creditCard,
    'coins' => LucideIcons.coins,
    'film' => LucideIcons.film,
    'tv' => LucideIcons.tv,
    'radio' => LucideIcons.radio,
    'news' => LucideIcons.newspaper,
    'book' => LucideIcons.bookOpen,
    'bookmark' => LucideIcons.bookmark,
    'archive' => LucideIcons.archive,
    'inbox' => LucideIcons.inbox,
    'reply' => LucideIcons.reply,
    'forward' => LucideIcons.forward,
    'thumb' => LucideIcons.thumbsUp,
    'party' => LucideIcons.partyPopper,
    'command' => LucideIcons.command,
    'backspace' => LucideIcons.delete,
    'printer' => LucideIcons.printer,
    'folderSync' => LucideIcons.folderSync,
    'imagePlus' => LucideIcons.imagePlus,
    'sticker' => LucideIcons.sticker,
    _ => LucideIcons.circle,
  };

  @override
  Widget build(BuildContext context) => Icon(
    glyph,
    size: size,
    color: color,
    // Lucide's icons are stroked; the default material icon theme has no
    // effect on a bare Icon widget.
  );
}

/// The two-bubble WeChat mark, drawn locally. [color] is the bubble color.
class WeChatMark extends StatelessWidget {
  const WeChatMark({
    super.key,
    this.size = 64,
    this.color = QChatIconColors.green,
  });

  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(size), painter: _WeChatMarkPainter(color));
}

abstract final class QChatIconColors {
  static const green = Color(0xff07c160);
  static const blue = Color(0xff4a8df8);
  static const white = Color(0xffffffff);
}

/// Green rounded-square archetype used by File Transfer, WeChat Team and the
/// other service entries in the conversation list.
class WeChatSquareIcon extends StatelessWidget {
  const WeChatSquareIcon({
    super.key,
    required this.size,
    this.background = QChatIconColors.green,
    this.foreground = QChatIconColors.white,
    this.kind = 'wechat',
  });

  final double size;
  final Color background;
  final Color foreground;

  /// `wechat`, `transfer`, `service`, `channels`, `moments`, `miniProgram`.
  final String kind;

  @override
  Widget build(BuildContext context) {
    final radius = size * .2;
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: SizedBox.square(
        dimension: size,
        child: DecoratedBox(
          decoration: BoxDecoration(
            gradient: kind == 'service'
                ? const LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: [Color(0xff79b5ff), Color(0xff3e7bfa)],
                  )
                : null,
            color: kind == 'service' ? null : background,
          ),
          child: Center(
            child: switch (kind) {
              'wechat' => WeChatMark(size: size * .62, color: foreground),
              'transfer' => _TransferGlyph(size: size * .54, color: foreground),
              'service' => _SparkGlyph(size: size * .56, color: foreground),
              'channels' => Icon(
                LucideIcons.radio,
                size: size * .58,
                color: foreground,
              ),
              'moments' => _MomentsGlyph(size: size * .58),
              'miniProgram' => _MiniProgramGlyph(
                size: size * .58,
                color: foreground,
              ),
              _ => WeChatMark(size: size * .62, color: foreground),
            },
          ),
        ),
      ),
    );
  }
}

/// The small gradient discs used by the Mini Programs page.
class AppDisc extends StatelessWidget {
  const AppDisc({
    super.key,
    required this.size,
    required this.colors,
    required this.label,
    this.glyph = 'miniProgram',
    this.textColor = const Color(0xffffffff),
  });

  final double size;
  final List<Color> colors;
  final String label;
  final String glyph;
  final Color textColor;

  @override
  Widget build(BuildContext context) {
    final small = size < 58;
    return SizedBox.square(
      dimension: size,
      child: DecoratedBox(
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: colors,
          ),
        ),
        child: Center(
          child: small
              ? Text(
                  label.length > 2 ? label.substring(0, 2) : label,
                  style: TextStyle(
                    color: textColor,
                    fontWeight: FontWeight.w700,
                    fontSize: size * .3,
                    height: 1,
                  ),
                )
              : switch (glyph) {
                  'wechat' => WeChatMark(size: size * .52, color: textColor),
                  'play' => Icon(
                    LucideIcons.play,
                    size: size * .4,
                    color: textColor,
                  ),
                  'bolt' => Icon(
                    LucideIcons.zap,
                    size: size * .4,
                    color: textColor,
                  ),
                  'flower' => _MomentsGlyph(size: size * .5),
                  _ => Text(
                    label.length > 2 ? label.substring(0, 2) : label,
                    style: TextStyle(
                      color: textColor,
                      fontWeight: FontWeight.w700,
                      fontSize: size * .28,
                      height: 1,
                    ),
                  ),
                },
        ),
      ),
    );
  }
}

class _TransferGlyph extends StatelessWidget {
  const _TransferGlyph({required this.size, required this.color});
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(size), painter: _TransferPainter(color));
}

class _SparkGlyph extends StatelessWidget {
  const _SparkGlyph({required this.size, required this.color});
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(size), painter: _SparkPainter(color));
}

class _MomentsGlyph extends StatelessWidget {
  const _MomentsGlyph({required this.size});
  final double size;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(size), painter: _MomentsPainter());
}

class _MiniProgramGlyph extends StatelessWidget {
  const _MiniProgramGlyph({required this.size, required this.color});
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(size), painter: _MiniProgramPainter(color));
}

class _WeChatMarkPainter extends CustomPainter {
  const _WeChatMarkPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = color;
    final w = size.width;
    final h = size.height;
    // Back bubble.
    final back = Rect.fromLTWH(w * .06, h * .13, w * .58, h * .48);
    canvas.drawRRect(
      RRect.fromRectAndRadius(back, Radius.circular(w * .24)),
      paint,
    );
    final backTail = Path()
      ..moveTo(w * .18, h * .54)
      ..lineTo(w * .06, h * .70)
      ..lineTo(w * .28, h * .60)
      ..close();
    canvas.drawPath(backTail, paint);
    // Front bubble.
    final front = Rect.fromLTWH(w * .40, h * .42, w * .54, h * .44);
    final frontPaint = Paint()..color = color.withValues(alpha: .95);
    canvas.drawRRect(
      RRect.fromRectAndRadius(front, Radius.circular(w * .22)),
      frontPaint,
    );
    final frontTail = Path()
      ..moveTo(w * .73, h * .84)
      ..lineTo(w * .85, h * .97)
      ..lineTo(w * .62, h * .88)
      ..close();
    canvas.drawPath(frontTail, frontPaint);
    // Eyes are punched with the destination background; using a transparent
    // blend keeps the mark usable on green and on white.
    final punch = Paint()..blendMode = BlendMode.clear;
    canvas.saveLayer(Offset.zero & size, Paint());
    canvas.drawCircle(Offset(w * .24, h * .33), w * .045, punch);
    canvas.drawCircle(Offset(w * .44, h * .33), w * .045, punch);
    canvas.drawCircle(Offset(w * .55, h * .61), w * .038, punch);
    canvas.drawCircle(Offset(w * .71, h * .61), w * .038, punch);
    canvas.restore();
  }

  @override
  bool shouldRepaint(_WeChatMarkPainter oldDelegate) =>
      oldDelegate.color != color;
}

class _TransferPainter extends CustomPainter {
  const _TransferPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * .11
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    final folder = Path()
      ..moveTo(w * .08, h(size) * .30)
      ..lineTo(w * .38, h(size) * .30)
      ..lineTo(w * .48, h(size) * .40)
      ..lineTo(w * .92, h(size) * .40)
      ..lineTo(w * .92, h(size) * .82)
      ..lineTo(w * .08, h(size) * .82)
      ..close();
    canvas.drawPath(folder, paint);
    final arrow = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * .09
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(
      Offset(w * .50, h(size) * .52),
      Offset(w * .50, h(size) * .73),
      arrow,
    );
    canvas.drawLine(
      Offset(w * .38, h(size) * .63),
      Offset(w * .50, h(size) * .75),
      arrow,
    );
    canvas.drawLine(
      Offset(w * .62, h(size) * .63),
      Offset(w * .50, h(size) * .75),
      arrow,
    );
  }

  double h(Size s) => s.height;

  @override
  bool shouldRepaint(_TransferPainter oldDelegate) =>
      oldDelegate.color != color;
}

class _SparkPainter extends CustomPainter {
  const _SparkPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final path = Path();
    for (var i = 0; i < 4; i++) {
      final angle = math.pi / 2 * i;
      final outer = Offset(
        w * .5 + math.cos(angle) * w * .46,
        w * .5 + math.sin(angle) * w * .46,
      );
      final inner = Offset(
        w * .5 + math.cos(angle + math.pi / 4) * w * .17,
        w * .5 + math.sin(angle + math.pi / 4) * w * .17,
      );
      if (i == 0) {
        path.moveTo(outer.dx, outer.dy);
      } else {
        path.lineTo(outer.dx, outer.dy);
      }
      path.lineTo(inner.dx, inner.dy);
    }
    path.close();
    canvas.drawPath(path, Paint()..color = color);
  }

  @override
  bool shouldRepaint(_SparkPainter oldDelegate) => oldDelegate.color != color;
}

class _MomentsPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final center = Offset(w * .5, w * .5);
    final colors = [
      const Color(0xfff78fb3),
      const Color(0xffffc46b),
      const Color(0xff7bdff2),
      const Color(0xffcdb4ff),
    ];
    for (var i = 0; i < 4; i++) {
      final angle = math.pi / 2 * i + math.pi / 4;
      final c = Offset(
        center.dx + math.cos(angle) * w * .26,
        center.dy + math.sin(angle) * w * .26,
      );
      canvas.drawCircle(c, w * .20, Paint()..color = colors[i]);
    }
    canvas.drawCircle(
      center,
      w * .20,
      Paint()..color = const Color(0xffffffff),
    );
    canvas.drawCircle(
      center,
      w * .10,
      Paint()..color = const Color(0xffffffff),
    );
    canvas.drawCircle(
      center,
      w * .10,
      Paint()
        ..color = const Color(0xfff7b731)
        ..style = PaintingStyle.stroke
        ..strokeWidth = w * .035,
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class _MiniProgramPainter extends CustomPainter {
  const _MiniProgramPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * .10
      ..strokeCap = StrokeCap.round;
    final center = Offset(w * .5, w * .5);
    canvas.drawArc(
      Rect.fromCircle(center: center, radius: w * .35),
      -math.pi * .2,
      math.pi * 1.15,
      false,
      paint,
    );
    canvas.drawArc(
      Rect.fromCircle(center: center, radius: w * .16),
      math.pi * .8,
      math.pi * 1.15,
      false,
      paint,
    );
  }

  @override
  bool shouldRepaint(_MiniProgramPainter oldDelegate) =>
      oldDelegate.color != color;
}

/// Pretty pastel wallpaper used when Mica is unavailable (Windows 10 and
/// remote sessions). On Windows 11 the real Mica wallpaper shows through.
class QChatWallpaper extends StatelessWidget {
  const QChatWallpaper({super.key, this.blur = 0, this.dark = false});

  final double blur;
  final bool dark;

  @override
  Widget build(BuildContext context) {
    final child = CustomPaint(
      painter: _WallpaperPainter(dark: dark),
      child: const SizedBox.expand(),
    );
    if (blur <= 0) return child;
    // No dart:ui import needed here: the shell wraps this in BackdropFilter.
    return child;
  }
}

class _WallpaperPainter extends CustomPainter {
  const _WallpaperPainter({required this.dark});
  final bool dark;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final base = Paint()
      ..shader = LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: dark
            ? const [Color(0xff1a2030), Color(0xff2b1f33), Color(0xff121822)]
            : const [Color(0xffe9f2ff), Color(0xfff8e8f3), Color(0xffe7edf9)],
      ).createShader(rect);
    canvas.drawRect(rect, base);

    void blob(Offset c, double r, Color color) {
      final paint = Paint()
        ..shader = RadialGradient(colors: [color, color.withValues(alpha: 0)])
            .createShader(Rect.fromCircle(center: c, radius: r));
      canvas.drawCircle(c, r, paint);
    }

    blob(
      Offset(size.width * .78, size.height * .18),
      size.width * .32,
      dark ? const Color(0x665d7caa) : const Color(0x99b8d5ff),
    );
    blob(
      Offset(size.width * .22, size.height * .82),
      size.width * .34,
      dark ? const Color(0x553f6f5b) : const Color(0x88ffd9ea),
    );
    blob(
      Offset(size.width * .55, size.height * .55),
      size.width * .30,
      dark ? const Color(0x334b5d7a) : const Color(0x66d9c9ff),
    );

    // Faint diagonal glass highlights, like a blurred anime wallpaper.
    final line = Paint()
      ..color = dark ? const Color(0x12ffffff) : const Color(0x26ffffff)
      ..strokeWidth = size.width * .04;
    for (var i = 0; i < 5; i++) {
      final dx = size.width * (i * .22 - .15);
      canvas.drawLine(
        Offset(dx, size.height),
        Offset(dx + size.width * .28, 0),
        line,
      );
    }
  }

  @override
  bool shouldRepaint(_WallpaperPainter oldDelegate) => oldDelegate.dark != dark;
}
