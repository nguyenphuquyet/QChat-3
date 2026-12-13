import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' show ImageFilter;

import 'package:flutter/cupertino.dart';

import '../localization/strings.dart';
import '../media/qchat_media.dart';
import '../theme/qchat_colors.dart';
import '../theme/qchat_theme.dart';
import '../window/qchat_window_service.dart';
import 'qchat_icons.dart';

// ---------------------------------------------------------------------------
// Hover / press primitives
// ---------------------------------------------------------------------------

class QChatPressable extends StatefulWidget {
  const QChatPressable({
    super.key,
    required this.child,
    this.onTap,
    this.onDoubleTap,
    this.onSecondaryTap,
    this.onLongPress,
    this.selected = false,
    this.selectedColor,
    this.hoverColor,
    this.padding = EdgeInsets.zero,
    this.borderRadius = BorderRadius.zero,
    this.cursor,
    this.behavior = HitTestBehavior.opaque,
  });

  final Widget child;
  final VoidCallback? onTap;
  final VoidCallback? onDoubleTap;
  final VoidCallback? onSecondaryTap;
  final VoidCallback? onLongPress;
  final bool selected;
  final Color? selectedColor;
  final Color? hoverColor;
  final EdgeInsetsGeometry padding;
  final BorderRadius borderRadius;
  final MouseCursor? cursor;
  final HitTestBehavior behavior;

  @override
  State<QChatPressable> createState() => _QChatPressableState();
}

class _QChatPressableState extends State<QChatPressable> {
  bool _hover = false;

  bool get _interactive =>
      widget.onTap != null ||
      widget.onDoubleTap != null ||
      widget.onSecondaryTap != null ||
      widget.onLongPress != null;

  @override
  Widget build(BuildContext context) {
    // A row that cannot be clicked must not react to the pointer at all.
    final interactive = _interactive;
    final hover = widget.hoverColor ?? qchatHover(context);
    final background = widget.selected
        ? (widget.selectedColor ?? QChatColors.green)
        : _hover && interactive
        ? hover
        : hover.withValues(alpha: 0);
    return MouseRegion(
      cursor: interactive
          ? (widget.cursor ?? SystemMouseCursors.click)
          : SystemMouseCursors.basic,
      onEnter: interactive ? (_) => setState(() => _hover = true) : null,
      onExit: interactive ? (_) => setState(() => _hover = false) : null,
      child: GestureDetector(
        behavior: widget.behavior,
        onTap: widget.onTap,
        onDoubleTap: widget.onDoubleTap,
        onSecondaryTap: widget.onSecondaryTap,
        onLongPress: widget.onLongPress,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 90),
          curve: Curves.easeOut,
          padding: widget.padding,
          decoration: BoxDecoration(
            color: background,
            borderRadius: widget.borderRadius,
          ),
          child: widget.child,
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Tooltip
// ---------------------------------------------------------------------------

class QChatTooltip extends StatefulWidget {
  const QChatTooltip({
    super.key,
    required this.message,
    required this.child,
    this.offset = const Offset(10, 0),
    this.placement = TooltipPlacement.right,
    this.enabled = true,
  });

  final String message;
  final Widget child;
  final Offset offset;
  final TooltipPlacement placement;
  final bool enabled;

  @override
  State<QChatTooltip> createState() => _QChatTooltipState();
}

enum TooltipPlacement { right, bottom, top, left }

class _QChatTooltipState extends State<QChatTooltip> {
  final _anchor = GlobalKey();
  OverlayEntry? _entry;
  Timer? _timer;

  void _show() {
    if (!widget.enabled || _entry != null) return;
    _timer?.cancel();
    _timer = Timer(const Duration(milliseconds: 380), () {
      if (!mounted) return;
      final box = _anchor.currentContext?.findRenderObject() as RenderBox?;
      if (box == null) return;
      final origin = box.localToGlobal(Offset.zero);
      final overlay = Overlay.of(context, rootOverlay: true);
      final size = box.size;
      final left = switch (widget.placement) {
        TooltipPlacement.right => origin.dx + size.width + widget.offset.dx,
        TooltipPlacement.left =>
          origin.dx - widget.offset.dx - _tooltipWidth - 8,
        _ => origin.dx,
      };
      final top = switch (widget.placement) {
        TooltipPlacement.bottom => origin.dy + size.height + widget.offset.dy,
        TooltipPlacement.top => origin.dy - 32 + widget.offset.dy,
        _ => origin.dy + (size.height - 28) / 2 + widget.offset.dy,
      };
      _entry = OverlayEntry(
        builder: (_) => Positioned(
          left: left,
          top: top,
          child: IgnorePointer(child: _TooltipBubble(text: widget.message)),
        ),
      );
      overlay.insert(_entry!);
    });
  }

  double get _tooltipWidth {
    final length = widget.message.length;
    return (length * 8.5 + 20).clamp(56, 320).toDouble();
  }

  void _hide() {
    _timer?.cancel();
    _entry?.remove();
    _entry = null;
  }

  @override
  void dispose() {
    _hide();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MouseRegion(
    onEnter: (_) => _show(),
    onExit: (_) => _hide(),
    child: KeyedSubtree(key: _anchor, child: widget.child),
  );
}

class _TooltipBubble extends StatelessWidget {
  const _TooltipBubble({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
    decoration: BoxDecoration(
      color: qchatDark(context)
          ? const Color(0xff3a3a3a)
          : const Color(0xf2282828),
      borderRadius: BorderRadius.circular(5),
      boxShadow: const [
        BoxShadow(
          color: QChatColors.black26,
          blurRadius: 10,
          offset: Offset(0, 3),
        ),
      ],
    ),
    child: Text(
      text,
      style: const TextStyle(
        color: QChatColors.white,
        fontSize: 12,
        height: 1.2,
      ),
    ),
  );
}

// ---------------------------------------------------------------------------
// Buttons and icon buttons
// ---------------------------------------------------------------------------

class QChatIconButton extends StatefulWidget {
  const QChatIconButton({
    super.key,
    required this.icon,
    this.onTap,
    this.size = 32,
    this.iconSize = 19,
    this.color,
    this.hoverColor,
    this.tooltip,
    this.badge,
  });

  final String icon;
  final VoidCallback? onTap;
  final double size;
  final double iconSize;
  final Color? color;
  final Color? hoverColor;
  final String? tooltip;
  final Widget? badge;

  @override
  State<QChatIconButton> createState() => _QChatIconButtonState();
}

class _QChatIconButtonState extends State<QChatIconButton> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final enabled = widget.onTap != null;
    final hover = widget.hoverColor ?? qchatHover(context);
    final content = Stack(
      clipBehavior: Clip.none,
      children: [
        MouseRegion(
          cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
          onEnter: enabled ? (_) => setState(() => _hover = true) : null,
          onExit: enabled ? (_) => setState(() => _hover = false) : null,
          child: GestureDetector(
            onTap: widget.onTap,
            behavior: HitTestBehavior.opaque,
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 90),
              width: widget.size,
              height: widget.size,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: _hover && enabled ? hover : hover.withValues(alpha: 0),
              ),
              child: Center(
                child: QChatIcon(
                  widget.icon,
                  size: widget.iconSize,
                  color: widget.color ?? qchatSecondary(context),
                ),
              ),
            ),
          ),
        ),
        if (widget.badge != null)
          Positioned(right: 1, top: 1, child: widget.badge!),
      ],
    );
    final tooltip = widget.tooltip;
    return tooltip == null
        ? content
        : QChatTooltip(message: tooltip, child: content);
  }
}

