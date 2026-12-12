import 'dart:async';

import 'package:flutter/cupertino.dart';
import 'package:flutter/widgets.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../core/window/qchat_window_service.dart';
import '../../data/demo_data.dart';

enum _LoginStage { qr, confirm, entering }

class LoginWindow extends StatefulWidget {
  const LoginWindow({
    super.key,
    required this.onAuthenticated,
    this.initiallyDark = false,
  });

  final Future<void> Function({bool transferOnly}) onAuthenticated;
  final bool initiallyDark;

  @override
  State<LoginWindow> createState() => _LoginWindowState();
}

class _LoginWindowState extends State<LoginWindow> {
  _LoginStage _stage = _LoginStage.qr;
  Timer? _timer;

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _scan() {
    if (_stage != _LoginStage.qr) return;
    setState(() => _stage = _LoginStage.confirm);
    _timer?.cancel();
    _timer = Timer(const Duration(milliseconds: 1900), () {
      if (!mounted) return;
      setState(() => _stage = _LoginStage.entering);
      _timer = Timer(const Duration(milliseconds: 1700), () {
        if (!mounted) return;
        widget.onAuthenticated();
      });
    });
  }

  void _cancel() {
    _timer?.cancel();
    setState(() => _stage = _LoginStage.qr);
  }

  void _networkSettings() {
    showQChatDialog<void>(
      context,
      title: 'QChat Settings',
      message: 'Configure the network, proxy, and file download location.',
      actions: const [
        QChatDialogAction(label: 'Cancel', value: null),
        QChatDialogAction(label: 'Open Settings', value: null, primary: true),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: QChatColors.transparent,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: Container(
          color: const Color(0xfffbfbfb),
          child: Column(
            children: [
              _LoginTitleBar(
                onSettings: _networkSettings,
                onClose: QChatWindowService.instance.close,
              ),
              Expanded(
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 220),
                  switchInCurve: Curves.easeOut,
                  switchOutCurve: Curves.easeIn,
                  child: switch (_stage) {
                    _LoginStage.qr => _QrStage(
                      key: const ValueKey('qr'),
                      onScan: _scan,
                      onTransferOnly: () =>
                          widget.onAuthenticated(transferOnly: true),
                    ),
                    _LoginStage.confirm => _ConfirmStage(
                      key: const ValueKey('confirm'),
                      onCancel: _cancel,
                    ),
                    _LoginStage.entering => const _EnteringStage(
                      key: ValueKey('entering'),
                    ),
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _LoginTitleBar extends StatelessWidget {
  const _LoginTitleBar({required this.onSettings, required this.onClose});

  final VoidCallback onSettings;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 54,
    child: Row(
      children: [
        const SizedBox(width: 24),
        Text(
          'QChat',
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 14,
            fontWeight: FontWeight.w500,
          ),
        ),
        Expanded(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onPanStart: (_) => QChatWindowService.instance.startDragging(),
            child: const SizedBox.expand(),
          ),
        ),
        QChatIconButton(
          icon: 'settings',
          size: 30,
          iconSize: 17,
          color: qchatMuted(context),
          onTap: onSettings,
        ),
        const SizedBox(width: 6),
        _LoginCaptionButton(icon: 'close', onTap: onClose, close: true),
        const SizedBox(width: 12),
      ],
    ),
  );
}

class _LoginCaptionButton extends StatefulWidget {
  const _LoginCaptionButton({
    required this.icon,
    required this.onTap,
    this.close = false,
  });

  final String icon;
  final VoidCallback onTap;
  final bool close;

  @override
  State<_LoginCaptionButton> createState() => _LoginCaptionButtonState();
}

class _LoginCaptionButtonState extends State<_LoginCaptionButton> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) => MouseRegion(
    cursor: SystemMouseCursors.click,
    onEnter: (_) => setState(() => _hover = true),
    onExit: (_) => setState(() => _hover = false),
    child: GestureDetector(
      onTap: widget.onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 90),
        width: 30,
        height: 30,
        decoration: BoxDecoration(
          color: _hover
              ? (widget.close ? const Color(0xffeeeeee) : qchatHover(context))
              : QChatColors.transparent,
          borderRadius: BorderRadius.circular(4),
        ),
        child: Center(
          child: QChatIcon(widget.icon, size: 16, color: qchatMuted(context)),
        ),
      ),
    ),
  );
}

class _QrStage extends StatelessWidget {
  const _QrStage({
    super.key,
    required this.onScan,
    required this.onTransferOnly,
  });

  final VoidCallback onScan;
  final VoidCallback onTransferOnly;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      const SizedBox(height: 42),
      QChatTooltip(
        message: 'Click to simulate scanning this code',
        placement: TooltipPlacement.bottom,
        child: GestureDetector(
          onTap: onScan,
          child: Container(
            padding: const EdgeInsets.all(8),
            color: QChatColors.white,
            child: QrImageView(
              data: 'qchat://link/demo-windows',
              version: QrVersions.auto,
              size: 190,
              padding: EdgeInsets.zero,
              backgroundColor: QChatColors.white,
              errorCorrectionLevel: QrErrorCorrectLevel.H,
              embeddedImage: const AssetImage('assets/branding.png'),
              embeddedImageStyle: const QrEmbeddedImageStyle(
                size: Size(38, 38),
              ),
              eyeStyle: const QrEyeStyle(
                eyeShape: QrEyeShape.square,
                color: QChatColors.black,
              ),
              dataModuleStyle: const QrDataModuleStyle(
                dataModuleShape: QrDataModuleShape.square,
                color: QChatColors.black,
              ),
            ),
          ),
        ),
      ),
      const SizedBox(height: 28),
      GestureDetector(
        onTap: onScan,
        child: const Text(
          'Scan to log in',
          style: TextStyle(color: QChatColors.green, fontSize: 14),
        ),
      ),
      const SizedBox(height: 8),
      Text(
        'Open QChat on your phone and scan this code to sign in.',
        textAlign: TextAlign.center,
        style: TextStyle(color: qchatMuted(context), fontSize: 11.5),
      ),
      const Spacer(),
      QtLinkText(
        text: 'Transfer files only',
        fontSize: 13,
        onTap: onTransferOnly,
      ),
      const SizedBox(height: 38),
    ],
  );
}

class _ConfirmStage extends StatelessWidget {
  const _ConfirmStage({super.key, required this.onCancel});
  final VoidCallback onCancel;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      const Spacer(flex: 2),
      const QChatIcon('mobile', size: 42, color: Color(0xff9a9a9a)),
      const SizedBox(height: 22),
      Text(
        'Confirm on Phone',
        style: TextStyle(color: qchatInk(context), fontSize: 15),
      ),
      const Spacer(flex: 3),
      QtLinkText(text: 'Cancel', fontSize: 13, onTap: onCancel),
      const SizedBox(height: 38),
    ],
  );
}

class _EnteringStage extends StatelessWidget {
  const _EnteringStage({super.key});

  @override
  Widget build(BuildContext context) => Column(
    children: [
      const Spacer(flex: 2),
      QChatAvatar(
        size: 64,
        asset: qchatSelfAvatar,
        label: qchatSelfName,
        radius: 8,
      ),
      const SizedBox(height: 22),
      Row(
        mainAxisSize: MainAxisSize.min,
        children: const [
          QChatSpinner(size: 17),
          SizedBox(width: 8),
          Text(
            'Entering',
            style: TextStyle(color: QChatColors.green, fontSize: 14),
          ),
        ],
      ),
      const Spacer(flex: 3),
    ],
  );
}
