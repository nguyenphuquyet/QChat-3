/// The device-side `wx.createTCPSocket` bridge (ADR 039, PHASE 4).
///
/// The page opens a raw TCP socket inside the QuickJS engine, so no connection
/// ever touches the WebView. [MiniAppTcpClient] owns the `dart:io` [Socket],
/// forwards every message as base64 through the host's `taskEvent` command, and
/// closes the socket when the Mini App session ends. A refused address or a
/// failed connection is an error code, never a made-up connect.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

/// A TCP call the host refused or could not complete.
class MiniAppTcpFailure implements Exception {
  const MiniAppTcpFailure(this.code, this.message);

  /// A WeChat-style code, e.g. `API_INVALID_ARGUMENT`.
  final String code;

  /// A short message safe to show in the page's `fail` callback.
  final String message;

  @override
  String toString() => 'MiniAppTcpFailure($code): $message';
}

/// Default ceiling for one TCP message, matching the API host.
const int defaultMaxTcpMessageBytes = 10 * 1024 * 1024;

/// Default connection timeout, matching the API host.
const Duration defaultTcpTimeout = Duration(seconds: 10);

/// Receives every event a live TCP socket produces.
typedef MiniAppTcpEventSink =
    void Function(String socketId, String event, Map<String, Object?> data);

/// Owns the device raw TCP sockets behind `wx.createTCPSocket` and `qchat.tcp`.
///
/// [allowedDomains] is optional; QChat has no Mini Program admin console, so
/// `null` means "any host" and a non-null set is enforced the same way the WSS
/// socket bridge enforces it. Loopback tests inject a permissive client.
class MiniAppTcpClient {
  MiniAppTcpClient({
    this.allowedDomains,
    this.defaultTimeout = defaultTcpTimeout,
    this.maxMessageBytes = defaultMaxTcpMessageBytes,
  });

  final Set<String>? allowedDomains;
  final Duration defaultTimeout;
  final int maxMessageBytes;

  final Map<String, _TcpTask> _tasks = <String, _TcpTask>{};

  /// Socket ids closed by the page before the connection finished, so a late
  /// connect is destroyed instead of leaking.
  final Set<String> _cancelled = <String>{};