class QChatButton extends StatefulWidget {
  const QChatButton({
    super.key,
    required this.text,
    this.onTap,
    this.primary = false,
    this.danger = false,
    this.link = false,
    this.width,
    this.height = 32,
    this.padding = const EdgeInsets.symmetric(horizontal: 16),
    this.enabled = true,
  });

  final String text;
  final VoidCallback? onTap;
  final bool primary;
  final bool danger;
  final bool link;
  final double? width;
  final double height;
  final EdgeInsetsGeometry padding;
  final bool enabled;

  @override
  State<QChatButton> createState() => _QChatButtonState();
}

class _QChatButtonState extends State<QChatButton> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    if (widget.link) {
      return QtLinkText(
        text: widget.text,
        onTap: widget.onTap,
        color: widget.danger ? QChatColors.red : QChatColors.blue,
      );
    }
    final Color background;
    final Color foreground;
    if (!widget.enabled) {
      background = qchatFill(context);
      foreground = qchatMuted(context);
    } else if (widget.primary) {
      background = widget.danger
          ? (_hover ? const Color(0xffe04646) : QChatColors.red)
          : (_hover ? QChatColors.greenDark : QChatColors.green);
      foreground = QChatColors.white;
    } else {
      background = _hover ? qchatHover(context) : qchatFill(context);
      foreground = widget.danger ? QChatColors.red : qchatInk(context);
    }
    return MouseRegion(
      cursor: widget.onTap == null
          ? SystemMouseCursors.basic
          : SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: widget.enabled ? widget.onTap : null,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 100),
          width: widget.width,
          height: widget.height,
          padding: widget.padding,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: background,
            borderRadius: BorderRadius.circular(5),
          ),
          child: Text(
            widget.text,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: foreground,
              fontSize: 13,
              fontWeight: FontWeight.w500,
            ),
          ),
        ),
      ),
    );
  }
}

class QtLinkText extends StatefulWidget {
  const QtLinkText({
    super.key,
    required this.text,
    this.onTap,
    this.color = QChatColors.blue,
    this.fontSize = 13,
  });

  final String text;
  final VoidCallback? onTap;
  final Color color;
  final double fontSize;

  @override
  State<QtLinkText> createState() => _QtLinkTextState();
}

