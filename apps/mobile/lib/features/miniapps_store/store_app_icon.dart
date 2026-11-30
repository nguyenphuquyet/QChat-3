import 'package:flutter/widgets.dart';

import '../../core/design_system/components.dart';

/// The store's app tile: the network icon when there is one, a stable tinted
/// initial otherwise.
///
/// The tint is derived from the app id and name so a listing without icons stays
/// readable instead of showing the same green square for every row. Both the
/// discovery list and the detail header use this widget, so the two surfaces can
/// never disagree about an app's icon.
class StoreAppIcon extends StatelessWidget {
  const StoreAppIcon({
    super.key,
    required this.appId,
    required this.name,
    required this.iconUrl,
    this.size = 52,
  });

  final String appId;
  final String name;
  final String iconUrl;
  final double size;

  static const _tints = [
    Color(0xff07c160),
    Color(0xff168fe5),
    Color(0xfff5a33a),
    Color(0xffef6269),
    Color(0xff7970da),
    Color(0xff16b8bb),
  ];

  Color get _tint {
    var hash = 7;
    for (final unit in '$appId$name'.codeUnits) {
      hash = (hash * 31 + unit) & 0x7fffffff;
    }
    return _tints[hash % _tints.length];
  }

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(size * .25);
    final base = _tint;
    final hsl = HSLColor.fromColor(base);
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            base,
            hsl.withLightness((hsl.lightness - .09).clamp(0.0, 1.0)).toColor(),
          ],
        ),
        borderRadius: radius,
      ),
      child: Text(
        name.isEmpty ? '?' : name.characters.first.toUpperCase(),
        style: TextStyle(
          fontSize: size * .4,
          height: 1,
          fontWeight: FontWeight.w600,
          color: QChatColors.white,
        ),
      ),
    );
    if (iconUrl.isEmpty) return fallback;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: radius,
        border: Border.all(
          color: ink(context).withValues(alpha: .06),
          width: .5,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: Image.network(
        iconUrl,
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) => fallback,
      ),
    );
  }
}
