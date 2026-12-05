/// The device-side `wx.connectSocket` bridge (ADR 039, PHASE 4).
///
/// The page opens a socket inside the QuickJS engine, so the connection never
/// touches the WebView. [MiniAppSocketClient] owns the `dart:io` [WebSocket],
/// applies the same WSS-only and header policy as the Node API host, and pushes
/// every event back through the host's `taskEvent` command. A refused URL or a
/// failed handshake is an error code, never a made-up open.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// A socket call the host refused or could not complete.
class MiniAppSocketFailure implements Exception {
  const MiniAppSocketFailure(this.code, this.message);

  /// A WeChat-style code, e.g. `NETWORK_HTTPS_REQUIRED`.
  final String code;

  /// A short message safe to show in the page's `fail` callback.
  final String message;

  @override
  String toString() => 'MiniAppSocketFailure($code): $message';
}

/// Headers a page may not set; the host controls them.
const Set<String> _forbiddenHeaders = <String>{
  'cookie',
  'set-cookie',
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
};

/// Default ceiling for one socket message, matching the API host.
const int defaultMaxSocketMessageBytes = 10 * 1024 * 1024;

/// Default connection timeout, matching the API host.
const Duration defaultSocketTimeout = Duration(seconds: 10);

/// Receives every event a live socket produces.
typedef MiniAppSocketEventSink =
    void Function(String taskId, String event, Map<String, Object?> data);

/// Owns the device WebSockets behind `wx.connectSocket` and `qchat.task`.
///
/// [allowedDomains] is the socket-domain allowlist. QChat has no Mini Program
/// admin console, so `null` means "any public WSS host"; a non-null set is
/// enforced exactly like the Node API host. Loopback `ws://` is only reachable
/// when [allowInsecureLoopback] is set, which the widget tests use.
class MiniAppSocketClient {
  MiniAppSocketClient({
    this.allowedDomains,
    this.defaultTimeout = defaultSocketTimeout,
    this.maxMessageBytes = defaultMaxSocketMessageBytes,
    this.allowInsecureLoopback = false,
  });

  final Set<String>? allowedDomains;
  final Duration defaultTimeout;
  final int maxMessageBytes;
  final bool allowInsecureLoopback;

  final Map<String, _SocketTask> _tasks = <String, _SocketTask>{};