class _QtLinkTextState extends State<QtLinkText> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final enabled = widget.onTap != null;
    return MouseRegion(
      cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
      onEnter: enabled ? (_) => setState(() => _hover = true) : null,
      onExit: enabled ? (_) => setState(() => _hover = false) : null,
      child: GestureDetector(
        onTap: widget.onTap,
        child: Text(
          widget.text,
          style: TextStyle(
            color: enabled && _hover
                ? widget.color.withValues(alpha: .75)
                : widget.color,
            fontSize: widget.fontSize,
            decoration: TextDecoration.none,
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Switch / slider / checkbox
// ---------------------------------------------------------------------------

class QChatSwitch extends StatelessWidget {
  const QChatSwitch({
    super.key,
    required this.value,
    this.onChanged,
    this.width = 34,
    this.height = 20,
  });

  final bool value;
  final ValueChanged<bool>? onChanged;
  final double width;
  final double height;

  @override
  Widget build(BuildContext context) {
    final enabled = onChanged != null;
    return MouseRegion(
      cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
      child: GestureDetector(
        onTap: enabled ? () => onChanged!(!value) : null,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 140),
          curve: Curves.easeOut,
          width: width,
          height: height,
          padding: const EdgeInsets.all(2),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(height / 2),
            color: value
                ? (enabled
                      ? QChatColors.green
                      : QChatColors.green.withValues(alpha: .45))
                : (qchatDark(context)
                      ? const Color(0xff4a4a4a)
                      : const Color(0xffd6d6d6)),
          ),
          child: AnimatedAlign(
            duration: const Duration(milliseconds: 140),
            curve: Curves.easeOut,
            alignment: value ? Alignment.centerRight : Alignment.centerLeft,
            child: Container(
              width: height - 4,
              height: height - 4,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                color: QChatColors.white,
                boxShadow: [
                  BoxShadow(
                    color: QChatColors.black26,
                    blurRadius: 2,
                    offset: Offset(0, 1),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Round green tick used by pickers and multi-select lists.
class QChatCheckmark extends StatelessWidget {
  const QChatCheckmark({super.key, required this.selected, this.size = 18});

  final bool selected;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      color: selected ? QChatColors.green : QChatColors.transparent,
      border: Border.all(
        color: selected ? QChatColors.green : qchatLine(context),
        width: selected ? 1.6 : .8,
      ),
    ),
    child: selected
        ? Center(
            child: QChatIcon(
              'check',
              size: size * .62,
              color: QChatColors.white,
            ),
          )
        : null,
  );
}

class QChatSlider extends StatelessWidget {
  const QChatSlider({
    super.key,
    required this.value,
    this.onChanged,
    this.divisions = 6,
    this.showTicks = true,
    this.width = double.infinity,
  });

  final double value;
  final ValueChanged<double>? onChanged;
  final int divisions;
  final bool showTicks;
  final double width;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: width,
      height: 22,
      child: LayoutBuilder(
        builder: (context, constraints) {
          final trackWidth = math.max(1.0, constraints.maxWidth - 16);
          void update(Offset local) {
            if (onChanged == null) return;
            final ratio = ((local.dx - 8) / trackWidth).clamp(0.0, 1.0);
            final stepped = divisions <= 0
                ? ratio
                : (ratio * divisions).round() / divisions;
            onChanged!(stepped);
          }

          return GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (d) => update(d.localPosition),
            onHorizontalDragStart: (d) => update(d.localPosition),
            onHorizontalDragUpdate: (d) => update(d.localPosition),
            child: CustomPaint(
              painter: _SliderPainter(
                value: value,
                trackColor: qchatDark(context)
                    ? const Color(0xff4a4a4a)
                    : const Color(0xffe2e2e2),
                activeColor: QChatColors.green,
                divisions: divisions,
                showTicks: showTicks,
                thumbBorder: qchatDark(context)
                    ? const Color(0xff1f1f1f)
                    : QChatColors.white,
              ),
            ),
          );
        },
      ),
    );
  }
}

class _SliderPainter extends CustomPainter {
  const _SliderPainter({
    required this.value,
    required this.trackColor,
    required this.activeColor,
    required this.divisions,
    required this.showTicks,
    required this.thumbBorder,
  });

  final double value;
  final Color trackColor;
  final Color activeColor;
  final int divisions;
  final bool showTicks;
  final Color thumbBorder;

  @override
  void paint(Canvas canvas, Size size) {
    const left = 8.0;
    final right = size.width - 8;
    final y = size.height / 2;
    final track = Paint()
      ..color = trackColor
      ..strokeWidth = 4
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(Offset(left, y), Offset(right, y), track);
    final x = left + (right - left) * value.clamp(0.0, 1.0);
    canvas.drawLine(
      Offset(left, y),
      Offset(x, y),
      Paint()
        ..color = activeColor
        ..strokeWidth = 4
        ..strokeCap = StrokeCap.round,
    );
    if (showTicks && divisions > 1) {
      for (var i = 0; i <= divisions; i++) {
        final tx = left + (right - left) * i / divisions;
        final tick = Paint()
          ..color = tx <= x ? activeColor : trackColor
          ..strokeWidth = 1.5;
        canvas.drawLine(Offset(tx, y - 7), Offset(tx, y + 7), tick);
      }
    }
    final thumbPaint = Paint()
      ..color = thumbBorder
      ..style = PaintingStyle.fill;
    canvas.drawCircle(Offset(x, y), 9, thumbPaint);
    canvas.drawCircle(
      Offset(x, y),
      7,
      Paint()
        ..color = activeColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2,
    );
  }

  @override
  bool shouldRepaint(_SliderPainter oldDelegate) =>
      oldDelegate.value != value || oldDelegate.trackColor != trackColor;
}

// ---------------------------------------------------------------------------
// Popup menu / dropdown
// ---------------------------------------------------------------------------

class QChatMenuItem<T> {
  const QChatMenuItem({
    required this.label,
    required this.value,
    this.icon,
    this.trailing,
    this.danger = false,
    this.enabled = true,
  });

  final String label;
  final T value;
  final String? icon;
  final Widget? trailing;
  final bool danger;
  final bool enabled;
}

Future<T?> showQChatMenu<T>(
  BuildContext context, {
  required GlobalKey anchorKey,
  required List<QChatMenuItem<T>> items,
  double width = 208,
  double itemHeight = 38,
  bool alignRight = false,
}) {
  final box = anchorKey.currentContext?.findRenderObject() as RenderBox?;
  if (box == null) return Future<T?>.value();
  final origin = box.localToGlobal(Offset.zero);
  final screen = MediaQuery.sizeOf(context);
  var left = alignRight ? origin.dx + box.size.width - width : origin.dx;
  var top = origin.dy + box.size.height + 2;
  left = left.clamp(8.0, screen.width - width - 8);
  final height = items.length * itemHeight + 12;
  if (top + height > screen.height - 8) {
    top = origin.dy - height - 2;
  }
  return _showPopup<T>(
    context,
    left: left,
    top: top,
    width: width,
    itemHeight: itemHeight,
    items: items,
  );
}

Future<T?> showQChatMenuAt<T>(
  BuildContext context, {
  required Offset position,
  required List<QChatMenuItem<T>> items,
  double width = 208,
  double itemHeight = 38,
}) {
  final screen = MediaQuery.sizeOf(context);
  var left = position.dx;
  var top = position.dy;
  final height = items.length * itemHeight + 12;
  left = left.clamp(8.0, screen.width - width - 8);
  if (top + height > screen.height - 8) {
    top = position.dy - height;
  }
  return _showPopup<T>(
    context,
    left: left,
    top: top,
    width: width,
    itemHeight: itemHeight,
    items: items,
  );
}

Future<T?> _showPopup<T>(
  BuildContext context, {
  required double left,
  required double top,
  required double width,
  required double itemHeight,
  required List<QChatMenuItem<T>> items,
}) {
  final completer = Completer<T?>();
  final overlay = Overlay.of(context, rootOverlay: true);
  late OverlayEntry entry;
  void close([T? value]) {
    if (!completer.isCompleted) completer.complete(value);
    entry.remove();
  }

  entry = OverlayEntry(
    builder: (_) => Stack(
      children: [
        Positioned.fill(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => close(),
            onSecondaryTap: () => close(),
            child: const ColoredBox(color: QChatColors.transparent),
          ),
        ),
        Positioned(
          left: left,
          top: top,
          width: width,
          child: _PopupPanel<T>(
            items: items,
            itemHeight: itemHeight,
            onSelected: close,
          ),
        ),
      ],
    ),
  );
  overlay.insert(entry);
  return completer.future;
}

class _PopupPanel<T> extends StatefulWidget {
  const _PopupPanel({
    required this.items,
    required this.itemHeight,
    required this.onSelected,
  });

  final List<QChatMenuItem<T>> items;
  final double itemHeight;
  final ValueChanged<T?> onSelected;

  @override
  State<_PopupPanel<T>> createState() => _PopupPanelState<T>();
}

class _PopupPanelState<T> extends State<_PopupPanel<T>> {
  int? _hover;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(vertical: 6),
    decoration: BoxDecoration(
      color: qchatSurface(context),
      borderRadius: BorderRadius.circular(7),
      border: Border.all(color: qchatLine(context), width: .5),
      boxShadow: const [
        BoxShadow(
          color: QChatColors.black26,
          blurRadius: 18,
          offset: Offset(0, 6),
        ),
      ],
    ),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (var i = 0; i < widget.items.length; i++)
          _PopupItem(
            item: widget.items[i],
            height: widget.itemHeight,
            hovered: _hover == i,
            onEnter: () => setState(() => _hover = i),
            onExit: () => setState(() => _hover = null),
            onTap: widget.items[i].enabled
                ? () => widget.onSelected(widget.items[i].value)
                : null,
          ),
      ],
    ),
  );
}

class _PopupItem<T> extends StatelessWidget {
  const _PopupItem({
    required this.item,
    required this.height,
    required this.hovered,
    required this.onEnter,
    required this.onExit,
    required this.onTap,
  });

  final QChatMenuItem<T> item;
  final double height;
  final bool hovered;
  final VoidCallback onEnter;
  final VoidCallback onExit;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final color = !item.enabled
        ? qchatMuted(context)
        : item.danger
        ? QChatColors.red
        : qchatInk(context);
    return MouseRegion(
      cursor: onTap == null
          ? SystemMouseCursors.basic
          : SystemMouseCursors.click,
      onEnter: (_) => onEnter(),
      onExit: (_) => onExit(),
      child: GestureDetector(
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: Container(
          height: height,
          padding: const EdgeInsets.symmetric(horizontal: 14),
          color: hovered ? qchatHover(context) : QChatColors.transparent,
          child: Row(
            children: [
              if (item.icon != null) ...[
                QChatIcon(item.icon!, size: 16, color: color),
                const SizedBox(width: 10),
              ],
              Expanded(
                child: Text(
                  item.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: color, fontSize: 13),
                ),
              ),
              if (item.trailing != null) item.trailing!,
            ],
          ),
        ),
      ),
    );
  }
}

