import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';

import '../../app/providers.dart';
import '../../core/network/client.dart';

/// Where the current call stands.
///
/// `idle` means there is no call, so the host renders nothing. `incoming` is
/// the callee's ringing phase and `outgoing` the caller's; both move to
/// `active` once the SDP handshake finished.
enum CallPhase { idle, incoming, outgoing, active }

/// One call's signalling and media, shared by every surface.
///
/// The controller owns the peer connection instead of a screen, because a call
/// outlives the route that started it: the callee can be anywhere in the app
/// when the offer arrives, the caller may minimise the call, and a dropped
/// route must not stop the microphone. [CallHost] paints the current phase.
class CallController extends ChangeNotifier {
  CallController(this.client, {this.readStartMuted}) {
    _subscriptions = <StreamSubscription<Map<String, dynamic>>>[
      client.callOffers.stream.listen(_receiveOffer),
      client.callAnswers.stream.listen(_receiveAnswer),
      client.callIce.stream.listen(_receiveIce),
      client.callEnds.stream.listen(_receiveEnd),
    ];
  }

  /// A controller without client subscriptions, for widget tests.
  @visibleForTesting
  CallController.forTest() : client = QChatClient(), readStartMuted = null {
    _subscriptions = <StreamSubscription<Map<String, dynamic>>>[];
  }

  final QChatClient client;

  /// The "join muted" preference, read when a call starts.
  final bool Function()? readStartMuted;

  late final List<StreamSubscription<Map<String, dynamic>>> _subscriptions;

  CallPhase phase = CallPhase.idle;
  bool video = false;

  /// Local video is on. Answering a video call with voice, or switching to a
  /// voice call, turns this off without ending the session.
  bool videoVisible = true;
  bool minimized = false;
  bool muted = false;
  bool speaker = false;
  bool frontCamera = true;

  String? callId;
  String? conversationId;
  String? peerId;
  String peerName = '';
  String? peerAvatarId;
  String selfName = '';
  String? selfAvatarId;

  /// A localization key the overlay translates, e.g. `callRejected`.
  String? notice;

  Duration elapsed = Duration.zero;

  RTCVideoRenderer? localRenderer;
  RTCVideoRenderer? remoteRenderer;

  MediaStream? _stream;
  RTCPeerConnection? _peer;
  Future<MediaStream>? _remoteStreamFuture;
  bool _remoteLive = false;
  bool _remoteReady = false;
  bool _accepting = false;
  bool _closed = false;
  int _generation = 0;
  DateTime? _startedAt;
  Timer? _ticker;

  final List<RTCIceCandidate> _pendingLocal = <RTCIceCandidate>[];
  final List<Map<String, dynamic>> _pendingRemote = <Map<String, dynamic>>[];
  String? _pendingOffer;

  // The callee can answer or decline before the caller's `call:offer` ack
  // arrives, because the server emits the offer before it replies. These hold
  // that early traffic until the caller knows its call id.
  Map<String, dynamic>? _pendingAnswer;
  Map<String, dynamic>? _pendingEnd;

  bool get isVisible => phase != CallPhase.idle;
  bool get isIncoming => phase == CallPhase.incoming;
  bool get isOutgoing => phase == CallPhase.outgoing;
  bool get isActive => phase == CallPhase.active;
  bool get hasRemoteVideo =>
      video && videoVisible && _remoteLive && remoteRenderer != null;

  /// The peer's display name, never empty so the UI has a stable label.
  String get peerLabel => peerName.isEmpty ? 'QChat' : peerName;