  /// Open one socket and report its events through [sink].
  ///
  /// The call completes when the handshake is done; `open` is emitted right
  /// after, and `message`/`close`/`error` follow for as long as it is alive.
  Future<void> connect(
    Map<String, Object?> params,
    MiniAppSocketEventSink sink,
  ) async {
    final taskId = _taskIdOf(params['taskId']);
    if (taskId == null) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'taskId is invalid.',
      );
    }
    if (_tasks.containsKey(taskId)) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'The task is already running.',
      );
    }
    final target = _url(params['url'], allowInsecureLoopback: allowInsecureLoopback);
    final header = _readHeaders(params['header']);
    final protocols = _readProtocols(params['protocols']);
    final timeout = _readTimeout(params['timeout']);

    final WebSocket socket;
    try {
      socket = await WebSocket.connect(
        target.toString(),
        headers: header.isEmpty ? null : header,
        protocols: protocols.isEmpty ? null : protocols,
      ).timeout(timeout);
    } on TimeoutException {
      throw const MiniAppSocketFailure(
        'NETWORK_TIMEOUT',
        'The WebSocket connection timed out.',
      );
    } on WebSocketException catch (error) {
      throw MiniAppSocketFailure('API_FAILED', error.message);
    } on SocketException catch (error) {
      throw MiniAppSocketFailure('API_FAILED', error.message);
    } on HttpException catch (error) {
      throw MiniAppSocketFailure('API_FAILED', error.message);
    } on TlsException catch (error) {
      throw MiniAppSocketFailure('API_FAILED', error.message);
    }

    final task = _SocketTask(
      taskId: taskId,
      socket: socket,
      sink: sink,
      maxMessageBytes: maxMessageBytes,
      onEnded: () => _tasks.remove(taskId),
    );
    _tasks[taskId] = task;
    task.start();
    sink(taskId, 'open', const <String, Object?>{});
  }

  /// `qchat.task` with `op: "send"`.
  Future<void> send(Map<String, Object?> params) async {
    final task = _requireTask(params['taskId']);
    final data = params['data'];
    if (data is! String || data.length > 1024 * 1024) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'data must be a string of at most 1 MB.',
      );
    }
    try {
      task.socket.add(data);
    } on Object catch (error) {
      throw MiniAppSocketFailure('API_FAILED', '$error');
    }
  }

  /// `qchat.task` with `op: "close"`.
  Future<void> close(Map<String, Object?> params) async {
    final taskId = _taskIdOf(params['taskId']);
    if (taskId == null) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'taskId is invalid.',
      );
    }
    final task = _tasks.remove(taskId);
    if (task == null) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'The task is not running.',
      );
    }
    final code = params['code'] == null ? 1000 : _readCloseCode(params['code']);
    final reason = params['reason'] == null
        ? ''
        : _readCloseReason(params['reason']);
    try {
      await task.socket.close(code, reason);
    } on Object catch (error) {
      throw MiniAppSocketFailure('API_FAILED', '$error');
    }
  }

  /// `qchat.task` with `op: "abort"`. A socket has no abort in WeChat, so the
  /// host treats it as a forced close with the normal code.
  Future<void> abort(Map<String, Object?> params) async {
    final taskId = _taskIdOf(params['taskId']);
    if (taskId == null) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'taskId is invalid.',
      );
    }
    final task = _tasks.remove(taskId);
    if (task == null) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'The task is not running.',
      );
    }
    await task.socket.close(1000, 'task aborted');
  }

  /// Close every live socket. Used when the Mini App session ends.
  void closeAll() {
    final tasks = _tasks.values.toList();
    _tasks.clear();
    for (final task in tasks) {
      task.dispose();
    }
  }

  _SocketTask _requireTask(Object? value) {
    final taskId = _taskIdOf(value);
    if (taskId == null) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'taskId is invalid.',
      );
    }
    final task = _tasks[taskId];
    if (task == null) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'The task is not running.',
      );
    }
    return task;
  }

  static String? _taskIdOf(Object? value) =>
      value is String && RegExp(r'^[udw][0-9]{1,6}$').hasMatch(value)
          ? value
          : null;

  Uri _url(Object? value, {required bool allowInsecureLoopback}) {
    if (value is! String || value.isEmpty || value.length > 2048) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'url must be a non-empty string.',
      );
    }
    final Uri url;
    try {
      url = Uri.parse(value);
    } on FormatException {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'url is not a valid URL.',
      );
    }
    final loopback =
        url.host == 'localhost' || url.host == '127.0.0.1' || url.host == '::1';
    final insecureLoopback =
        allowInsecureLoopback && loopback && url.scheme == 'ws';
    if (url.scheme != 'wss' && !insecureLoopback) {
      throw const MiniAppSocketFailure(
        'NETWORK_HTTPS_REQUIRED',
        'Only WSS connections are allowed.',
      );
    }
    if (url.host.isEmpty || url.hasFragment) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'url must be an absolute URL without a fragment.',
      );
    }
    if (!insecureLoopback) {
      if (url.userInfo.isNotEmpty || (url.hasPort && url.port != 443)) {
        throw const MiniAppSocketFailure(
          'NETWORK_DOMAIN_REJECTED',
          'Credentials and non-default ports are not allowed.',
        );
      }
      final domains = allowedDomains;
      if (domains != null && !_hostnameAllowed(url.host, domains)) {
        throw const MiniAppSocketFailure(
          'NETWORK_DOMAIN_REJECTED',
          'The socket domain is not in the app allowlist.',
        );
      }
    }
    return url;
  }

  Map<String, String> _readHeaders(Object? value) {
    if (value == null) return const <String, String>{};
    if (value is! Map) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'header must be an object.',
      );
    }
    if (value.length > 50) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'Too many socket headers.',
      );
    }
    final header = <String, String>{};
    var bytes = 0;
    for (final entry in value.entries) {
      final name = entry.key;
      final text = entry.value;
      if (name is! String ||
          !_headerName.hasMatch(name) ||
          text is! String ||
          text.length > 1024) {
        throw const MiniAppSocketFailure(
          'API_INVALID_ARGUMENT',
          'Invalid socket header.',
        );
      }
      if (_forbiddenHeaders.contains(name.toLowerCase())) {
        throw const MiniAppSocketFailure(
          'API_INVALID_ARGUMENT',
          'This header is controlled by the host.',
        );
      }
      bytes += utf8.encode(name).length + utf8.encode(text).length;
      if (bytes > 8 * 1024) {
        throw const MiniAppSocketFailure(
          'API_INVALID_ARGUMENT',
          'Socket headers are too large.',
        );
      }
      header[name] = text;
    }
    return header;
  }

  List<String> _readProtocols(Object? value) {
    if (value == null) return const <String>[];
    if (value is! List ||
        value.length > 8 ||
        value.any(
          (item) => item is! String || item.isEmpty || item.length > 64,
        )) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'protocols must list at most 8 subprotocol names.',
      );
    }
    return value.cast<String>();
  }

  Duration _readTimeout(Object? value) {
    if (value == null) return defaultTimeout;
    if (value is! int || value < 1 || value > 60000) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'timeout must be 1-60000 ms.',
      );
    }
    return Duration(milliseconds: value);
  }

  static int _readCloseCode(Object? value) {
    if (value is! int || value < 1000 || value > 4999) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'code must be 1000-4999.',
      );
    }
    return value;
  }

  static String _readCloseReason(Object? value) {
    if (value is! String || value.length > 123) {
      throw const MiniAppSocketFailure(
        'API_INVALID_ARGUMENT',
        'reason is too long.',
      );
    }
    return value;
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

  static final RegExp _headerName = RegExp(
    r"^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$",
  );
}