class QChatDropdown<T> extends StatefulWidget {
  const QChatDropdown({
    super.key,
    required this.value,
    required this.items,
    this.onChanged,
    this.width = 136,
    this.height = 30,
    this.border = true,
  });

  final T value;
  final List<QChatMenuItem<T>> items;
  final ValueChanged<T>? onChanged;
  final double width;
  final double height;
  final bool border;

  @override
  State<QChatDropdown<T>> createState() => _QChatDropdownState<T>();
}

class _QChatDropdownState<T> extends State<QChatDropdown<T>> {
  final _anchor = GlobalKey();
  bool _hover = false;

  String get _label {
    for (final item in widget.items) {
      if (item.value == widget.value) return item.label;
    }
    return '';
  }

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        key: _anchor,
        onTap: widget.onChanged == null
            ? null
            : () async {
                final value = await showQChatMenu<T>(
                  context,
                  anchorKey: _anchor,
                  items: widget.items,
                  width: math.max(widget.width, 136),
                  alignRight: true,
                );
                if (value != null) widget.onChanged!(value);
              },
        child: Container(
          width: widget.width,
          height: widget.height,
          padding: const EdgeInsets.only(left: 10, right: 7),
          decoration: BoxDecoration(
            color: _hover ? qchatHover(context) : qchatFill(context),
            borderRadius: BorderRadius.circular(5),
            border: widget.border
                ? Border.all(color: qchatLine(context), width: .5)
                : null,
          ),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  _label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: qchatInk(context), fontSize: 13),
                ),
              ),
              const SizedBox(width: 4),
              Container(
                width: 16,
                height: 16,
                decoration: const BoxDecoration(
                  color: QChatColors.green,
                  shape: BoxShape.circle,
                ),
                child: const Center(
                  child: QChatIcon(
                    'chevronDown',
                    size: 10,
                    color: QChatColors.white,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Avatar / badges
// ---------------------------------------------------------------------------

class QChatAvatar extends StatelessWidget {
  const QChatAvatar({
    super.key,
    required this.size,
    this.asset,
    this.mediaId = '',
    this.label = '',
    this.color = QChatColors.green,
    this.radius,
    this.border,
  });

  final double size;
  final String? asset;

  /// Server media id of the avatar. Wins over [asset] when it is not empty; the
  /// bytes come from the window's [QChatMediaScope].
  final String mediaId;
  final String label;
  final Color color;
  final double? radius;
  final Color? border;

  /// The first character of [value]. Works for CJK names because a rune is a
  /// full code point, unlike `substring(0, 1)` which can split a surrogate pair.
  static String initialOf(String value) {
    final runes = value.trim().runes;
    if (runes.isEmpty) return '?';
    return String.fromCharCode(runes.first).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final r = radius ?? size * .14;
    final image = asset;
    final fallback = _fallback(context);
    final Widget content;
    if (mediaId.isNotEmpty) {
      content = QChatMediaImage(
        id: mediaId,
        placeholder: fallback,
        error: fallback,
      );
    } else if (image != null && image.isNotEmpty) {
      content = Image.asset(
        image,
        width: size,
        height: size,
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) => fallback,
      );
    } else {
      content = fallback;
    }
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(r),
        border: border == null ? null : Border.all(color: border!, width: 1),
      ),
      child: ClipRRect(borderRadius: BorderRadius.circular(r), child: content),
    );
  }

  /// Flat tinted square with the name's first character, the way WeChat shows
  /// an account before it has a photo. The tint is derived from the name so
  /// different chats stay distinguishable without looking like a gradient.
  Widget _fallback(BuildContext context) {
    final dark = qchatDark(context);
    final tint = _tintFor(label, color);
    final ink = dark
        ? Color.lerp(tint, QChatColors.white, .42)!
        : Color.lerp(tint, QChatColors.black, .18)!;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tint.withValues(alpha: dark ? .34 : .20),
      ),
      child: Center(
        child: Text(
          initialOf(label),
          style: TextStyle(
            color: ink,
            fontSize: size * .42,
            fontWeight: FontWeight.w600,
            height: 1,
          ),
        ),
      ),
    );
  }

  static const _tints = [
    QChatColors.green,
    Color(0xff4f8ef7),
    Color(0xffc48a2b),
    Color(0xff8b6ad1),
    Color(0xff3aa0a8),
    Color(0xffc25b8c),
  ];

  static Color _tintFor(String value, Color fallback) {
    if (value.trim().isEmpty) return fallback;
    var hash = 0;
    for (final unit in value.codeUnits) {
      hash = (hash * 31 + unit) & 0x7fffffff;
    }
    return _tints[hash % _tints.length];
  }
}

