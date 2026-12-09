import 'package:flutter/widgets.dart';
import 'dart:math' as math;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:tdesign_flutter_icons/tdesign_flutter_icons.dart';

export 'package:tdesign_flutter_icons/tdesign_flutter_icons.dart' show TIcons;

/// Original line icons drawn locally, independent of Material and WeChat assets.
class QChatIcon extends StatelessWidget {
  const QChatIcon(
    this.name, {
    super.key,
    this.color = const Color(0xff191919),
    this.size = 24,
    this.filled = false,
  });
  final String name;
  final Color color;
  final double size;
  final bool filled;
  @override
  Widget build(BuildContext context) {
    final glyph = switch (name) {
      'chats' => filled ? TIcons.chat_bubble_filled : TIcons.chat_bubble,
      'contacts' => filled ? TIcons.user_list_filled : TIcons.user_list,
      'me' => filled ? TIcons.user_filled : TIcons.user,
      'discover' => filled ? TIcons.compass_filled : TIcons.compass,
      'addFriend' => TIcons.user_add,
      'groups' => TIcons.usergroup_filled,
      'tag' => TIcons.tag_filled,
      'service' => TIcons.shop,
      'official' => TIcons.book_open,
      'chevron' => TIcons.chevron_right,
      'image' => filled ? TIcons.image_filled : TIcons.image,
      'camera' => TIcons.camera_filled,
      'location' => TIcons.location_filled,
      'file' => TIcons.folder_filled,
      'music' => TIcons.music,
      'miniApps' => TIcons.link,
      'call' => TIcons.call,
      'videoCall' => TIcons.video,
      // Call overlay glyphs (Lucide), so the call UI does not depend on any
      // Material icon font.
      'phone' => LucideIcons.phone,
      'phoneOff' => LucideIcons.phoneOff,
      'phoneCall' => LucideIcons.phoneCall,
      'mic' => LucideIcons.mic,
      'micOff' => LucideIcons.micOff,
      'speaker' => LucideIcons.volume2,
      'speakerOff' => LucideIcons.volumeX,
      'audioLines' => LucideIcons.audioLines,
      'minimize' => LucideIcons.minimize2,
      'expand' => LucideIcons.maximize2,
      'pip' => LucideIcons.pictureInPicture2,
      'videoOff' => LucideIcons.videoOff,
      'payments' => LucideIcons.wallet,
      'mail' => TIcons.mail,
      'mobile' => TIcons.mobile,
      'radar' => TIcons.radar,
      'qr' => LucideIcons.qrCode,
      'keyboard' => TIcons.keyboard,
      'transfer' => TIcons.folder,
      'lock' => TIcons.lock_on,
      'unlock' => TIcons.lock_off,
      'close' => TIcons.close,
      'pause' => TIcons.pause,
      'play' => TIcons.play,
      'share' => TIcons.share,
      'download' => TIcons.download,
      'grid' => TIcons.grid_view,
      'more' => TIcons.ellipsis,
      'female' => TIcons.gender_female,
      'male' => TIcons.gender_male,
      'delete' => TIcons.delete,
      'heart' => filled ? TIcons.heart_filled : TIcons.heart,
      'star' => filled ? TIcons.star_filled : TIcons.star,
      'copy' => LucideIcons.copy,
      'report' => LucideIcons.triangleAlert,
      'quote' => TIcons.quote,
      'select' => TIcons.check_rectangle,
      'eye' => LucideIcons.eye,
      'eyeOff' => LucideIcons.eyeOff,
      'refresh' => TIcons.refresh,
      'refreshCw' => LucideIcons.refreshCw,
      // Lucide icon library, used by the payment & services surfaces.
      'scan' => LucideIcons.scanQrCode,
      'scanQrCode' => LucideIcons.scanQrCode,
      'qrCode' => LucideIcons.qrCode,
      'wallet' => LucideIcons.wallet,
      'creditCard' => LucideIcons.creditCard,
      'piggyBank' => LucideIcons.piggyBank,
      'coins' => LucideIcons.coins,
      'receipt' => LucideIcons.receiptText,
      'smartphone' => LucideIcons.smartphone,
      'landmark' => LucideIcons.landmark,
      'heartHandshake' => LucideIcons.heartHandshake,
      'stethoscope' => LucideIcons.stethoscope,
      'plane' => LucideIcons.plane,
      'trainFront' => LucideIcons.trainFront,
      'carFront' => LucideIcons.carFront,
      'hotel' => LucideIcons.hotel,
      'gift' => LucideIcons.gift,
      'ticketPercent' => LucideIcons.ticketPercent,
      'banknoteDown' => LucideIcons.banknoteArrowDown,
      'banknoteUp' => LucideIcons.banknoteArrowUp,
      'arrowLeftRight' => LucideIcons.arrowLeftRight,
      'userRound' => LucideIcons.userRound,
      'headset' => LucideIcons.headset,
      'gear' => LucideIcons.settings,
      'shieldCheck' => LucideIcons.shieldCheck,
      'info' => LucideIcons.info,
      'chevronRight' => LucideIcons.chevronRight,
      'pencil' => LucideIcons.pencil,
      'editUser' => LucideIcons.userPen,
      'chevronDown' => LucideIcons.chevronDown,
      'plusCircle' => LucideIcons.circlePlus,
      'check' => LucideIcons.check,
      'clock' => LucideIcons.clock,
      'undo' => LucideIcons.undo2,
      'arrowLeft' => LucideIcons.arrowLeft,
      'palette' => LucideIcons.palette,
      'sparkles' => LucideIcons.sparkles,
      'brush' => LucideIcons.brush,
      'backspace' => LucideIcons.delete,
      _ => null,
    };
    if (glyph != null) return Icon(glyph, size: size, color: color);
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: _IconPainter(name, color)),
    );
  }
}

