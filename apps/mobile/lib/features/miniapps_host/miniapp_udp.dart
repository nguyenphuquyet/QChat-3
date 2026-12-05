/// The device-side `wx.createUDPSocket` bridge (ADR 039, PHASE 4).
///
/// The page opens a raw UDP socket inside the QuickJS engine, so no datagram
/// ever touches the WebView. [MiniAppUdpClient] owns the `dart:io`
/// [RawDatagramSocket], forwards every datagram as base64 through the host's
/// `taskEvent` command, and closes the socket when the Mini App session ends.
/// A refused bind or send is an error code, never a made-up packet.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

/// A UDP call the host refused or could not complete.
class MiniAppUdpFailure implements Exception {
  const MiniAppUdpFailure(this.code, this.message);

  /// A WeChat-style code, e.g. `API_INVALID_ARGUMENT`.
  final String code;

  /// A short message safe to show in the page's `fail` callback.
  final String message;

  @override
  String toString() => 'MiniAppUdpFailure($code): $message';
}

/// Default ceiling for one datagram, matching the API host.
const int defaultMaxUdpMessageBytes = 10 * 1024 * 1024;

/// Receives every event a live UDP socket produces.
typedef MiniAppUdpEventSink =
    void Function(String socketId, String event, Map<String, Object?> data);

/// Owns the device UDP sockets behind `wx.createUDPSocket` and `qchat.udp`.
class MiniAppUdpClient {
  MiniAppUdpClient({this.maxMessageBytes = defaultMaxUdpMessageBytes});

  final int maxMessageBytes;

  final Map<String, _UdpTask> _tasks = <String, _UdpTask>{};

  /// Socket ids closed by the page before the bind finished, so a late bind is
  /// destroyed instead of leaking.
  final Set<String> _cancelled = <String>{};