class QChatUnreadBadge extends StatelessWidget {
  const QChatUnreadBadge({super.key, this.count = 0, this.dot = false});

  final int count;
  final bool dot;

  @override
  Widget build(BuildContext context) {
    if (dot) {
      return Container(
        width: 9,
        height: 9,
        decoration: BoxDecoration(
          color: QChatColors.red,
          shape: BoxShape.circle,
          border: Border.all(color: QChatColors.white, width: 1.5),
        ),
      );
    }
    return Container(
      constraints: const BoxConstraints(minWidth: 17),
      height: 17,
      padding: const EdgeInsets.symmetric(horizontal: 4),
      decoration: BoxDecoration(
        color: QChatColors.red,
        borderRadius: BorderRadius.circular(9),
      ),
      child: Center(
        child: Text(
          count > 99 ? '99+' : '$count',
          style: const TextStyle(
            color: QChatColors.white,
            fontSize: 10,
            height: 1,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Search field
// ---------------------------------------------------------------------------

class QChatSearchField extends StatefulWidget {
  const QChatSearchField({
    super.key,
    required this.controller,
    this.hint = 'Search',
    this.onChanged,
    this.onSubmitted,
    this.height = 32,
    this.autofocus = false,
    this.showClear = true,
    this.fill,
  });

  final TextEditingController controller;
  final String hint;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final double height;
  final bool autofocus;
  final bool showClear;
  final Color? fill;

  @override
  State<QChatSearchField> createState() => _QChatSearchFieldState();
}

class _QChatSearchFieldState extends State<QChatSearchField> {
  late final FocusNode _focus = FocusNode()..addListener(_onFocus);

  void _onFocus() => setState(() {});

  @override
  void dispose() {
    _focus
      ..removeListener(_onFocus)
      ..dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final focused = _focus.hasFocus;
    return SizedBox(
      height: widget.height,
      child: Container(
        decoration: BoxDecoration(
          color: widget.fill ?? qchatFill(context).withValues(alpha: .78),
          borderRadius: BorderRadius.circular(6),
          border: Border.all(
            color: focused
                ? QChatColors.green.withValues(alpha: .55)
                : qchatLine(context).withValues(alpha: .75),
            width: .7,
          ),
        ),
        child: Row(
          children: [
            const SizedBox(width: 9),
            QChatIcon('search', size: 15, color: qchatMuted(context)),
            const SizedBox(width: 6),
            Expanded(
              child: CupertinoTextField(
                controller: widget.controller,
                focusNode: _focus,
                autofocus: widget.autofocus,
                onChanged: widget.onChanged,
                onSubmitted: widget.onSubmitted,
                padding: const EdgeInsets.symmetric(vertical: 7),
                placeholder: tr(context, widget.hint),
                placeholderStyle: TextStyle(
                  color: qchatMuted(context),
                  fontSize: 13,
                ),
                style: TextStyle(color: qchatInk(context), fontSize: 13),
                cursorColor: QChatColors.green,
                decoration: null,
              ),
            ),
            if (widget.showClear)
              ValueListenableBuilder<TextEditingValue>(
                valueListenable: widget.controller,
                builder: (context, value, _) => value.text.isEmpty
                    ? const SizedBox(width: 8)
                    : QChatIconButton(
                        icon: 'close',
                        size: 22,
                        iconSize: 12,
                        tooltip: tr(context, 'Clear'),
                        onTap: () {
                          widget.controller.clear();
                          widget.onChanged?.call('');
                        },
                      ),
              ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Glass / surfaces / dividers
// ---------------------------------------------------------------------------

class QChatGlassPanel extends StatelessWidget {
  const QChatGlassPanel({
    super.key,
    required this.child,
    required this.color,
    this.sigma = 22,
    this.borderRadius,
    this.border,
  });

  final Widget child;
  final Color color;
  final double sigma;
  final BorderRadius? borderRadius;
  final BoxBorder? border;

  @override
  Widget build(BuildContext context) {
    final panel = BackdropFilter(
      filter: ImageFilter.blur(sigmaX: sigma, sigmaY: sigma),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: color,
          borderRadius: borderRadius,
          border: border,
        ),
        child: child,
      ),
    );
    return borderRadius == null
        ? panel
        : ClipRRect(borderRadius: borderRadius!, child: panel);
  }
}

class QChatDivider extends StatelessWidget {
  const QChatDivider({
    super.key,
    this.indent = 0,
    this.endIndent = 0,
    this.color,
    this.height = 1,
  });

  final double indent;
  final double endIndent;
  final Color? color;
  final double height;

  @override
  Widget build(BuildContext context) => Container(
    height: height,
    margin: EdgeInsets.only(left: indent, right: endIndent),
    color: color ?? qchatLine(context).withValues(alpha: .75),
  );
}

class QChatSpinner extends StatefulWidget {
  const QChatSpinner({
    super.key,
    this.size = 18,
    this.color = QChatColors.green,
  });

  final double size;
  final Color color;

  @override
  State<QChatSpinner> createState() => _QChatSpinnerState();
}

class _QChatSpinnerState extends State<QChatSpinner>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 850),
  )..repeat();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => RotationTransition(
    turns: _controller,
    child: CustomPaint(
      size: Size.square(widget.size),
      painter: _SpinnerPainter(widget.color),
    ),
  );
}

class _SpinnerPainter extends CustomPainter {
  const _SpinnerPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Rect.fromLTWH(1.5, 1.5, size.width - 3, size.height - 3);
    final base = Paint()
      ..color = color.withValues(alpha: .18)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2;
    canvas.drawArc(rect, 0, math.pi * 2, false, base);
    canvas.drawArc(
      rect,
      -math.pi / 2,
      math.pi * 1.25,
      false,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeWidth = 2,
    );
  }

  @override
  bool shouldRepaint(_SpinnerPainter oldDelegate) => oldDelegate.color != color;
}

// ---------------------------------------------------------------------------
// Dialog / toast
// ---------------------------------------------------------------------------

class QChatDialogAction<T> {
  const QChatDialogAction({
    required this.label,
    required this.value,
    this.primary = false,
    this.danger = false,
  });
  final String label;
  final T value;
  final bool primary;
  final bool danger;
}

Future<T?> showQChatDialog<T>(
  BuildContext context, {
  required String title,
  String? message,
  Widget? content,
  List<QChatDialogAction<T>> actions = const [],
  double width = 340,
}) {
  return showGeneralDialog<T>(
    context: context,
    barrierDismissible: true,
    barrierLabel: '',
    barrierColor: QChatColors.black38,
    transitionDuration: const Duration(milliseconds: 130),
    pageBuilder: (context, animation, secondary) => const SizedBox.shrink(),
    transitionBuilder: (context, animation, secondary, child) {
      final curved = CurvedAnimation(
        parent: animation,
        curve: Curves.easeOut,
        reverseCurve: Curves.easeIn,
      );
      return FadeTransition(
        opacity: curved,
        child: Center(
          child: ScaleTransition(
            scale: Tween(begin: .97, end: 1.0).animate(curved),
            child: _DialogPanel<T>(
              title: title,
              message: message,
              content: content,
              actions: actions,
              width: width,
            ),
          ),
        ),
      );
    },
  );
}

Future<bool> showQChatConfirm(
  BuildContext context, {
  required String title,
  String? message,
  String? confirmLabel,
  String? cancelLabel,
  bool danger = false,
}) async {
  final result = await showQChatDialog<bool>(
    context,
    title: title,
    message: message,
    actions: [
      QChatDialogAction(
        label: cancelLabel ?? tr(context, 'Cancel'),
        value: false,
      ),
      QChatDialogAction(
        label: confirmLabel ?? tr(context, 'OK'),
        value: true,
        primary: true,
        danger: danger,
      ),
    ],
  );
  return result == true;
}

class _DialogPanel<T> extends StatelessWidget {
  const _DialogPanel({
    required this.title,
    required this.message,
    required this.content,
    required this.actions,
    required this.width,
  });

  final String title;
  final String? message;
  final Widget? content;
  final List<QChatDialogAction<T>> actions;
  final double width;

  @override
  Widget build(BuildContext context) => Container(
    width: width,
    padding: const EdgeInsets.fromLTRB(24, 22, 24, 18),
    decoration: BoxDecoration(
      color: qchatSurface(context),
      borderRadius: BorderRadius.circular(8),
      boxShadow: const [
        BoxShadow(
          color: QChatColors.black38,
          blurRadius: 32,
          offset: Offset(0, 12),
        ),
      ],
    ),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          title,
          textAlign: TextAlign.center,
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 16,
            fontWeight: FontWeight.w600,
          ),
        ),
        if (message != null) ...[
          const SizedBox(height: 10),
          Text(
            message!,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: qchatSecondary(context),
              fontSize: 13,
              height: 1.5,
            ),
          ),
        ],
        if (content != null) ...[const SizedBox(height: 14), content!],
        if (actions.isNotEmpty) ...[
          const SizedBox(height: 20),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              for (var i = 0; i < actions.length; i++) ...[
                if (i > 0) const SizedBox(width: 10),
                QChatButton(
                  text: actions[i].label,
                  primary: actions[i].primary,
                  danger: actions[i].danger,
                  onTap: () => Navigator.of(context).pop(actions[i].value),
                ),
              ],
            ],
          ),
        ] else ...[
          const SizedBox(height: 18),
          Align(
            alignment: Alignment.centerRight,
            child: QChatButton(
              text: tr(context, 'OK'),
              primary: true,
              onTap: () => Navigator.of(context).pop(),
            ),
          ),
        ],
      ],
    ),
  );
}