class _IconPainter extends CustomPainter {
  _IconPainter(this.name, this.color);
  final String name;
  final Color color;
  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 24);
    final p = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.65
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    switch (name) {
      case 'channels':
        canvas.drawPath(
          Path()
            ..moveTo(12, 12)
            ..cubicTo(4, -2, 0, 0, 3, 14)
            ..cubicTo(6, 27, 10, 14, 12, 12)
            ..cubicTo(20, -2, 24, 0, 21, 14)
            ..cubicTo(18, 27, 14, 14, 12, 12),
          p,
        );
        break;
      case 'favorites':
        canvas.drawPath(
          Path()
            ..moveTo(3, 7)
            ..lineTo(12, 2)
            ..lineTo(21, 7)
            ..lineTo(12, 12)
            ..close(),
          p..color = const Color(0xff168fe5),
        );
        canvas.drawPath(
          Path()
            ..moveTo(3, 7)
            ..lineTo(3, 17)
            ..lineTo(12, 22)
            ..lineTo(12, 12),
          p..color = const Color(0xffeeb714),
        );
        canvas.drawPath(
          Path()
            ..moveTo(12, 22)
            ..lineTo(21, 17)
            ..lineTo(21, 7),
          p..color = const Color(0xffef6269),
        );
        break;
      case 'settings':
        final gear = Path();
        for (var i = 0; i < 48; i++) {
          final radius = i % 6 == 0 || i % 6 == 5 ? 8.0 : 10.5;
          final a = i * math.pi / 24;
          final x = 12 + radius * math.cos(a), y = 12 + radius * math.sin(a);
          if (i == 0) {
            gear.moveTo(x, y);
          } else {
            gear.lineTo(x, y);
          }
        }
        canvas.drawPath(gear..close(), p);
        canvas.drawCircle(const Offset(12, 12), 4, p);
        break;
      case 'stories':
        for (var i = 0; i < 2; i++) {
          canvas.save();
          canvas.translate(12, 12);
          canvas.rotate(i * math.pi / 6);
          final hex = Path();
          for (var j = 0; j < 6; j++) {
            final a = j * math.pi / 3;
            final x = 10 * math.cos(a), y = 10 * math.sin(a);
            if (j == 0) {
              hex.moveTo(x, y);
            } else {
              hex.lineTo(x, y);
            }
          }
          canvas.drawPath(hex..close(), p);
          canvas.restore();
        }
        break;
      case 'nearby':
        canvas.drawCircle(const Offset(12, 7), 2.5, p);
        canvas.drawPath(
          Path()
            ..moveTo(9, 12)
            ..lineTo(15, 12)
            ..lineTo(13, 22)
            ..lineTo(11, 22)
            ..close(),
          p,
        );
        canvas.drawArc(const Rect.fromLTWH(1, 2, 22, 20), 2.2, 1.9, false, p);
        canvas.drawArc(const Rect.fromLTWH(1, 2, 22, 20), -.9, 1.9, false, p);
        break;
      case 'searchStar':
        for (var i = 0; i < 5; i++) {
          canvas.save();
          canvas.translate(12, 12);
          canvas.rotate(i * math.pi * 2 / 5);
          canvas.drawLine(
            const Offset(5, 0),
            const Offset(11, 0),
            p..strokeWidth = 2,
          );
          canvas.restore();
        }
        break;
      case 'voice':
        canvas.drawCircle(const Offset(12, 12), 10, p);
        canvas.drawArc(const Rect.fromLTWH(3, 5, 13, 14), -.85, 1.7, false, p);
        canvas.drawArc(const Rect.fromLTWH(4, 8, 7, 8), -.8, 1.6, false, p);
        canvas.drawCircle(
          const Offset(7, 12),
          1,
          p..style = PaintingStyle.fill,
        );
        break;
      case 'moments':
        const colors = [
          Color(0xffef565d),
          Color(0xffeeb914),
          Color(0xff8bcd35),
          Color(0xff07c160),
          Color(0xff16b8bb),
          Color(0xff258ad7),
          Color(0xff7970da),
        ];
        for (var i = 0; i < 7; i++) {
          canvas.save();
          canvas.translate(12, 12);
          canvas.rotate(i * 6.28318 / 7);
          canvas.drawArc(
            const Rect.fromLTWH(-10, -10, 20, 20),
            0,
            .9,
            false,
            p..color = colors[i],
          );
          canvas.drawPath(
            Path()
              ..moveTo(10, 0)
              ..lineTo(2, 4)
              ..lineTo(-4, 4),
            p,
          );
          canvas.restore();
        }
        break;
      case 'chats':
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(3, 3, 18, 15),
            const Radius.circular(6),
          ),
          p,
        );
        canvas.drawPath(
          Path()
            ..moveTo(7, 18)
            ..lineTo(5, 22)
            ..lineTo(12, 18),
          p,
        );
        break;
      case 'contacts':
      case 'me':
        canvas.drawCircle(const Offset(12, 7), 4, p);
        canvas.drawPath(
          Path()
            ..moveTo(3, 22)
            ..cubicTo(3, 13, 21, 13, 21, 22)
            ..close(),
          p,
        );
        break;
      case 'discover':
        canvas.drawCircle(const Offset(12, 12), 10, p);
        canvas.drawPath(
          Path()
            ..moveTo(16, 7)
            ..lineTo(14, 14)
            ..lineTo(7, 17)
            ..lineTo(10, 10)
            ..close(),
          p,
        );
        break;
      case 'search':
        canvas.drawCircle(const Offset(10, 10), 6, p);
        canvas.drawLine(const Offset(15, 15), const Offset(21, 21), p);
        break;
      case 'back':
        canvas.drawPath(
          Path()
            ..moveTo(15, 4)
            ..lineTo(7, 12)
            ..lineTo(15, 20),
          p,
        );
        break;
      case 'more':
        for (final x in [4.0, 12.0, 20.0]) {
          canvas.drawCircle(Offset(x, 12), 1.4, p..style = PaintingStyle.fill);
        }
        break;
      case 'friendQr':
        canvas.drawCircle(const Offset(8.5, 6.5), 3.4, p);
        canvas.drawPath(
          Path()
            ..moveTo(2.5, 19)
            ..cubicTo(2.5, 12.5, 14.5, 12.5, 14.5, 19),
          p,
        );
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(13.5, 13.5, 8, 8),
            const Radius.circular(1.2),
          ),
          p,
        );
        canvas.drawRect(const Rect.fromLTWH(15.3, 15.3, 2, 2), p);
        canvas.drawRect(const Rect.fromLTWH(18.4, 15.3, 1.5, 1.5), p);
        canvas.drawRect(const Rect.fromLTWH(15.3, 18.4, 1.5, 1.5), p);
        break;
      case 'transferMoney':
        canvas.drawPath(
          Path()
            ..moveTo(20, 9)
            ..lineTo(4.5, 9)
            ..moveTo(9, 4.5)
            ..lineTo(4.5, 9)
            ..lineTo(9, 13.5),
          p,
        );
        canvas.drawPath(
          Path()
            ..moveTo(4, 15)
            ..lineTo(19.5, 15)
            ..moveTo(15, 10.5)
            ..lineTo(19.5, 15)
            ..lineTo(15, 19.5),
          p,
        );
        break;
      case 'gift':
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(4, 7.5, 16, 13.5),
            const Radius.circular(1.8),
          ),
          p,
        );
        canvas.drawPath(
          Path()
            ..moveTo(4, 11.5)
            ..cubicTo(8.5, 15.5, 15.5, 15.5, 20, 11.5),
          p,
        );
        canvas.drawPath(
          Path()
            ..moveTo(9.5, 7.5)
            ..cubicTo(7, 2.5, 11.5, 2.5, 12, 7.5)
            ..cubicTo(12.5, 2.5, 17, 2.5, 14.5, 7.5),
          p,
        );
        break;
      case 'folderOpen':
        canvas.drawPath(
          Path()
            ..moveTo(3, 19)
            ..lineTo(3, 6)
            ..lineTo(9, 6)
            ..lineTo(11, 9)
            ..lineTo(19, 9)
            ..lineTo(19, 12.5),
          p,
        );
        canvas.drawPath(
          Path()
            ..moveTo(3, 19)
            ..lineTo(6, 12.5)
            ..lineTo(21.5, 12.5)
            ..lineTo(18.5, 19)
            ..close(),
          p,
        );
        break;
      case 'plus':
        canvas.drawCircle(const Offset(12, 12), 10, p);
        canvas.drawLine(const Offset(6, 12), const Offset(18, 12), p);
        canvas.drawLine(const Offset(12, 6), const Offset(12, 18), p);
        break;
      case 'emoji':
        canvas.drawCircle(const Offset(12, 12), 10, p);
        canvas.drawArc(const Rect.fromLTWH(6, 7, 12, 11), 0.2, 2.7, false, p);
        canvas.drawCircle(const Offset(8, 8), .6, p);
        canvas.drawCircle(const Offset(16, 8), .6, p);
        break;
      case 'stickerV':
        // Peace-sign hand: two raised fingers over a rounded palm.
        canvas.drawPath(
          Path()
            ..moveTo(8, 14)
            ..cubicTo(6.2, 9.5, 5.4, 4.6, 7.4, 4)
            ..cubicTo(9.2, 3.5, 10.2, 7.4, 11.2, 11.4),
          p,
        );
        canvas.drawPath(
          Path()
            ..moveTo(13, 11)
            ..cubicTo(14.2, 7, 16, 3.6, 17.8, 4.4)
            ..cubicTo(19.6, 5.2, 17.6, 9.7, 15.4, 14.2),
          p,
        );
        canvas.drawPath(
          Path()
            ..moveTo(8, 13.6)
            ..cubicTo(6.8, 17.2, 8.4, 21, 12, 21)
            ..cubicTo(15.6, 21, 17.2, 17.2, 15.8, 13.6)
            ..close(),
          p,
        );
        break;
      case 'qr':
        for (final r in [
          const Rect.fromLTWH(2, 2, 7, 7),
          const Rect.fromLTWH(15, 2, 7, 7),
          const Rect.fromLTWH(2, 15, 7, 7),
        ]) {
          canvas.drawRect(r, p);
        }
        canvas.drawRect(const Rect.fromLTWH(15, 15, 6, 6), p);
        break;
      // The scanner's back disc: the same chevron, drawn as heavily as the
      // reference screen draws it, where the thin header chevron disappears.
      case 'backBold':
        canvas.drawPath(
          Path()
            ..moveTo(15.2, 4.6)
            ..lineTo(7.6, 12)
            ..lineTo(15.2, 19.4),
          p
            ..strokeWidth = 2.8
            ..strokeCap = StrokeCap.square,
        );
        break;
      // A filled camera with the two circular arrows cut out of it, so the
      // preview behind shows through the arrows.
      case 'switchCamera':
        final fill = Paint()
          ..color = color
          ..style = PaintingStyle.fill;
        canvas.saveLayer(const Rect.fromLTWH(0, 0, 24, 24), Paint());
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(1.5, 7.4, 21, 13.4),
            const Radius.circular(2.6),
          ),
          fill,
        );
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(8, 4, 8, 5.5),
            const Radius.circular(1.7),
          ),
          fill,
        );
        final cut = Paint()
          ..style = PaintingStyle.fill
          ..blendMode = BlendMode.clear;
        const center = Offset(12, 14);
        const radius = 4.0;
        const half = 2.0;
        // Two arcs facing each other, each ending in an arrow head.
        canvas.drawArc(
          Rect.fromCircle(center: center, radius: radius),
          math.pi * 1.06,
          math.pi * .78,
          false,
          cut..style = PaintingStyle.stroke..strokeWidth = 2.1,
        );
        canvas.drawArc(
          Rect.fromCircle(center: center, radius: radius),
          math.pi * .06,
          math.pi * .78,
          false,
          cut,
        );
        cut.style = PaintingStyle.fill;
        for (final angle in [math.pi * 1.84, math.pi * .84]) {
          final tip = center + Offset(math.cos(angle), math.sin(angle)) * radius;
          final dir = Offset(-math.sin(angle), math.cos(angle));
          final side = Offset(-dir.dy, dir.dx) * half;
          canvas.drawPath(
            Path()
              ..moveTo(tip.dx + dir.dx * 2.2, tip.dy + dir.dy * 2.2)
              ..lineTo(tip.dx + side.dx, tip.dy + side.dy)
              ..lineTo(tip.dx - side.dx, tip.dy - side.dy)
              ..close(),
            cut,
          );
        }
        canvas.restore();
        break;
      // The solid QR glyph of the scanner's shortcut: one large finder and
      // three small ones, with the loose modules between them.
      case 'qrFilled':
        final solid = Paint()
          ..color = color
          ..style = PaintingStyle.fill;
        final ring = Paint()
          ..color = color
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.2;
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(2.1, 2.1, 9.4, 9.4),
            const Radius.circular(2.6),
          ),
          ring,
        );
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(5.6, 5.6, 2.4, 2.4),
            const Radius.circular(.8),
          ),
          solid,
        );
        for (final corner in const [
          Offset(14.9, 2.9),
          Offset(2.9, 14.9),
          Offset(14.9, 14.9),
        ]) {
          canvas.drawRRect(
            RRect.fromRectAndRadius(
              corner & const Size(6.2, 6.2),
              const Radius.circular(1.7),
            ),
            ring,
          );
          canvas.drawRRect(
            RRect.fromRectAndRadius(
              (corner + const Offset(1.9, 1.9)) & const Size(2.4, 2.4),
              const Radius.circular(.8),
            ),
            solid,
          );
        }
        canvas.drawRect(
          const Rect.fromLTWH(15.2, 11.7, 2.1, 2.1),
          solid,
        );
        canvas.drawRect(
          const Rect.fromLTWH(18.9, 11.7, 2.1, 2.1),
          solid,
        );
        canvas.drawRect(
          const Rect.fromLTWH(11.7, 15.2, 2.1, 2.1),
          solid,
        );
        canvas.drawRect(
          const Rect.fromLTWH(11.7, 18.6, 1.7, 1.7),
          solid,
        );
        break;
      // A framed photo: the reference draws the mountains solid inside an
      // outlined frame, not as an outline like the `image` glyph.
      case 'imageFilled':
        final frame = Paint()
          ..color = color
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.2;
        final box = RRect.fromRectAndRadius(
          const Rect.fromLTWH(2.4, 4.1, 19.2, 16.2),
          const Radius.circular(2.7),
        );
        canvas.drawRRect(box, frame);
        canvas.save();
        canvas.clipRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(3.5, 5.2, 17, 14),
            const Radius.circular(1.5),
          ),
        );
        canvas.drawPath(
          Path()
            ..moveTo(2.5, 19.8)
            ..lineTo(8.6, 11.3)
            ..lineTo(12.1, 15.6)
            ..lineTo(15.6, 9.3)
            ..lineTo(21.5, 19.8)
            ..close(),
          Paint()
            ..color = color
            ..style = PaintingStyle.fill,
        );
        canvas.restore();
        break;
      default:
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(4, 3, 16, 18),
            const Radius.circular(3),
          ),
          p,
        );
        canvas.drawLine(const Offset(8, 9), const Offset(16, 9), p);
        canvas.drawLine(const Offset(8, 15), const Offset(16, 15), p);
    }
  }

  @override
  bool shouldRepaint(_IconPainter old) =>
      old.name != name || old.color != color;
}
