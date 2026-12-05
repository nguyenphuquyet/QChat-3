/// The device-side `wx.request` bridge (ADR 039, PHASE 4).
///
/// The Mini App runs inside the QuickJS engine, not the WebView, so a request
/// never touches `fetch()` in the page. The Dart host owns the socket, applies
/// the same policy the Node API host applies, and answers the page call with the
/// real status, headers and body. A refused URL or a failed socket is an error
/// code, never an empty success.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// A request the host refused or could not complete.
class MiniAppNetworkFailure implements Exception {
  const MiniAppNetworkFailure(this.code, this.message);

  /// A WeChat-style code, e.g. `NETWORK_TIMEOUT`.
  final String code;

  /// A short message safe to show in the page's `fail` callback.
  final String message;

  @override
  String toString() => 'MiniAppNetworkFailure($code): $message';
}

/// One completed request, shaped like WeChat's `success` payload.
class MiniAppNetworkResponse {
  const MiniAppNetworkResponse({
    required this.statusCode,
    required this.header,
    required this.data,
    required this.cookies,
  });

  final int statusCode;
  final Map<String, String> header;

  /// The body: a decoded JSON value for a JSON response, otherwise the text.
  final Object? data;

  /// Every `Set-Cookie` value, in response order.
  final List<String> cookies;

  Map<String, Object?> toJson() => <String, Object?>{
    'data': data,
    'statusCode': statusCode,
    'header': header,
    'cookies': cookies,
  };
}

/// The HTTP methods WeChat's `wx.request` accepts.
const Set<String> miniAppRequestMethods = <String>{
  'GET',
  'POST',
  'PUT',
  'DELETE',
  'HEAD',
  'OPTIONS',
  'PATCH',
};

/// Headers the host controls; a page may not set them.
const Set<String> _forbiddenHeaders = <String>{
  'cookie',
  'set-cookie',
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
};

/// Default ceiling for a response body, matching the API host.
const int defaultMaxResponseBytes = 10 * 1024 * 1024;

/// Default timeout, matching the API host.
const Duration defaultRequestTimeout = Duration(seconds: 10);

/// Receives every event a live task produces (headers, chunks, socket events).
typedef MiniAppTaskEventSink =
    void Function(String taskId, String event, Map<String, Object?> data);

/// One in-flight request that a `RequestTask.abort()` can cancel.
class _PendingRequest {
  _PendingRequest() {
    // The abort error is delivered to the request that awaits the future; this
    // listener only keeps an abort that lands before that await from being
    // reported as an unhandled error.
    unawaited(completer.future.then<void>((_) {}, onError: (Object _) {}));
  }

  final Completer<void> completer = Completer<void>();
  HttpClientRequest? request;
  StreamSubscription<List<int>>? subscription;
  bool cancelled = false;

  void cancel() {
    if (cancelled) return;
    cancelled = true;
    final subscription = this.subscription;
    if (subscription != null) unawaited(subscription.cancel());
    try {
      request?.abort();
    } on Object {
      // The request may already be closed; abort is best effort.
    }
    if (!completer.isCompleted) {
      completer.completeError(
        const MiniAppNetworkFailure('API_CANCELLED', 'The task was aborted.'),
      );
    }
  }
}

/// Sends one `wx.request` from the device host.
///
/// [allowedDomains] is the request-domain allowlist. QChat has no Mini Program
/// admin console to configure one, so `null` means "any public HTTPS host" and a
/// non-null set is enforced exactly like the Node API host (`*.example.com`
/// matches a real subdomain). Loopback HTTP is only reachable when
/// [allowInsecureLoopback] is set, which the widget tests use.
class MiniAppNetworkClient {
  MiniAppNetworkClient({
    this.allowedDomains,
    this.maxResponseBytes = defaultMaxResponseBytes,
    this.defaultTimeout = defaultRequestTimeout,
    this.allowInsecureLoopback = false,
    HttpClient Function()? clientFactory,
  }) : _clientFactory = clientFactory ?? HttpClient.new;

  final Set<String>? allowedDomains;
  final int maxResponseBytes;
  final Duration defaultTimeout;
  final bool allowInsecureLoopback;
  final HttpClient Function() _clientFactory;

  final Map<String, _PendingRequest> _pending = <String, _PendingRequest>{};

  /// Values from the first call to [request] that the host can abort later.
  static String? _taskIdOf(Object? value) =>
      value is String && RegExp(r'^r[0-9]{1,6}$').hasMatch(value) ? value : null;