void showQChatToast(BuildContext context, String message) {
  final overlay = Overlay.of(context, rootOverlay: true);
  late OverlayEntry entry;
  entry = OverlayEntry(
    builder: (_) => Positioned(
      left: 0,
      right: 0,
      bottom: 56,
      child: IgnorePointer(
        child: Center(
          child: Container(
            constraints: const BoxConstraints(maxWidth: 420),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            decoration: BoxDecoration(
              color: const Color(0xee2b2b2b),
              borderRadius: BorderRadius.circular(6),
              boxShadow: const [
                BoxShadow(
                  color: QChatColors.black38,
                  blurRadius: 16,
                  offset: Offset(0, 5),
                ),
              ],
            ),
            child: Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(color: QChatColors.white, fontSize: 13),
            ),
          ),
        ),
      ),
    ),
  );
  overlay.insert(entry);
  Timer(const Duration(milliseconds: 2200), () {
    if (entry.mounted) entry.remove();
  });
}

// ---------------------------------------------------------------------------
// Window chrome
// ---------------------------------------------------------------------------

class QChatTitleBar extends StatefulWidget {
  const QChatTitleBar({
    super.key,
    this.showPin = true,
    this.showMinMax = true,
    this.height = 36,
    this.trailing,
  });

  final bool showPin;
  final bool showMinMax;
  final double height;
  final Widget? trailing;

