import 'dart:math' as math;
import 'dart:ui' show ImageFilter;

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';

import '../../core/design_system/components.dart';
import '../../core/design_system/media_widgets.dart';
import '../../core/localization/strings.dart';
import 'call_controller.dart';

/// Paints the current call above every route.
///
/// The controller outlives the screen that started a call, so the overlay is
/// mounted once in `main.dart`'s builder instead of being a `/call/:id` route.
/// That is what lets an incoming call ring on any screen and lets the caller
/// minimise without tearing the peer connection down.
class CallHost extends ConsumerWidget {
  const CallHost({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final controller = ref.watch(callControllerProvider);
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        // Always keep the router child in the same stack slot. Returning it
        // bare while idle and wrapped while calling would reparent the
        // Navigator and lose the route stack.
        return Stack(
          fit: StackFit.expand,
          children: [
            child,
            if (controller.isVisible)
              if (controller.minimized)
                _CallMiniWindow(controller: controller)
              else
                Positioned.fill(child: _CallOverlay(controller: controller)),
          ],
        );
      },
    );
  }
}

const _red = Color(0xfff04a4a);
const _green = Color(0xff2ec95c);
const _darkButton = Color(0x66000000);
const _inkOnWhite = Color(0xff191919);

void _ignoreTap() {}

/// A short fade and lift when the call surface appears, so opening a call does
/// not look like a page swap.
class _CallEntrance extends StatelessWidget {
  const _CallEntrance({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0, end: 1),
      duration: const Duration(milliseconds: 260),
      curve: Curves.easeOutCubic,
      child: child,
      builder: (context, t, child) => Opacity(
        opacity: t,
        child: Transform.scale(scale: .96 + .04 * t, child: child),
      ),
    );
  }
}

class _CallOverlay extends StatelessWidget {
  const _CallOverlay({required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    final renderer = controller.remoteRenderer;
    final wantsVideo =
        controller.isActive && controller.hasRemoteVideo && renderer != null;
    final stage = wantsVideo
        ? ValueListenableBuilder<RTCVideoValue>(
            valueListenable: renderer,
            builder: (context, value, _) => _stage(
              context,
              remoteVisible: value.width > 0 && value.height > 0,
            ),
          )
        : _stage(context, remoteVisible: false);
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) controller.minimize();
      },
      child: _CallEntrance(child: stage),
    );
  }

  Widget _stage(BuildContext context, {required bool remoteVisible}) {
    return Stack(
      fit: StackFit.expand,
      children: [
        // The blurred avatar stays underneath the video: a transparent remote
        // texture must never let the app's route show through the call.
        _CallBackground(controller: controller),
        // Absorb taps on the background so the screen underneath cannot be
        // pressed through an active call.
        Positioned.fill(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: _ignoreTap,
          ),
        ),
        if (remoteVisible)
          RTCVideoView(
            controller.remoteRenderer!,
            objectFit: RTCVideoViewObjectFit.RTCVideoViewObjectFitCover,
          ),
        if (remoteVisible)
          const DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  Color(0x73000000),
                  Color(0x00000000),
                  Color(0xa6000000),
                ],
                stops: [0, .3, 1],
              ),
            ),
          ),
        SafeArea(
          child: Column(
            children: [
              _CallTopBar(controller: controller),
              Expanded(
                child: remoteVisible
                    ? const SizedBox.shrink()
                    : _CallIdentity(controller: controller),
              ),
              if (remoteVisible)
                Padding(
                  padding: const EdgeInsets.only(bottom: 14),
                  child: Text(
                    _clock(controller.elapsed),
                    style: const TextStyle(
                      color: QChatColors.white,
                      fontSize: 16,
                      fontWeight: FontWeight.w500,
                      shadows: [
                        Shadow(color: Color(0x99000000), blurRadius: 8),
                      ],
                    ),
                  ),
                ),
              _CallControls(controller: controller),
              const SizedBox(height: 16),
            ],
          ),
        ),
        if (controller.videoVisible && controller.localRenderer != null)
          Positioned(
            top: MediaQuery.paddingOf(context).top + 10,
            right: 12,
            child: _SelfPreview(controller: controller),
          ),
      ],
    );
  }
}

/// The peer's avatar, blurred and darkened, as the call wallpaper.
class _CallBackground extends StatelessWidget {
  const _CallBackground({required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    const fallback = DecoratedBox(
      decoration: BoxDecoration(
        gradient: RadialGradient(
          center: Alignment.topCenter,
          radius: 1.2,
          colors: [Color(0xff4a3d32), Color(0xff1b1714)],
        ),
      ),
    );
    final avatar = controller.peerAvatarId;
    return Stack(
      fit: StackFit.expand,
      children: [
        if (avatar != null && avatar.isNotEmpty)
          Transform.scale(
            scale: 1.3,
            child: ImageFiltered(
              imageFilter: ImageFilter.blur(
                sigmaX: 38,
                sigmaY: 38,
                tileMode: TileMode.decal,
              ),
              child: MediaImage(
                id: avatar,
                fit: BoxFit.cover,
                placeholder: fallback,
                errorWidget: fallback,
              ),
            ),
          )
        else
          fallback,
        const DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [Color(0xcc000000), Color(0x8a000000), Color(0xcc000000)],
              stops: [0, .42, 1],
            ),
          ),
        ),
      ],
    );
  }
}

