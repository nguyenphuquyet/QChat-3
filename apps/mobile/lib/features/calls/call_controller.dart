import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:livekit_client/livekit_client.dart';

import '../../app/providers.dart';
import '../../core/network/client.dart';

/// Where the current call stands.
///
/// `idle` means there is no call, so the host renders nothing. `incoming` is
/// the callee's ringing phase and `outgoing` the caller's; both move to
/// `active` once the callee accepted.
enum CallPhase { idle, incoming, outgoing, active }

/// One call's signalling and media, shared by every surface.
///
/// Ringing, accept/reject and call logs still travel over socket.io, but the
/// media itself goes through a LiveKit room on the VPS: peer-to-peer WebRTC
/// failed to connect video on real mobile networks even with TURN, while an
/// SFU only needs one outbound path per device. The controller owns the room
/// instead of a screen, because a call outlives the route that started it.
class CallController extends ChangeNotifier {
  CallController(this.client, {this.readStartMuted}) {
    _subscriptions = <StreamSubscription<Map<String, dynamic>>>[
      client.callOffers.stream.listen(_receiveOffer),
      client.callAnswers.stream.listen(_receiveAnswer),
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

  /// The published local camera track, when video is on.
  LocalVideoTrack? localVideo;

  /// The peer's subscribed camera track, once LiveKit delivered it.
  RemoteVideoTrack? remoteVideo;

  Room? _room;
  bool _accepting = false;
  bool _closed = false;
  int _generation = 0;
  DateTime? _startedAt;
  Timer? _ticker;

  // The callee can answer or decline before the caller's `call:offer` ack
  // arrives, because the server emits the offer before it replies. These hold
  // that early traffic until the caller knows its call id.
  Map<String, dynamic>? _pendingAnswer;
  Map<String, dynamic>? _pendingEnd;

  bool get isVisible => phase != CallPhase.idle;
  bool get isIncoming => phase == CallPhase.incoming;
  bool get isOutgoing => phase == CallPhase.outgoing;
  bool get isActive => phase == CallPhase.active;
  bool get hasRemoteVideo => video && videoVisible && remoteVideo != null;

  /// The peer's display name, never empty so the UI has a stable label.
  String get peerLabel => peerName.isEmpty ? 'QChat' : peerName;

  /// How the small self-view must draw the local camera.
  ///
  /// A front-camera preview is a mirror, the way every phone shows it, but the
  /// rear camera is not: mirroring it flips the world (text reads backwards and
  /// left/right stop matching what the user points at). The remote view is
  /// never mirrored, because the peer sends the frame they actually see.
  VideoViewMirrorMode get selfPreviewMirrorMode =>
      frontCamera ? VideoViewMirrorMode.mirror : VideoViewMirrorMode.off;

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
      // The call row (and therefore the LiveKit room name) is created by the
      // offer, so the media token can only be minted once its ack arrives.
      final result = await client.callSignal('call:offer', <String, Object?>{
        'conversationId': conversationId,
        'kind': video ? 'VIDEO' : 'AUDIO',
        'data': '',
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
      muted = readStartMuted?.call() ?? false;
      notifyListeners();
      final pendingEnd = _pendingEnd;
      if (pendingEnd != null) {
        _pendingEnd = null;
        _receiveEnd(pendingEnd);
        return;
      }
      final pendingAnswer = _pendingAnswer;
      if (pendingAnswer != null) {
        _pendingAnswer = null;
        unawaited(_receiveAnswer(pendingAnswer));
      }
      await _joinRoom(generation);
    } on Object catch (error) {
      if (_stale(generation)) return;
      final id = callId;
      if (id != null) unawaited(_emitEnd(id, 'FAILED'));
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
      videoVisible = useVideo;
      muted = readStartMuted?.call() ?? false;
      await _joinRoom(generation);
      if (_stale(generation)) return;
      final result = await client.callSignal('call:answer', <String, Object?>{
        'callId': callId,
        'data': '',
      });
      if (result['ok'] != true) {
        throw StateError(result['error']?.toString() ?? 'CALL_FAILED');
      }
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
    final participant = _room?.localParticipant;
    if (participant != null) {
      unawaited(participant.setMicrophoneEnabled(!muted));
    }
    notifyListeners();
  }

  Future<void> toggleSpeaker() async {
    speaker = !speaker;
    try {
      await AudioManager.instance.setSpeakerOutputPreferred(speaker);
    } on Object {
      // Desktop and some tablets have no earpiece; the flag still paints the
      // label the user pressed.
    }
    notifyListeners();
  }

  Future<void> switchCamera() async {
    final track = localVideo;
    if (track == null) return;
    final next = !frontCamera;
    try {
      await track.setCameraPosition(
        next ? CameraPosition.front : CameraPosition.back,
      );
      frontCamera = next;
      notifyListeners();
    } on Object {
      // A single-camera device cannot switch; keep the current preview.
    }
  }

  /// Stop sending video but keep the call up.
  void switchToVoice() {
    if (!video || !videoVisible) return;
    videoVisible = false;
    localVideo = null;
    final participant = _room?.localParticipant;
    if (participant != null) {
      unawaited(participant.setCameraEnabled(false));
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
    // The media already flows through LiveKit; the answer only confirms the
    // callee picked up, which starts the duration timer.
    phase = CallPhase.active;
    _startTimer();
    notifyListeners();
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

  /// Join this call's LiveKit room and publish the local tracks.
  ///
  /// The server mints the room-scoped JWT (`GET /calls/token`) after checking
  /// that the signed-in user is the caller or the callee, so the app never
  /// holds the LiveKit secret and cannot join somebody else's room.
  Future<void> _joinRoom(int generation) async {
    final id = callId;
    if (id == null) throw StateError('CALL_FAILED');
    final raw = await client.get('/calls/token?callId=$id', cached: false);
    if (_stale(generation)) return;
    if (raw is! Map) throw StateError('CALL_FAILED');
    final token = raw['token']?.toString() ?? '';
    final url = raw['url']?.toString() ?? '';
    if (token.isEmpty || url.isEmpty) throw StateError('CALL_FAILED');

    final room = Room(
      roomOptions: const RoomOptions(adaptiveStream: true, dynacast: true),
    );
    _room = room;
    room.addListener(_onRoomChanged);
    room.events.on<TrackSubscribedEvent>((_) => _onRoomChanged());
    room.events.on<TrackUnsubscribedEvent>((_) => _onRoomChanged());
    room.events.on<ParticipantDisconnectedEvent>((_) => _onRoomChanged());
    room.events.on<RoomDisconnectedEvent>((_) {
      if (!_closed && phase != CallPhase.idle) unawaited(hangUp());
    });
    try {
      await room.connect(url, token);
    } on Object {
      if (identical(_room, room)) _room = null;
      await _disposeRoom(room);
      rethrow;
    }
    if (_stale(generation)) {
      if (identical(_room, room)) _room = null;
      await _disposeRoom(room);
      return;
    }
    final participant = room.localParticipant;
    if (participant == null) return;
    await participant.setMicrophoneEnabled(!muted);
    if (videoVisible) {
      await participant.setCameraEnabled(
        true,
        cameraCaptureOptions: const CameraCaptureOptions(
          cameraPosition: CameraPosition.front,
        ),
      );
    }
    try {
      await AudioManager.instance.setSpeakerOutputPreferred(speaker);
    } on Object {
      // Desktop has no earpiece; keep the platform route.
    }
    _onRoomChanged();
  }

  /// Keep the exposed tracks in step with the room's publications.
  void _onRoomChanged() {
    if (_closed) return;
    LocalVideoTrack? local;
    final participant = _room?.localParticipant;
    if (participant != null) {
      for (final publication in participant.videoTrackPublications) {
        final track = publication.track;
        if (track is LocalVideoTrack) {
          local = track;
          break;
        }
      }
    }
    RemoteVideoTrack? remote;
    final peers = _room?.remoteParticipants.values;
    if (peers != null) {
      for (final peer in peers) {
        for (final publication in peer.videoTrackPublications) {
          final track = publication.track;
          if (track is RemoteVideoTrack) {
            remote = track;
            break;
          }
        }
        if (remote != null) break;
      }
    }
    final changed = local != localVideo || remote != remoteVideo;
    localVideo = local;
    remoteVideo = remote;
    if (changed) notifyListeners();
  }

  Future<void> _disposeRoom(Room room) async {
    room.removeListener(_onRoomChanged);
    try {
      await room.disconnect();
    } on Object {
      // A room that never connected has nothing to disconnect.
    }
    try {
      await room.dispose();
    } on Object {
      // Disposal failures must not break the teardown.
    }
  }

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
  /// down (the user cancelled or a new call began).
  bool _stale(int generation) => generation != _generation;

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

  void _teardown({bool notify = true}) {
    _generation += 1;
    _closed = true;
    _ticker?.cancel();
    _ticker = null;
    _startedAt = null;
    elapsed = Duration.zero;
    final room = _room;
    _room = null;
    if (room != null) unawaited(_disposeRoom(room));
    localVideo = null;
    remoteVideo = null;
    _accepting = false;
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