  @override
  State<QChatTitleBar> createState() => _QChatTitleBarState();
}

class _QChatTitleBarState extends State<QChatTitleBar> {
  bool _pinned = false;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: widget.height,
    child: Row(
      children: [
        Expanded(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onPanStart: (_) => QChatWindowService.instance.startDragging(),
            onDoubleTap: () => QChatWindowService.instance.toggleMaximize(),
            child: const SizedBox.expand(),
          ),
        ),
        if (widget.trailing != null) widget.trailing!,
        if (widget.showPin)
          QChatTooltip(
            message: _pinned ? tr(context, 'Unpin') : tr(context, 'Pin on top'),
            child: _CaptionButton(
              type: _CaptionType.pin,
              active: _pinned,
              onTap: () async {
                setState(() => _pinned = !_pinned);
                await QChatWindowService.instance.setAlwaysOnTop(_pinned);
              },
            ),
          ),
        if (widget.showMinMax) ...[
          _CaptionButton(
            type: _CaptionType.minimize,
            onTap: QChatWindowService.instance.minimize,
          ),
          _CaptionButton(
            type: _CaptionType.maximize,
            onTap: QChatWindowService.instance.toggleMaximize,
          ),
        ],
        _CaptionButton(
          type: _CaptionType.close,
          onTap: () => QChatWindowService.instance.close(),
        ),
      ],
    ),
  );
}