class _CallTopBar extends StatelessWidget {
  const _CallTopBar({required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(6, 2, 6, 0),
      child: Row(
        children: [
          Semantics(
            button: true,
            label: tr(context, 'callMinimize'),
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: controller.minimize,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: QChatIcon(
                  controller.isOutgoing ? 'pip' : 'minimize',
                  size: 24,
                  color: QChatColors.white,
                ),
              ),
            ),
          ),
          const Spacer(),
        ],
      ),
    );
  }
}

class _CallIdentity extends StatelessWidget {
  const _CallIdentity({required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.sizeOf(context).width;
    final avatarSize = (width * .44).clamp(122.0, 172.0);
    final ringing = controller.isIncoming || controller.isOutgoing;
    return Column(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        _RingingAvatar(
          ringing: ringing,
          size: avatarSize,
          radius: 16,
          child: _PeerAvatar(
            id: controller.peerAvatarId,
            name: controller.peerLabel,
            size: avatarSize,
            radius: 16,
          ),
        ),
        const SizedBox(height: 26),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Text(
            controller.peerLabel,
            maxLines: 2,
            textAlign: TextAlign.center,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: QChatColors.white,
              fontSize: 30,
              fontWeight: FontWeight.w500,
              height: 1.2,
              shadows: [Shadow(color: Color(0x66000000), blurRadius: 12)],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 28),
          child: Text(
            _callStatus(context, controller),
            maxLines: 2,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: controller.notice == null
                  ? QChatColors.white70
                  : const Color(0xffe7c9c9),
              fontSize: 16,
              height: 1.35,
              shadows: const [Shadow(color: Color(0x66000000), blurRadius: 10)],
            ),
          ),
        ),
      ],
    );
  }
}

/// The breathing ring around the avatar while the call is ringing.
class _RingingAvatar extends StatefulWidget {
  const _RingingAvatar({
    required this.ringing,
    required this.size,
    required this.radius,
    required this.child,
  });

  final bool ringing;
  final double size;
  final double radius;
  final Widget child;

  @override
  State<_RingingAvatar> createState() => _RingingAvatarState();
}

class _RingingAvatarState extends State<_RingingAvatar>
    with SingleTickerProviderStateMixin {
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1800),
  );

  @override
  void initState() {
    super.initState();
    if (widget.ringing) _pulse.repeat();
  }

  @override
  void didUpdateWidget(covariant _RingingAvatar oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.ringing && !_pulse.isAnimating) {
      _pulse.repeat();
    } else if (!widget.ringing && _pulse.isAnimating) {
      _pulse
        ..stop()
        ..value = 0;
    }
  }

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _pulse,
      builder: (context, child) {
        final t = _pulse.value;
        final breathing = 1 + .02 * math.sin(t * math.pi * 2);
        return SizedBox(
          width: widget.size,
          height: widget.size,
          child: Stack(
            clipBehavior: Clip.none,
            alignment: Alignment.center,
            children: [
              if (widget.ringing)
                Transform.scale(
                  scale: 1 + .16 * t,
                  child: Opacity(
                    opacity: (1 - t) * .35,
                    child: Container(
                      width: widget.size,
                      height: widget.size,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(widget.radius + 10),
                        border: Border.all(color: QChatColors.green, width: 2),
                      ),
                    ),
                  ),
                ),
              Transform.scale(scale: breathing, child: child),
            ],
          ),
        );
      },
      child: widget.child,
    );
  }
}