  /// `qchat.tcp` with `op: "connect"`.
  ///
  /// Completes once the TCP handshake is done; `connect` is emitted right after
  /// and `message`/`error`/`close` follow while the socket is alive.
  Future<void> connect(
    Map<String, Object?> params,
    MiniAppTcpEventSink sink,
  ) async {
    final socketId = _socketIdOf(params['socketId']);
    if (socketId == null) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'socketId is invalid.',
      );
    }
    if (_tasks.containsKey(socketId)) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'The socket is already connected.',
      );
    }
    final address = _readAddress(params['address']);
    final port = _readPort(params['port']);
    final timeout = _readTimeout(params['timeout']);
    if (allowedDomains != null && !_hostnameAllowed(address, allowedDomains!)) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'The TCP host is not in the app allowlist.',
      );
    }

    final Socket socket;
    try {
      socket = await Socket.connect(address, port, timeout: timeout);
    } on TimeoutException {
      throw const MiniAppTcpFailure(
        'API_FAILED',
        'The TCP connection timed out.',
      );
    } on SocketException catch (error) {
      throw MiniAppTcpFailure('API_FAILED', error.message);
    }

    if (_cancelled.remove(socketId)) {
      socket.destroy();
      return;
    }

    socket.setOption(SocketOption.tcpNoDelay, true);
    final task = _TcpTask(
      socketId: socketId,
      socket: socket,
      sink: sink,
      maxMessageBytes: maxMessageBytes,
      onEnded: () => _tasks.remove(socketId),
    );
    _tasks[socketId] = task;
    task.start();
    sink(socketId, 'connect', const <String, Object?>{});
  }

  /// `qchat.tcp` with `op: "write"`.
  Future<void> write(Map<String, Object?> params) async {
    final task = _requireTask(params['socketId']);
    final bytes = _decodeBytes(params['data']);
    if (bytes.isEmpty) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'data must be non-empty base64 bytes.',
      );
    }
    if (bytes.length > maxMessageBytes) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'data is larger than the host limit.',
      );
    }
    try {
      task.socket.add(bytes);
      await task.socket.flush();
    } on Object catch (error) {
      throw MiniAppTcpFailure('API_FAILED', '$error');
    }
  }

  /// `qchat.tcp` with `op: "close"`. Closing an unconnected socket succeeds,
  /// matching the Node host.
  Future<void> close(Map<String, Object?> params) async {
    final socketId = _socketIdOf(params['socketId']);
    if (socketId == null) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'socketId is invalid.',
      );
    }
    final task = _tasks.remove(socketId);
    if (task == null) {
      _cancelled.add(socketId);
      return;
    }
    await task.dispose();
  }

  /// `qchat.tcp` with `op: "bindWifi"`.
  ///
  /// Pinning a Dart socket to the Wi-Fi network needs a native call
  /// (`Network.bindSocket` on Android, an `NWParameters` interface on iOS).
  /// The app has no such bridge yet, so the call is refused with a real code
  /// instead of pretending the socket was bound.
  Future<void> bindWifi(Map<String, Object?> params) async {
    _requireTask(params['socketId']);
    throw const MiniAppTcpFailure(
      'API_UNSUPPORTED',
      'This build cannot bind a socket to the Wi-Fi network.',
    );
  }

  /// Close every live socket. Used when the Mini App session ends.
  void closeAll() {
    final tasks = _tasks.values.toList();
    _tasks.clear();
    for (final task in tasks) {
      unawaited(task.dispose());
    }
  }

  _TcpTask _requireTask(Object? value) {
    final socketId = _socketIdOf(value);
    if (socketId == null) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'socketId is invalid.',
      );
    }
    final task = _tasks[socketId];
    if (task == null) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'The socket is not connected.',
      );
    }
    return task;
  }

  static String? _socketIdOf(Object? value) =>
      value is String && RegExp(r'^t[0-9]{1,6}$').hasMatch(value) ? value : null;

  static String _readAddress(Object? value) {
    if (value is! String ||
        value.isEmpty ||
        value.length > 255 ||
        value.contains(RegExp(r'\s')) ||
        value.contains('://')) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'address must be a host name or address.',
      );
    }
    return value;
  }

  static int _readPort(Object? value) {
    if (value is! int || value < 1 || value > 65535) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'port must be 1-65535.',
      );
    }
    return value;
  }

  Duration _readTimeout(Object? value) {
    if (value == null) return defaultTimeout;
    if (value is! int || value < 1 || value > 60000) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'timeout must be 1-60000 ms.',
      );
    }
    return Duration(milliseconds: value);
  }

  static Uint8List _decodeBytes(Object? value) {
    if (value is! String) {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'data must be base64 text.',
      );
    }
    try {
      return base64Decode(value);
    } on FormatException {
      throw const MiniAppTcpFailure(
        'API_INVALID_ARGUMENT',
        'data is not valid base64.',
      );
    }
  }

  static bool _hostnameAllowed(String hostname, Set<String> domains) {
    final name = hostname.toLowerCase();
    for (final entry in domains) {
      final candidate = entry.toLowerCase();
      final wildcard = candidate.startsWith('*.');
      final base = wildcard ? candidate.substring(2) : candidate;
      if (!wildcard && name == base) return true;
      if (wildcard && name.endsWith('.$base') && name.length > base.length + 1) {
        return true;
      }
    }
    return false;
  }
}

/// One live TCP socket and the subscription that forwards its events.
class _TcpTask {
  _TcpTask({
    required this.socketId,
    required this.socket,
    required this.sink,
    required this.maxMessageBytes,
    required this.onEnded,
  });

  final String socketId;
  final Socket socket;
  final MiniAppTcpEventSink sink;
  final int maxMessageBytes;
  final void Function() onEnded;

  StreamSubscription<Uint8List>? _subscription;
  bool _ended = false;

  void start() {
    _subscription = socket.listen(
      _onData,
      onError: _onError,
      onDone: _onDone,
      cancelOnError: true,
    );
  }

  void _onData(Uint8List data) {
    if (_ended) return;
    if (data.length > maxMessageBytes) {
      _refuseTooLarge();
      return;
    }
    sink(socketId, 'message', <String, Object?>{'message': base64Encode(data)});
  }

  void _refuseTooLarge() {
    if (_ended) return;
    _ended = true;
    onEnded();
    unawaited(_subscription?.cancel());
    socket.destroy();
    sink(socketId, 'error', <String, Object?>{
      'message': 'The TCP message is larger than the host limit.',
    });
  }

  void _onError(Object error) {
    if (_ended) return;
    _ended = true;
    onEnded();
    sink(socketId, 'error', <String, Object?>{'message': '$error'});
  }

  void _onDone() {
    if (_ended) return;
    _ended = true;
    onEnded();
    sink(socketId, 'close', const <String, Object?>{});
  }

  Future<void> dispose() async {
    if (_ended) return;
    _ended = true;
    await _subscription?.cancel();
    try {
      await socket.flush();
    } on Object {
      // The peer may already be gone; the close below is best effort.
    }
    socket.destroy();
  }
}