enum _CaptionType { minimize, maximize, close, pin }

class _CaptionButton extends StatefulWidget {
  const _CaptionButton({
    required this.type,
    required this.onTap,
    this.active = false,
  });

  final _CaptionType type;
  final VoidCallback onTap;
  final bool active;

  @override
  State<_CaptionButton> createState() => _CaptionButtonState();
}

class _CaptionButtonState extends State<_CaptionButton> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final close = widget.type == _CaptionType.close;
    final pin = widget.type == _CaptionType.pin;
    final width = pin ? 32.0 : 46.0;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: widget.onTap,
        behavior: HitTestBehavior.opaque,
        child: Container(
          width: width,
          height: 36,
          color: _hover
              ? (close ? const Color(0xffe81123) : qchatHover(context))
              : QChatColors.transparent,
          child: Center(
            child: CustomPaint(
              size: Size.square(pin ? 16 : 12),
              painter: _CaptionPainter(
                type: widget.type,
                color: close && _hover
                    ? QChatColors.white
                    : widget.active
                    ? QChatColors.green
                    : qchatSecondary(context),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _CaptionPainter extends CustomPainter {
  const _CaptionPainter({required this.type, required this.color});
  final _CaptionType type;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.1
      ..strokeCap = StrokeCap.round;
    switch (type) {
      case _CaptionType.minimize:
        canvas.drawLine(
          Offset(0, size.height / 2),
          Offset(size.width, size.height / 2),
          paint,
        );
      case _CaptionType.maximize:
        canvas.drawRect(
          Rect.fromLTWH(.5, .5, size.width - 1, size.height - 1),
          paint,
        );
      case _CaptionType.close:
        canvas.drawLine(Offset.zero, Offset(size.width, size.height), paint);
        canvas.drawLine(Offset(size.width, 0), Offset(0, size.height), paint);
      case _CaptionType.pin:
        final p = Paint()
          ..color = color
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round;
        final w = size.width;
        final h = size.height;
        final path = Path()
          ..moveTo(w * .38, h * .10)
          ..lineTo(w * .78, h * .10)
          ..lineTo(w * .70, h * .36)
          ..lineTo(w * .88, h * .56)
          ..lineTo(w * .58, h * .56)
          ..lineTo(w * .50, h * .90)
          ..lineTo(w * .42, h * .56)
          ..lineTo(w * .12, h * .56)
          ..lineTo(w * .30, h * .36)
          ..close();
        canvas.drawPath(path, p);
    }
  }

  @override
  bool shouldRepaint(_CaptionPainter oldDelegate) =>
      oldDelegate.color != color || oldDelegate.type != type;
}