  /// Start an outgoing call from a direct conversation.
  Future<void> dial(String conversationId, {required bool video}) async {
    if (phase != CallPhase.idle) return;
    _teardown(notify: false);
    _closed = false;
    _generation += 1;
    this.conversationId = conversationId;
    this.video = video;
    videoVisible = video;
    speaker = video;
    notice = null;
    phase = CallPhase.outgoing;
    notifyListeners();
    final generation = _generation;
    unawaited(_loadPeer(conversationId));
    try {
      await _openMedia(video: video);
      if (_stale(generation)) return;
      muted = readStartMuted?.call() ?? false;
      _applyMuted();
      final offer = await _peer!.createOffer();
      await _peer!.setLocalDescription(offer);
      final result = await client.callSignal('call:offer', <String, Object?>{
        'conversationId': conversationId,
        'kind': video ? 'VIDEO' : 'AUDIO',
        'data': jsonEncode(offer.toMap()),
      });
      if (result['ok'] != true) {
        throw StateError(result['error']?.toString() ?? 'CALL_FAILED');
      }
      final data = result['data'];
      final id = data is Map ? data['callId']?.toString() : null;
      if (_stale(generation)) {
        // The caller cancelled while the offer was in flight; close the
        // session the server has just created.
        if (id != null) unawaited(_emitEnd(id, 'CANCELED'));
        return;
      }
      callId = id;
      _flushLocalIce();
      notifyListeners();
      final pendingEnd = _pendingEnd;
      if (pendingEnd != null) {
        _pendingEnd = null;
        _receiveEnd(pendingEnd);
      } else {
        final pendingAnswer = _pendingAnswer;
        if (pendingAnswer != null) {
          _pendingAnswer = null;
          unawaited(_receiveAnswer(pendingAnswer));
        }
      }
    } on Object catch (error) {
      _fail(error);
    }
  }

  /// Answer a ringing call. A video call can be answered with voice only.
  Future<void> accept({bool withVideo = true}) async {
    if (phase != CallPhase.incoming || _accepting) return;
    _accepting = true;
    final generation = _generation;
    final useVideo = video && withVideo;
    try {
      await _openMedia(video: useVideo);
      if (_stale(generation)) return;
      videoVisible = useVideo;
      muted = readStartMuted?.call() ?? false;
      _applyMuted();
      final offer = _pendingOffer;
      if (offer == null) throw StateError('CALL_FAILED');
      final sdp = Map<String, dynamic>.from(jsonDecode(offer) as Map);
      await _peer!.setRemoteDescription(
        RTCSessionDescription(sdp['sdp']?.toString(), sdp['type']?.toString()),
      );
      if (_stale(generation)) return;
      _remoteReady = true;
      _flushRemoteIce();
      final answer = await _peer!.createAnswer();
      await _peer!.setLocalDescription(answer);
      final result = await client.callSignal('call:answer', <String, Object?>{
        'callId': callId,
        'data': jsonEncode(answer.toMap()),
      });
      if (result['ok'] != true) {
        throw StateError(result['error']?.toString() ?? 'CALL_FAILED');
      }
      _pendingOffer = null;
      phase = CallPhase.active;
      _startTimer();
      notifyListeners();
    } on Object catch (error) {
      if (_stale(generation)) return;
      final id = callId;
      if (id != null) unawaited(_emitEnd(id, 'FAILED'));
      _fail(error);
    } finally {
      _accepting = false;
    }
  }

  /// Decline a ringing call, telling the caller why.
  Future<void> reject() async {
    final id = callId;
    if (id != null) unawaited(_emitEnd(id, 'REJECTED'));
    _teardown();
  }

  /// End the call (or cancel the ringing one).
  Future<void> hangUp() async {
    final id = callId;
    if (id != null) {
      unawaited(_emitEnd(id, isActive ? 'ENDED' : 'CANCELED'));
    }
    _teardown();
  }

  void toggleMute() {
    muted = !muted;
    _applyMuted();
    notifyListeners();
  }

  Future<void> toggleSpeaker() async {
    speaker = !speaker;
    try {
      await Helper.setSpeakerphoneOn(speaker);
    } on Object {
      // Desktop and some Android builds have no earpiece; the flag still
      // paints the label the user pressed.
    }
    notifyListeners();
  }

  Future<void> switchCamera() async {
    final tracks = _stream?.getVideoTracks() ?? const <MediaStreamTrack>[];
    if (tracks.isEmpty) return;
    try {
      await Helper.switchCamera(tracks.first);
      frontCamera = !frontCamera;
      notifyListeners();
    } on Object {
      // A single-camera device cannot switch; keep the current preview.
    }
  }

  /// Stop sending video but keep the call up.
  void switchToVoice() {
    if (!video || !videoVisible) return;
    videoVisible = false;
    for (final track
        in _stream?.getVideoTracks() ?? const <MediaStreamTrack>[]) {
      track.enabled = false;
    }
    notifyListeners();
  }

  void minimize() {
    if (phase == CallPhase.idle) return;
    minimized = true;
    notifyListeners();
  }