class _CallControls extends StatelessWidget {
  const _CallControls({required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    final layout = controller.isIncoming
        ? 'incoming'
        : controller.isActive
        ? 'active'
        : 'outgoing';
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 240),
      switchInCurve: Curves.easeOutCubic,
      switchOutCurve: Curves.easeInCubic,
      transitionBuilder: (child, animation) => FadeTransition(
        opacity: animation,
        child: SlideTransition(
          position: Tween<Offset>(
            begin: const Offset(0, .08),
            end: Offset.zero,
          ).animate(animation),
          child: child,
        ),
      ),
      child: KeyedSubtree(
        key: ValueKey(layout),
        child: controller.isIncoming ? _incoming(context) : _active(context),
      ),
    );
  }

  Widget _active(BuildContext context) {
    final videoMode = controller.video && controller.videoVisible;
    final left = videoMode && controller.isActive
        ? _CallAction(
            icon: 'audioLines',
            label: tr(context, 'callSwitchToVoice'),
            background: _darkButton,
            foreground: QChatColors.white,
            onTap: controller.switchToVoice,
          )
        : _CallAction(
            icon: controller.muted ? 'micOff' : 'mic',
            label: tr(
              context,
              controller.muted ? 'callMicrophoneOff' : 'callMicrophoneOn',
            ),
            background: QChatColors.white,
            foreground: _inkOnWhite,
            onTap: controller.toggleMute,
          );
    final right = videoMode
        ? _CallAction(
            icon: 'switchCamera',
            label: tr(context, 'callSwitchCamera'),
            background: _darkButton,
            foreground: QChatColors.white,
            onTap: controller.switchCamera,
          )
        : _CallAction(
            icon: controller.speaker ? 'speaker' : 'speakerOff',
            label: tr(
              context,
              controller.speaker ? 'callSpeakerOn' : 'callSpeakerOff',
            ),
            background: controller.speaker ? QChatColors.white : _darkButton,
            foreground: controller.speaker ? _inkOnWhite : QChatColors.white,
            onTap: controller.toggleSpeaker,
          );
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceEvenly,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          left,
          _CallAction(
            icon: 'phone',
            rotate: true,
            label: tr(
              context,
              controller.isActive ? 'callHangUp' : 'callCancel',
            ),
            background: _red,
            foreground: QChatColors.white,
            size: 68,
            iconSize: 30,
            onTap: controller.hangUp,
          ),
          right,
        ],
      ),
    );
  }

  Widget _incoming(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceEvenly,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          _CallAction(
            icon: 'phone',
            rotate: true,
            label: tr(context, 'callDecline'),
            background: _red,
            foreground: QChatColors.white,
            size: 68,
            iconSize: 30,
            onTap: controller.reject,
          ),
          Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (controller.video) ...[
                _CallAction(
                  icon: 'audioLines',
                  label: tr(context, 'callAcceptVoice'),
                  background: _darkButton,
                  foreground: QChatColors.white,
                  size: 52,
                  iconSize: 26,
                  width: 118,
                  onTap: () => controller.accept(withVideo: false),
                ),
                const SizedBox(height: 16),
              ],
              _CallAction(
                icon: controller.video ? 'videoCall' : 'phone',
                label: tr(context, 'answer'),
                background: _green,
                foreground: QChatColors.white,
                size: 68,
                iconSize: 32,
                onTap: () => controller.accept(withVideo: true),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _CallAction extends StatelessWidget {
  const _CallAction({
    required this.icon,
    required this.label,
    required this.background,
    required this.foreground,
    required this.onTap,
    this.size = 66,
    this.iconSize = 30,
    this.width = 96,
    this.rotate = false,
  });

  final String icon;
  final String label;
  final Color background;
  final Color foreground;
  final VoidCallback onTap;
  final double size;
  final double iconSize;
  final double width;
  final bool rotate;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: SizedBox(
          width: width,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: size,
                height: size,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: background,
                  shape: BoxShape.circle,
                  boxShadow: const [
                    BoxShadow(
                      color: Color(0x3d000000),
                      blurRadius: 14,
                      offset: Offset(0, 5),
                    ),
                  ],
                ),
                child: Transform.rotate(
                  angle: rotate ? math.pi * .75 : 0,
                  child: QChatIcon(icon, size: iconSize, color: foreground),
                ),
              ),
              const SizedBox(height: 10),
              Text(
                label,
                maxLines: 2,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: QChatColors.white,
                  fontSize: 13,
                  height: 1.3,
                  fontWeight: FontWeight.w400,
                  shadows: [Shadow(color: Color(0x99000000), blurRadius: 8)],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SelfPreview extends StatelessWidget {
  const _SelfPreview({required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    final renderer = controller.localRenderer;
    return Semantics(
      button: true,
      label: tr(context, 'callSwitchCamera'),
      child: GestureDetector(
        onTap: controller.switchCamera,
        child: Container(
          width: 98,
          height: 150,
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: const Color(0xff1f2c39),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: const Color(0x59ffffff), width: 1.4),
            boxShadow: const [
              BoxShadow(
                color: Color(0x59000000),
                blurRadius: 16,
                offset: Offset(0, 6),
              ),
            ],
          ),
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (renderer != null)
                ValueListenableBuilder<RTCVideoValue>(
                  valueListenable: renderer,
                  builder: (context, value, _) => value.width > 0
                      ? RTCVideoView(
                          renderer,
                          mirror: true,
                          objectFit:
                              RTCVideoViewObjectFit.RTCVideoViewObjectFitCover,
                        )
                      : const Center(
                          child: QChatIcon(
                            'videoOff',
                            size: 26,
                            color: QChatColors.white70,
                          ),
                        ),
                )
              else
                const Center(
                  child: QChatIcon(
                    'videoOff',
                    size: 26,
                    color: QChatColors.white70,
                  ),
                ),
              Positioned(
                top: 6,
                left: 7,
                right: 7,
                child: Text(
                  controller.selfName.isEmpty
                      ? 'QCHAT'
                      : controller.selfName.toUpperCase(),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: QChatColors.white70,
                    fontSize: 9,
                    letterSpacing: .8,
                    fontWeight: FontWeight.w500,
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

/// The floating window shown after the call is minimised.
class _CallMiniWindow extends StatelessWidget {
  const _CallMiniWindow({required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.topRight,
      child: SafeArea(
        minimum: const EdgeInsets.only(top: 8, right: 10),
        child: TweenAnimationBuilder<double>(
          tween: Tween<double>(begin: 0, end: 1),
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOutCubic,
          builder: (context, t, child) => Opacity(
            opacity: t,
            child: Transform.translate(
              offset: Offset(24 * (1 - t), 0),
              child: child,
            ),
          ),
          child: Semantics(
            button: true,
            label: tr(context, 'callReturn'),
            child: GestureDetector(
              onTap: controller.restore,
              child: Container(
                width: 120,
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: const Color(0xf21a1a1a),
                  borderRadius: BorderRadius.circular(16),
                  boxShadow: const [
                    BoxShadow(
                      color: Color(0x66000000),
                      blurRadius: 18,
                      offset: Offset(0, 6),
                    ),
                  ],
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        _PeerAvatar(
                          id: controller.peerAvatarId,
                          name: controller.peerLabel,
                          size: 28,
                          radius: 7,
                        ),
                        const SizedBox(width: 7),
                        Expanded(
                          child: Text(
                            controller.peerLabel,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: QChatColors.white,
                              fontSize: 11,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            _callStatus(context, controller),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: QChatColors.white70,
                              fontSize: 10,
                            ),
                          ),
                        ),
                        GestureDetector(
                          onTap: controller.hangUp,
                          child: Container(
                            width: 26,
                            height: 26,
                            alignment: Alignment.center,
                            decoration: const BoxDecoration(
                              color: _red,
                              shape: BoxShape.circle,
                            ),
                            child: Transform.rotate(
                              angle: math.pi * .75,
                              child: const QChatIcon(
                                'phone',
                                size: 14,
                                color: QChatColors.white,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _PeerAvatar extends StatelessWidget {
  const _PeerAvatar({
    required this.id,
    required this.name,
    required this.size,
    required this.radius,
  });

  final String? id;
  final String name;
  final double size;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final avatar = id;
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xff6d5a49), Color(0xff2a221c)],
        ),
        borderRadius: BorderRadius.circular(radius),
      ),
      child: Text(
        name.isEmpty ? 'Q' : name.characters.first.toUpperCase(),
        style: TextStyle(
          color: QChatColors.white,
          fontSize: size * .34,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
    if (avatar == null || avatar.isEmpty) {
      return _shadow(fallback);
    }
    return _shadow(
      ClipRRect(
        borderRadius: BorderRadius.circular(radius),
        child: SizedBox.square(
          dimension: size,
          child: MediaImage(
            id: avatar,
            fit: BoxFit.cover,
            placeholder: fallback,
            errorWidget: fallback,
          ),
        ),
      ),
    );
  }

  Widget _shadow(Widget child) => Container(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(radius),
      boxShadow: const [
        BoxShadow(
          color: Color(0x66000000),
          blurRadius: 24,
          offset: Offset(0, 10),
        ),
      ],
    ),
    child: child,
  );
}

String _callStatus(BuildContext context, CallController controller) {
  final notice = controller.notice;
  if (notice != null) return tr(context, notice);
  if (controller.isActive) {
    // The identity block is only on screen while the remote video has no
    // frames yet, so this is the moment to explain the empty video area.
    if (controller.video &&
        controller.videoVisible &&
        controller.hasRemoteVideo) {
      return tr(context, 'callConnectingVideo');
    }
    return _clock(controller.elapsed);
  }
  if (controller.isIncoming) {
    return tr(
      context,
      controller.video ? 'callIncomingVideo' : 'callIncomingAudio',
    );
  }
  return tr(context, 'callWaiting');
}

String _clock(Duration elapsed) {
  final hours = elapsed.inHours;
  final minutes = elapsed.inMinutes.remainder(60).toString().padLeft(2, '0');
  final seconds = elapsed.inSeconds.remainder(60).toString().padLeft(2, '0');
  return hours > 0 ? '$hours:$minutes:$seconds' : '$minutes:$seconds';
}