/// One live socket and the subscription that forwards its events.
class _SocketTask {
  _SocketTask({
    required this.taskId,
    required this.socket,
    required this.sink,
    required this.maxMessageBytes,
    required this.onEnded,
  });

  final String taskId;
  final WebSocket socket;
  final MiniAppSocketEventSink sink;
  final int maxMessageBytes;
  final void Function() onEnded;

  StreamSubscription<dynamic>? _subscription;
  bool _ended = false;

  void start() {
    _subscription = socket.listen(
      _onData,
      onError: _onError,
      onDone: _onDone,
      cancelOnError: true,
    );
  }

  void _onData(dynamic data) {
    if (_ended) return;
    if (data is String) {
      if (utf8.encode(data).length > maxMessageBytes) {
        _refuseTooLarge();
        return;
      }
      sink(taskId, 'message', <String, Object?>{
        'data': data,
        'isBinary': false,
      });
    } else if (data is List<int>) {
      if (data.length > maxMessageBytes) {
        _refuseTooLarge();
        return;
      }
      sink(taskId, 'message', <String, Object?>{
        'data': utf8.decode(data, allowMalformed: true),
        'isBinary': true,
      });
    }
  }

  void _refuseTooLarge() {
    _ended = true;
    unawaited(socket.close(1009, 'message too large'));
    onEnded();
    sink(taskId, 'error', <String, Object?>{
      'message': 'The socket message is larger than the host limit.',
    });
  }

  void _onError(Object error) {
    if (_ended) return;
    _ended = true;
    onEnded();
    sink(taskId, 'error', <String, Object?>{'message': '$error'});
  }

  void _onDone() {
    if (_ended) return;
    _ended = true;
    onEnded();
    sink(taskId, 'close', <String, Object?>{
      'code': socket.closeCode ?? 1000,
      'reason': socket.closeReason ?? '',
    });
  }

  void dispose() {
    if (_ended) return;
    _ended = true;
    unawaited(_subscription?.cancel());
    unawaited(socket.close(1000, 'page closed'));
  }
}
