/// The device-side audio player behind `wx.createInnerAudioContext` and
/// `wx.getBackgroundAudioManager` (PHASE 6).
///
/// One Mini App context is one [AudioPlayer] from `just_audio`. The engine owns
/// the page object and its `on*` handlers; this adapter owns the decoder and
/// reports every state change through `qchat.audio`'s task events. A refused
/// source or a platform error becomes an event, never a silent success.
library;

import 'dart:async';
import 'dart:io';

import 'package:audio_session/audio_session.dart';
import 'package:just_audio/just_audio.dart';

import 'miniapp_file_system.dart';

/// A `qchat.audio` call the host refused.
class MiniAppAudioFailure implements Exception {
  const MiniAppAudioFailure(this.code, this.message);

  final String code;
  final String message;

  @override
  String toString() => 'MiniAppAudioFailure($code): $message';
}

typedef MiniAppAudioEmit =
    void Function(String taskId, String event, Map<String, Object?> data);

/// Owns every live audio context for one Mini App session.
class MiniAppAudio {
  MiniAppAudio({this.fileSystem});

  /// Resolves `wxfile://` and relative page paths into the app sandbox.
  final MiniAppFileSystem? fileSystem;

  final Map<String, _AudioContext> _contexts = <String, _AudioContext>{};

  /// Answer one `qchat.audio` request. [emit] receives the task events.
  Future<Map<String, Object?>> handle(
    Map<String, Object?> params,
    MiniAppAudioEmit emit,
  ) async {
    final op = params['op'];
    if (op is! String || op.isEmpty) {
      throw const MiniAppAudioFailure(
        'API_INVALID_ARGUMENT',
        'op must be an audio operation.',
      );
    }
    final contextId = params['contextId'];
    if (contextId is! String || !RegExp(r'^[ab][0-9]{1,6}$').hasMatch(contextId)) {
      throw const MiniAppAudioFailure(
        'API_INVALID_ARGUMENT',
        'contextId is invalid.',
      );
    }
    if (op == 'open') {
      if (_contexts.containsKey(contextId)) return const <String, Object?>{};
      final context = _AudioContext(
        owner: this,
        background: params['background'] == true,
        emit: (event, data) => emit(contextId, event, data),
      );
      await context.open();
      _contexts[contextId] = context;
      return const <String, Object?>{};
    }
    final context = _contexts[contextId];
    if (context == null) {
      throw const MiniAppAudioFailure(
        'API_INVALID_ARGUMENT',
        'The audio context does not exist.',
      );
    }
    switch (op) {
      case 'play':
        await context.play(
          src: _text(params['src'], 'src'),
          startTime: _seconds(params['startTime'], 0),
          loop: params['loop'] == true,
          volume: _range(params['volume'], 0, 1, 1),
          playbackRate: _range(params['playbackRate'], 0.5, 2, 1),
          obeyMuteSwitch: params['obeyMuteSwitch'] != false,
        );
        return const <String, Object?>{};
      case 'pause':
        await context.player.pause();
        return const <String, Object?>{};
      case 'stop':
        await context.player.stop();
        await context.player.seek(Duration.zero);
        return const <String, Object?>{};
      case 'seek':
        await context.player.seek(
          Duration(milliseconds: (_seconds(params['position'], 0) * 1000).round()),
        );
        return const <String, Object?>{};
      case 'destroy':
        _contexts.remove(contextId);
        await context.close();
        return const <String, Object?>{};
      default:
        throw const MiniAppAudioFailure(
          'API_INVALID_ARGUMENT',
          'op must be open, play, pause, stop, seek or destroy.',
        );
    }
  }

  /// `wx.setInnerAudioOption`; the audio session decides mixing and routing.
  Future<void> setOption(Map<String, Object?> options) async {
    try {
      final session = await AudioSession.instance;
      await session.configure(AudioSessionConfiguration.music());
    } on Object catch (error) {
      throw MiniAppAudioFailure(
        'API_UNSUPPORTED',
        'This platform cannot configure inner audio: $error',
      );
    }
  }

  /// `wx.getAvailableAudioSources`. The list names what the platform exposes;
  /// the recorder is the component that actually opens a source.
  List<String> sources() => const <String>[
    'auto',
    'buildInMic',
    'headsetMic',
    'mic',
  ];

  /// Release every player when the Mini App session ends.
  Future<void> close() async {
    final contexts = _contexts.values.toList(growable: false);
    _contexts.clear();
    for (final context in contexts) {
      await context.close();
    }
  }

  String _text(Object? value, String name) {
    if (value is! String || value.isEmpty || value.length > 65536) {
      throw MiniAppAudioFailure(
        'API_INVALID_ARGUMENT',
        '$name must be a non-empty path or URL.',
      );
    }
    return value;
  }

  double _seconds(Object? value, double fallback) {
    if (value == null) return fallback;
    if (value is! num || !value.isFinite || value < 0 || value > 86400) {
      throw const MiniAppAudioFailure(
        'API_INVALID_ARGUMENT',
        'time must be non-negative seconds.',
      );
    }
    return value.toDouble();
  }