  void restore() {
    if (!minimized) return;
    minimized = false;
    notifyListeners();
  }

  /* ------------------------------------------------------------------ *
   * Signalling
   * ------------------------------------------------------------------ */

  Future<void> _receiveOffer(Map<String, dynamic> event) async {
    final id = event['callId']?.toString();
    if (id == null || id.isEmpty) return;
    if (phase != CallPhase.idle) {
      // Already on a call: the caller must not keep ringing against a busy
      // device, so end the new session instead of ignoring it.
      unawaited(_emitEnd(id, 'BUSY'));
      return;
    }
    _teardown(notify: false);
    _closed = false;
    _generation += 1;
    callId = id;
    conversationId = event['conversationId']?.toString();
    peerId = event['callerId']?.toString();
    video = event['kind'] == 'VIDEO';
    videoVisible = video;
    speaker = video;
    _pendingOffer = event['data']?.toString();
    phase = CallPhase.incoming;
    notifyListeners();
    final conversation = conversationId;
    if (conversation != null && conversation.isNotEmpty) {
      unawaited(_loadPeer(conversation));
    }
  }

  Future<void> _receiveAnswer(Map<String, dynamic> event) async {
    if (phase != CallPhase.outgoing) return;
    if (callId == null) {
      // The offer ack has not arrived yet; replay it from `dial`.
      _pendingAnswer = event;
      return;
    }
    if (event['callId'] != callId) return;
    try {
      final sdp = Map<String, dynamic>.from(
        jsonDecode(event['data']?.toString() ?? '{}') as Map,
      );
      await _peer?.setRemoteDescription(
        RTCSessionDescription(sdp['sdp']?.toString(), sdp['type']?.toString()),
      );
      _remoteReady = true;
      _flushRemoteIce();
      phase = CallPhase.active;
      _startTimer();
      notifyListeners();
    } on Object {
      // A malformed answer leaves the call ringing until the server times it
      // out; the caller is not dropped into a broken session.
    }
  }

  Future<void> _receiveIce(Map<String, dynamic> event) async {
    final raw = event['data']?.toString();
    if (raw == null || raw.isEmpty) return;
    if (callId == null && phase == CallPhase.outgoing) {
      try {
        _pendingRemote.add(Map<String, dynamic>.from(jsonDecode(raw) as Map));
      } on Object {
        // Ignore a malformed early candidate.
      }
      return;
    }
    if (event['callId'] != callId) return;
    try {
      final map = Map<String, dynamic>.from(jsonDecode(raw) as Map);
      final peer = _peer;
      if (peer == null || !_remoteReady) {
        _pendingRemote.add(map);
        return;
      }
      await _addRemoteCandidate(peer, map);
    } on Object {
      // A bad candidate only costs that path; ICE retries the rest.
    }
  }

  void _receiveEnd(Map<String, dynamic> event) {
    if (callId == null && phase == CallPhase.outgoing) {
      // The callee declined before the offer ack; replay it after the ack.
      _pendingEnd = event;
      return;
    }
    if (event['callId'] != callId) return;
    final reason = event['reason']?.toString() ?? event['data']?.toString();
    if (phase == CallPhase.outgoing || phase == CallPhase.incoming) {
      notice = switch (reason) {
        'REJECTED' => 'callRejected',
        'BUSY' => 'callBusy',
        'TIMEOUT' => 'callMissed',
        _ => 'callEnded',
      };
      notifyListeners();
      final generation = _generation;
      Timer(const Duration(milliseconds: 1200), () {
        if (generation == _generation) _teardown();
      });
      return;
    }
    _teardown();
  }

  Future<void> _emitEnd(String id, String reason) async {
    try {
      await client.callSignal('call:end', <String, Object?>{
        'callId': id,
        'data': reason,
      });
    } on Object {
      // The peer's own timeout covers an end that never reached the server.
    }
  }

  /* ------------------------------------------------------------------ *
   * Media
   * ------------------------------------------------------------------ */