  Future<MiniAppNetworkResponse> request(
    Map<String, Object?> params, {
    MiniAppTaskEventSink? sink,
  }) async {
    final rawUrl = params['url'];
    if (rawUrl is! String || rawUrl.isEmpty || rawUrl.length > 2048) {
      throw const MiniAppNetworkFailure(
        'API_INVALID_ARGUMENT',
        'url must be a non-empty string.',
      );
    }
    final Uri url;
    try {
      url = Uri.parse(rawUrl);
    } on FormatException {
      throw const MiniAppNetworkFailure(
        'API_INVALID_ARGUMENT',
        'url is not a valid URL.',
      );
    }
    final loopback = _isLoopback(url.host);
    final insecureLoopback =
        allowInsecureLoopback && loopback && url.scheme == 'http';
    if (url.scheme != 'https' && !insecureLoopback) {
      throw const MiniAppNetworkFailure(
        'NETWORK_HTTPS_REQUIRED',
        'Only HTTPS requests are allowed.',
      );
    }
    if (url.host.isEmpty || url.hasFragment) {
      throw const MiniAppNetworkFailure(
        'API_INVALID_ARGUMENT',
        'url must be an absolute URL without a fragment.',
      );
    }
    if (!insecureLoopback) {
      if (url.userInfo.isNotEmpty || (url.hasPort && url.port != 443)) {
        throw const MiniAppNetworkFailure(
          'NETWORK_DOMAIN_REJECTED',
          'Credentials and non-default ports are not allowed.',
        );
      }
    }
    final domains = allowedDomains;
    if (domains != null && !_hostnameAllowed(url.host, domains)) {
      throw const MiniAppNetworkFailure(
        'NETWORK_DOMAIN_REJECTED',
        'The request domain is not in the app allowlist.',
      );
    }

    final methodName = params['method'] is String
        ? (params['method']! as String).toUpperCase()
        : 'GET';
    if (!miniAppRequestMethods.contains(methodName)) {
      throw const MiniAppNetworkFailure(
        'API_INVALID_ARGUMENT',
        'Unsupported HTTP method.',
      );
    }
    if (params['responseType'] != null && params['responseType'] != 'text') {
      throw const MiniAppNetworkFailure(
        'API_UNSUPPORTED',
        'Only a text response is supported.',
      );
    }

    final header = <String, String>{};
    final rawHeader = params['header'];
    if (rawHeader != null) {
      if (rawHeader is! Map) {
        throw const MiniAppNetworkFailure(
          'API_INVALID_ARGUMENT',
          'header must be an object.',
        );
      }
      if (rawHeader.length > 50) {
        throw const MiniAppNetworkFailure(
          'API_INVALID_ARGUMENT',
          'Too many request headers.',
        );
      }
      var bytes = 0;
      for (final entry in rawHeader.entries) {
        final name = entry.key;
        final value = entry.value;
        if (name is! String ||
            !_headerName.hasMatch(name) ||
            value is! String ||
            value.length > 1024) {
          throw const MiniAppNetworkFailure(
            'API_INVALID_ARGUMENT',
            'Invalid request header.',
          );
        }
        if (_forbiddenHeaders.contains(name.toLowerCase())) {
          throw const MiniAppNetworkFailure(
            'API_INVALID_ARGUMENT',
            'This header is controlled by the host.',
          );
        }
        bytes += utf8.encode(name).length + utf8.encode(value).length;
        if (bytes > 8 * 1024) {
          throw const MiniAppNetworkFailure(
            'API_INVALID_ARGUMENT',
            'Request headers are too large.',
          );
        }
        header[name] = value;
      }
    }

    final timeoutMs = params['timeout'] == null
        ? defaultTimeout.inMilliseconds
        : _readTimeout(params['timeout']);
    if (timeoutMs == null) {
      throw const MiniAppNetworkFailure(
        'API_INVALID_ARGUMENT',
        'timeout must be 1-60000 ms.',
      );
    }
    final taskId = params['taskId'] == null ? null : _taskIdOf(params['taskId']);
    if (params['taskId'] != null && taskId == null) {
      throw const MiniAppNetworkFailure(
        'API_INVALID_ARGUMENT',
        'taskId is invalid.',
      );
    }
    if (taskId != null && _pending.containsKey(taskId)) {
      throw const MiniAppNetworkFailure(
        'API_INVALID_ARGUMENT',
        'The task is already running.',
      );
    }
    final enableChunked = params['enableChunked'] == true;

    var target = url;
    String? body;
    final data = params['data'];
    if (data != null) {
      if (methodName == 'GET' || methodName == 'HEAD') {
        final query = <String, String>{...target.queryParameters};
        if (data is Map) {
          for (final entry in data.entries) {
            final value = entry.value;
            if (value == null) continue;
            query['${entry.key}'] = value is Map || value is List
                ? jsonEncode(value)
                : '$value';
          }
        } else {
          query['data'] = '$data';
        }
        target = target.replace(queryParameters: query);
      } else if (data is String) {
        body = data;
      } else {
        try {
          body = jsonEncode(data);
        } on JsonUnsupportedObjectError {
          throw const MiniAppNetworkFailure(
            'API_INVALID_ARGUMENT',
            'data must be JSON-serialisable.',
          );
        }
        if (!header.keys.any((name) => name.toLowerCase() == 'content-type')) {
          header['content-type'] = 'application/json';
        }
      }
    }

    final client = _clientFactory();
    try {
      final result = await _send(
        client,
        target,
        methodName,
        header,
        body,
        Duration(milliseconds: timeoutMs),
        taskId: taskId,
        sink: sink,
        enableChunked: enableChunked,
      );
      final dataType = params['dataType'] is String
          ? params['dataType']! as String
          : 'json';
      final contentType = result.header.entries
          .firstWhere(
            (entry) => entry.key.toLowerCase() == 'content-type',
            orElse: () => const MapEntry<String, String>('', ''),
          )
          .value;
      Object? decoded = result.body;
      if (dataType == 'json' && contentType.toLowerCase().contains('json')) {
        try {
          decoded = jsonDecode(result.body);
        } on FormatException {
          decoded = result.body;
        }
      }
      return MiniAppNetworkResponse(
        statusCode: result.statusCode,
        header: result.header,
        data: decoded,
        cookies: result.cookies,
      );
    } finally {
      client.close(force: true);
    }
  }