  double _range(Object? value, double min, double max, double fallback) {
    if (value == null) return fallback;
    if (value is! num || !value.isFinite || value < min || value > max) {
      throw MiniAppAudioFailure(
        'API_INVALID_ARGUMENT',
        'value must be between $min and $max.',
      );
    }
    return value.toDouble();
  }

  /// Turn a page source into something `just_audio` can open.
  ///
  /// Network URLs stay URLs; every other source is a sandbox file. A source
  /// that escapes the sandbox or does not exist is refused here.
  Future<AudioSource> _source(String src) async {
    if (src.startsWith('http://') || src.startsWith('https://')) {
      return AudioSource.uri(Uri.parse(src));
    }
    final files = fileSystem;
    if (files == null) {
      throw const MiniAppAudioFailure(
        'API_UNSUPPORTED',
        'The host has no sandbox to resolve this audio source.',
      );
    }
    final path = files.resolvePath(src, 'src');
    if (!await File(path).exists()) {
      throw const MiniAppAudioFailure(
        'API_FAILED',
        'The audio file does not exist.',
      );
    }
    return AudioSource.file(path);
  }
}

class _AudioContext {
  _AudioContext({
    required this.owner,
    required this.background,
    required this.emit,
  });

  final MiniAppAudio owner;
  final bool background;
  final void Function(String event, Map<String, Object?> data) emit;

  final AudioPlayer player = AudioPlayer();
  final List<StreamSubscription<Object?>> _subscriptions =
      <StreamSubscription<Object?>>[];
  String? _loadedSrc;
  bool _wasPlaying = false;
  bool _ended = false;
  DateTime _lastTimeUpdate = DateTime.fromMillisecondsSinceEpoch(0);

  void _emit(String event, [Map<String, Object?> data = const <String, Object?>{}]) {
    emit(event, <String, Object?>{
      ...data,
      'duration': _durationSeconds,
      'currentTime': _positionSeconds,
    });
  }

  double get _durationSeconds {
    final duration = player.duration;
    return duration == null ? 0 : duration.inMilliseconds / 1000;
  }

  double get _positionSeconds => player.position.inMilliseconds / 1000;

  Future<void> open() async {
    _subscriptions.add(
      player.playerStateStream.listen((state) {
        if (state.processingState == ProcessingState.completed) {
          if (!_ended) {
            _ended = true;
            _wasPlaying = false;
            _emit('ended');
          }
          return;
        }
        if (state.processingState == ProcessingState.loading ||
            state.processingState == ProcessingState.buffering) {
          _emit('waiting');
        }
        if (state.playing && !_wasPlaying) {
          _wasPlaying = true;
          _emit('play');
        } else if (!state.playing && _wasPlaying) {
          _wasPlaying = false;
          _emit('pause');
        }
      }, onError: _onError),
    );
    _subscriptions.add(
      player.positionStream.listen((position) {
        final now = DateTime.now();
        if (now.difference(_lastTimeUpdate).inMilliseconds < 250) return;
        _lastTimeUpdate = now;
        _emit('timeUpdate');
      }, onError: _onError),
    );
    _subscriptions.add(
      player.durationStream.listen((duration) {
        if (duration != null && duration > Duration.zero) {
          _emit('canplay', <String, Object?>{'duration': _durationSeconds});
        }
      }, onError: _onError),
    );
    _subscriptions.add(
      player.bufferedPositionStream.listen((position) {
        emit('timeUpdate', <String, Object?>{
          'buffered': position.inMilliseconds / 1000,
          'currentTime': _positionSeconds,
          'duration': _durationSeconds,
        });
      }, onError: _onError),
    );
    _subscriptions.add(
      player.playbackEventStream.listen(
        (_) {},
        onError: _onError,
      ),
    );
  }

  void _onError(Object error, [StackTrace? stackTrace]) {
    emit('error', <String, Object?>{
      'errMsg': error is PlayerException
          ? (error.message ?? 'audio playback failed')
          : error.toString(),
      'errCode': 10001,
    });
  }

  Future<void> play({
    required String src,
    required double startTime,
    required bool loop,
    required double volume,
    required double playbackRate,
    required bool obeyMuteSwitch,
  }) async {
    if (src != _loadedSrc) {
      final source = await owner._source(src);
      await player.setAudioSource(source);
      _loadedSrc = src;
      _ended = false;
    }
    await player.setLoopMode(loop ? LoopMode.one : LoopMode.off);
    await player.setVolume(volume);
    await player.setSpeed(playbackRate);
    if (startTime > 0) {
      await player.seek(
        Duration(milliseconds: (startTime * 1000).round()),
      );
    }
    _ended = false;
    unawaited(player.play().catchError((Object error) {
      _onError(error);
    }));
  }

  Future<void> close() async {
    for (final subscription in _subscriptions) {
      await subscription.cancel();
    }
    _subscriptions.clear();
    await player.dispose();
  }
}