  Future<void> _openMedia({required bool video}) async {
    localRenderer ??= RTCVideoRenderer();
    remoteRenderer ??= RTCVideoRenderer();
    await localRenderer!.initialize();
    await remoteRenderer!.initialize();
    // Phone cameras open on the front lens for calls; the user can flip to the
    // rear one with the switch button. Desktops keep the platform default.
    final videoConstraint = video
        ? (!kIsWeb &&
                  (defaultTargetPlatform == TargetPlatform.android ||
                      defaultTargetPlatform == TargetPlatform.iOS)
              ? <String, dynamic>{
                  'facingMode': 'user',
                  'width': {'ideal': 1280},
                  'height': {'ideal': 720},
                }
              : true)
        : false;
    _stream = await navigator.mediaDevices.getUserMedia(<String, dynamic>{
      'audio': true,
      'video': videoConstraint,
    });
    localRenderer!.srcObject = _stream;
    try {
      await Helper.setSpeakerphoneOn(speaker);
    } on Object {
      // Desktop and some tablets have no earpiece; keep the platform route.
    }
    _peer = await createPeerConnection(<String, dynamic>{
      'iceServers': <Map<String, Object>>[
        <String, Object>{
          'urls': const String.fromEnvironment(
            'STUN_URL',
            defaultValue: 'stun:stun.l.google.com:19302',
          ),
        },
        if (const String.fromEnvironment('TURN_URL').isNotEmpty)
          <String, Object>{
            'urls': const String.fromEnvironment('TURN_URL'),
            'username': const String.fromEnvironment('TURN_USERNAME'),
            'credential': const String.fromEnvironment('TURN_PASSWORD'),
          },
      ],
    });
    for (final track in _stream!.getTracks()) {
      await _peer!.addTrack(track, _stream!);
    }
    _peer!.onTrack = (event) async {
      // The two tracks can arrive in separate streams; collect them into one
      // stream for the renderer instead of replacing the last one, which would
      // leave the video track detached on some Android devices.
      final track = event.track;
      final stream = await _ensureRemoteStream();
      if (_closed) return;
      try {
        if (!stream.getTracks().any((remote) => remote.id == track.id)) {
          await stream.addTrack(track);
        }
      } on Object {
        // A track the platform already attached stays where it is.
      }
      remoteRenderer?.srcObject = stream;
      if (track.kind == 'video') _remoteLive = true;
      notifyListeners();
    };
    _peer!.onIceCandidate = (candidate) {
      if (callId == null) {
        _pendingLocal.add(candidate);
      } else {
        _sendIce(candidate);
      }
    };
    _peer!.onConnectionState = (state) {
      if (state == RTCPeerConnectionState.RTCPeerConnectionStateFailed &&
          phase != CallPhase.idle) {
        unawaited(hangUp());
      }
    };
  }

  Future<MediaStream> _ensureRemoteStream() =>
      _remoteStreamFuture ??= createLocalMediaStream(
        'qchat-remote-${DateTime.now().microsecondsSinceEpoch}',
      );

  void _applyMuted() {
    for (final track
        in _stream?.getAudioTracks() ?? const <MediaStreamTrack>[]) {
      track.enabled = !muted;
    }
  }

  void _flushLocalIce() {
    for (final candidate in _pendingLocal) {
      _sendIce(candidate);
    }
    _pendingLocal.clear();
  }

  void _flushRemoteIce() {
    final peer = _peer;
    if (peer == null) return;
    for (final candidate in _pendingRemote) {
      unawaited(_addRemoteCandidate(peer, candidate));
    }
    _pendingRemote.clear();
  }

  void _sendIce(RTCIceCandidate candidate) {
    final id = callId;
    if (id == null) return;
    unawaited(
      client
          .callSignal('call:ice-candidate', <String, Object?>{
            'callId': id,
            'data': jsonEncode(candidate.toMap()),
          })
          .catchError((Object _) => <String, dynamic>{}),
    );
  }

  Future<void> _addRemoteCandidate(
    RTCPeerConnection peer,
    Map<String, dynamic> raw,
  ) => peer.addCandidate(
    RTCIceCandidate(
      raw['candidate']?.toString(),
      raw['sdpMid']?.toString(),
      (raw['sdpMLineIndex'] as num?)?.toInt(),
    ),
  );