  Future<_SignedResponse> _send(
    HttpClient client,
    Uri target,
    String method,
    Map<String, String> header,
    String? body,
    Duration timeout, {
    String? taskId,
    MiniAppTaskEventSink? sink,
    bool enableChunked = false,
  }) async {
    final pending = taskId == null ? null : _PendingRequest();
    if (pending != null && taskId != null) _pending[taskId] = pending;
    Future<_SignedResponse> operation() async {
      final request = await client.openUrl(method, target);
      request.followRedirects = false;
      request.persistentConnection = false;
      header.forEach(request.headers.set);
      if (body != null) {
        request.add(utf8.encode(body));
      }
      pending?.request = request;
      final response = await request.close();
      if (pending?.cancelled ?? false) {
        throw const MiniAppNetworkFailure('API_CANCELLED', 'The task was aborted.');
      }
      final headers = <String, String>{};
      final cookies = <String>[];
      response.headers.forEach((name, values) {
        headers[name.toLowerCase()] = values.join(', ');
        if (name.toLowerCase() == 'set-cookie') cookies.addAll(values);
      });
      if (taskId != null) {
        sink?.call(taskId, 'headersReceived', <String, Object?>{
          'header': headers,
        });
      }
      final bytes = <int>[];
      var received = 0;
      final completion = pending?.completer ?? Completer<void>();
      late StreamSubscription<List<int>> subscription;
      subscription = response.listen(
        (chunk) {
          if (pending?.cancelled ?? false) return;
          received += chunk.length;
          if (received > maxResponseBytes) {
            unawaited(subscription.cancel());
            try {
              request.abort();
            } on Object {
              // Already closed.
            }
            if (!completion.isCompleted) {
              completion.completeError(
                const MiniAppNetworkFailure(
                  'NETWORK_RESPONSE_TOO_LARGE',
                  'The response body is larger than the host limit.',
                ),
              );
            }
            return;
          }
          bytes.addAll(chunk);
          if (taskId != null && enableChunked) {
            sink?.call(taskId, 'chunkReceived', <String, Object?>{
              'data': base64Encode(chunk),
            });
          }
        },
        onError: (Object error, StackTrace stack) {
          if (!completion.isCompleted) completion.completeError(error, stack);
        },
        onDone: () {
          if (!completion.isCompleted) completion.complete();
        },
        cancelOnError: true,
      );
      pending?.subscription = subscription;
      await completion.future;
      return _SignedResponse(
        statusCode: response.statusCode,
        header: headers,
        body: utf8.decode(bytes, allowMalformed: true),
        cookies: cookies,
      );
    }

    try {
      return await operation().timeout(timeout);
    } on TimeoutException {
      // Cancel the stream and abort the socket; the call answers NETWORK_TIMEOUT
      // once, and the task entry is removed below.
      pending?.cancel();
      throw const MiniAppNetworkFailure(
        'NETWORK_TIMEOUT',
        'The request timed out.',
      );
    } on MiniAppNetworkFailure {
      rethrow;
    } on SocketException catch (error) {
      throw MiniAppNetworkFailure('API_FAILED', error.message);
    } on HttpException catch (error) {
      throw MiniAppNetworkFailure('API_FAILED', error.message);
    } on TlsException catch (error) {
      throw MiniAppNetworkFailure('API_FAILED', error.message);
    } finally {
      if (taskId != null) _pending.remove(taskId);
    }
  }

  /// `qchat.task` with `op: "abort"` for an in-flight `wx.request`.
  Future<void> abort(Map<String, Object?> params) async {
    final taskId = _taskIdOf(params['taskId']);
    if (taskId == null) {
      throw const MiniAppNetworkFailure(
        'API_INVALID_ARGUMENT',
        'taskId is invalid.',
      );
    }
    final pending = _pending.remove(taskId);
    if (pending == null) {
      throw const MiniAppNetworkFailure(
        'API_INVALID_ARGUMENT',
        'The task is not running.',
      );
    }
    pending.cancel();
  }

  static int? _readTimeout(Object? value) {
    if (value is! int || value < 1 || value > 60000) return null;
    return value;
  }

  static bool _isLoopback(String host) =>
      host == 'localhost' || host == '127.0.0.1' || host == '::1';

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

class _SignedResponse {
  const _SignedResponse({
    required this.statusCode,
    required this.header,
    required this.body,
    required this.cookies,
  });

  final int statusCode;
  final Map<String, String> header;
  final String body;
  final List<String> cookies;
}