  /// `qchat.udp` with `op: "bind"`.
  ///
  /// Completes once the socket is bound; `listening` carries the real local
  /// address and port, which matters when the page asked for port `0`.
  Future<Map<String, Object?>> bind(
    Map<String, Object?> params,
    MiniAppUdpEventSink sink,
  ) async {
    final socketId = _socketIdOf(params['socketId']);
    if (socketId == null) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'socketId is invalid.',
      );
    }
    if (_tasks.containsKey(socketId)) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'The socket is already bound.',
      );
    }
    final family = _readFamily(params['family']);
    final address = params['address'] == null
        ? (family == 'IPv6' ? '::' : '0.0.0.0')
        : _readAddress(params['address']);
    final port = params['port'] == null ? 0 : _readPort(params['port']);

    final RawDatagramSocket socket;
    try {
      socket = await RawDatagramSocket.bind(address, port);
    } on SocketException catch (error) {
      throw MiniAppUdpFailure('API_FAILED', error.message);
    }

    if (_cancelled.remove(socketId)) {
      socket.close();
      return <String, Object?>{'address': address, 'port': port, 'family': family};
    }

    final task = _UdpTask(
      socketId: socketId,
      socket: socket,
      sink: sink,
      maxMessageBytes: maxMessageBytes,
      onEnded: () => _tasks.remove(socketId),
    );
    _tasks[socketId] = task;
    task.start();
    final local = _endpoint(socket.address, socket.port);
    sink(socketId, 'listening', local);
    return local;
  }

  /// `qchat.udp` with `op: "connect"`. UDP is connectionless; this only stores
  /// the default destination `write` uses when no address is passed.
  Future<void> connect(Map<String, Object?> params) async {
    final task = _requireTask(params['socketId']);
    task.remoteAddress = _readAddress(params['address']);
    task.remotePort = _readPort(params['port']);
  }

  /// `qchat.udp` with `op: "send"`.
  Future<void> send(Map<String, Object?> params) async {
    final task = _requireTask(params['socketId']);
    final bytes = _decodeBytes(params['message']);
    if (bytes.isEmpty) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'message must be non-empty base64 bytes.',
      );
    }
    if (bytes.length > maxMessageBytes) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'message is larger than the host limit.',
      );
    }
    final hasAddress = params['address'] is String && (params['address']! as String).isNotEmpty;
    final address = hasAddress
        ? _readAddress(params['address'])
        : task.remoteAddress;
    final port = params['port'] == null
        ? (hasAddress ? null : task.remotePort)
        : _readPort(params['port']);
    if (address == null || port == null) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'send needs an address and port, or a connected peer.',
      );
    }
    if (params['setBroadcast'] == true) task.socket.broadcastEnabled = true;
    final target = await _resolve(address);
    try {
      task.socket.send(bytes, target, port);
    } on Object catch (error) {
      throw MiniAppUdpFailure('API_FAILED', '$error');
    }
  }

  /// `qchat.udp` with `op: "setTTL"`.
  Future<void> setTTL(Map<String, Object?> params) async {
    final task = _requireTask(params['socketId']);
    final ttl = params['ttl'];
    if (ttl is! int || ttl < 1 || ttl > 255) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'ttl must be 1-255.',
      );
    }
    task.socket.multicastHops = ttl;
  }

  /// `qchat.udp` with `op: "close"`.
  Future<void> close(Map<String, Object?> params) async {
    final socketId = _socketIdOf(params['socketId']);
    if (socketId == null) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'socketId is invalid.',
      );
    }
    final task = _tasks.remove(socketId);
    if (task == null) {
      _cancelled.add(socketId);
      return;
    }
    task.dispose();
  }

  /// Close every live socket. Used when the Mini App session ends.
  void closeAll() {
    final tasks = _tasks.values.toList();
    _tasks.clear();
    for (final task in tasks) {
      task.dispose();
    }
  }

  _UdpTask _requireTask(Object? value) {
    final socketId = _socketIdOf(value);
    if (socketId == null) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'socketId is invalid.',
      );
    }
    final task = _tasks[socketId];
    if (task == null) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'The socket is not bound.',
      );
    }
    return task;
  }

  static String? _socketIdOf(Object? value) =>
      value is String && RegExp(r'^p[0-9]{1,6}$').hasMatch(value) ? value : null;

  static String _readFamily(Object? value) {
    if (value == null) return 'IPv4';
    if (value != 'IPv4' && value != 'IPv6') {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'family must be IPv4 or IPv6.',
      );
    }
    return value as String;
  }

  static String _readAddress(Object? value) {
    if (value is! String ||
        value.isEmpty ||
        value.length > 255 ||
        value.contains(RegExp(r'\s')) ||
        value.contains('://')) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'address must be a host name or address.',
      );
    }
    return value;
  }

  static int _readPort(Object? value) {
    if (value is! int || value < 0 || value > 65535) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'port must be 0-65535.',
      );
    }
    return value;
  }

  static Uint8List _decodeBytes(Object? value) {
    if (value is! String) {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'message must be base64 text.',
      );
    }
    try {
      return base64Decode(value);
    } on FormatException {
      throw const MiniAppUdpFailure(
        'API_INVALID_ARGUMENT',
        'message is not valid base64.',
      );
    }
  }

  static Future<InternetAddress> _resolve(String address) async {
    final literal = InternetAddress.tryParse(address);
    if (literal != null) return literal;
    final list = await InternetAddress.lookup(address);
    if (list.isEmpty) {
      throw const MiniAppUdpFailure(
        'API_FAILED',
        'The UDP address could not be resolved.',
      );
    }
    return list.first;
  }

  static Map<String, Object?> _endpoint(InternetAddress address, int port) =>
      <String, Object?>{
        'address': address.address,
        'port': port,
        'family': address.type == InternetAddressType.IPv6 ? 'IPv6' : 'IPv4',
      };
}

/// One live UDP socket and the subscription that forwards its datagrams.
class _UdpTask {
  _UdpTask({
    required this.socketId,
    required this.socket,
    required this.sink,
    required this.maxMessageBytes,
    required this.onEnded,
  });

  final String socketId;
  final RawDatagramSocket socket;
  final MiniAppUdpEventSink sink;
  final int maxMessageBytes;
  final void Function() onEnded;

  StreamSubscription<RawSocketEvent>? _subscription;
  bool _ended = false;

  String? remoteAddress;
  int? remotePort;

  void start() {
    _subscription = socket.listen(
      _onEvent,
      onError: _onError,
      onDone: _onDone,
      cancelOnError: true,
    );
  }

  void _onEvent(RawSocketEvent event) {
    if (_ended) return;
    if (event == RawSocketEvent.closed) {
      _onDone();
      return;
    }
    if (event != RawSocketEvent.read) return;
    Datagram? datagram;
    while ((datagram = socket.receive()) != null) {
      _onDatagram(datagram!);
    }
  }

  void _onDatagram(Datagram datagram) {
    if (_ended) return;
    final bytes = datagram.data;
    if (bytes.length > maxMessageBytes) {
      sink(socketId, 'error', <String, Object?>{
        'message': 'The UDP datagram is larger than the host limit.',
      });
      return;
    }
    sink(socketId, 'message', <String, Object?>{
      'message': base64Encode(bytes),
      'remoteInfo': MiniAppUdpClient._endpoint(datagram.address, datagram.port),
      'localInfo': MiniAppUdpClient._endpoint(socket.address, socket.port),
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

  void dispose() {
    if (_ended) return;
    _ended = true;
    unawaited(_subscription?.cancel());
    socket.close();
  }
}