  Future<void> _loadPeer(String conversationId) async {
    try {
      final raw = await client.get(
        '/conversations/$conversationId',
        cached: false,
      );
      if (raw is! Map || _closed) return;
      final members = raw['members'];
      if (members is! List) return;
      for (final member in members.whereType<Map>()) {
        final user = member['user'];
        if (user is! Map) continue;
        final id = user['id']?.toString();
        final name = user['nickname']?.toString() ?? '';
        final avatar = user['avatarId']?.toString() ?? '';
        if (id == client.userId) {
          selfName = name;
          selfAvatarId = avatar;
        } else {
          peerId = id;
          peerName = name;
          peerAvatarId = avatar;
        }
      }
      notifyListeners();
    } on Object {
      // The call still works without names; the avatar falls back to initials.
    }
  }

  /* ------------------------------------------------------------------ *
   * Lifecycle
   * ------------------------------------------------------------------ */

  /// True when the call that started this async step has already been torn
  /// down (the user cancelled or a new call began). Stops any media that the
  /// platform delivered after the teardown.
  bool _stale(int generation) {
    if (generation == _generation) return false;
    for (final track in _stream?.getTracks() ?? const <MediaStreamTrack>[]) {
      track.stop();
    }
    unawaited(_stream?.dispose());
    _stream = null;
    unawaited(_peer?.close());
    _peer = null;
    _remoteStreamFuture = null;
    _remoteReady = false;
    _detachRenderers();
    return true;
  }

  void _startTimer() {
    _startedAt = DateTime.now();
    elapsed = Duration.zero;
    _ticker?.cancel();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      final started = _startedAt;
      if (started == null) return;
      elapsed = DateTime.now().difference(started);
      notifyListeners();
    });
  }

  void _fail(Object error) {
    notice = error is StateError && error.message == 'REALTIME_OFFLINE'
        ? 'callRealtimeOffline'
        : 'callFailed';
    notifyListeners();
    final generation = _generation;
    Timer(const Duration(milliseconds: 1600), () {
      if (generation == _generation) _teardown();
    });
  }

  void _disposeRenderer(RTCVideoRenderer? renderer) {
    if (renderer == null) return;
    try {
      renderer.srcObject = null;
    } on Object {
      // A renderer whose initialize failed has no texture to detach.
    }
    try {
      unawaited(renderer.dispose().catchError((Object _) {}));
    } on Object {
      // Disposing an uninitialised renderer must not break the teardown.
    }
  }

  /// Detach the media without destroying the renderers, so the next call can
  /// reuse their textures and the overlay never holds a disposed notifier.
  void _detachRenderers() {
    try {
      localRenderer?.srcObject = null;
    } on Object {
      // The texture may already be gone; the call is ending anyway.
    }
    try {
      remoteRenderer?.srcObject = null;
    } on Object {
      // Same for the remote renderer.
    }
  }

  void _teardown({bool notify = true}) {
    _generation += 1;
    _closed = true;
    _ticker?.cancel();
    _ticker = null;
    _startedAt = null;
    elapsed = Duration.zero;
    for (final track in _stream?.getTracks() ?? const <MediaStreamTrack>[]) {
      track.stop();
    }
    unawaited(_stream?.dispose());
    _stream = null;
    unawaited(_peer?.close());
    _peer = null;
    _remoteStreamFuture = null;
    _detachRenderers();
    _remoteLive = false;
    _remoteReady = false;
    _accepting = false;
    _pendingLocal.clear();
    _pendingRemote.clear();
    _pendingOffer = null;
    _pendingAnswer = null;
    _pendingEnd = null;
    phase = CallPhase.idle;
    minimized = false;
    callId = null;
    conversationId = null;
    peerId = null;
    peerName = '';
    peerAvatarId = null;
    selfName = '';
    selfAvatarId = null;
    video = false;
    videoVisible = true;
    muted = false;
    speaker = false;
    frontCamera = true;
    notice = null;
    if (notify) notifyListeners();
  }

  @override
  void dispose() {
    for (final subscription in _subscriptions) {
      unawaited(subscription.cancel());
    }
    _teardown(notify: false);
    _disposeRenderer(localRenderer);
    _disposeRenderer(remoteRenderer);
    localRenderer = null;
    remoteRenderer = null;
    super.dispose();
  }
}

final callControllerProvider = Provider<CallController>((ref) {
  final controller = CallController(
    ref.read(clientProvider),
    readStartMuted: () => ref.read(preferencesProvider).startMuted,
  );
  ref.onDispose(controller.dispose);
  return controller;
});
