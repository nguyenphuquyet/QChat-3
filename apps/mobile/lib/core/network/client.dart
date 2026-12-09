import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import 'package:uuid/uuid.dart';
import '../storage/database.dart';
import '../design_system/media_widgets.dart';
import 'video_meta.dart';

const apiUrl = String.fromEnvironment(
  'API_URL',
  defaultValue: 'https://chat.nguyenphuquyet.online/api',
);
const realtimeUrl = String.fromEnvironment(
  'REALTIME_URL',
  defaultValue: 'https://chat.nguyenphuquyet.online',
);

class QChatClient {
  final dio = Dio(
    BaseOptions(
      baseUrl: apiUrl,
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 20),
    ),
  );
  final storage = const FlutterSecureStorage();
  final refreshDio = Dio(
    BaseOptions(
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 10),
    ),
  );
  final sessionExpired = ValueNotifier<bool>(false);

  /// The signed-in account id, or null. Push registration listens to this to
  /// upload the FCM token exactly when a session becomes usable.
  final session = ValueNotifier<String?>(null);

  /// Called before [clearSession] while the request can still be authorized,
  /// so push can unregister the device token of the account being left.
  Future<void> Function()? onBeforeLogout;

  final changes = StreamController<void>.broadcast();
  final messageChanges = StreamController<void>.broadcast(sync: true);
  final recalls = StreamController<String>.broadcast();

  /// Call signalling, forwarded from whichever socket is current.
  ///
  /// [connect] recreates the socket after a drop, so the call controller
  /// subscribes to these streams once instead of attaching handlers to a
  /// socket that is later disposed.
  final callOffers = StreamController<Map<String, dynamic>>.broadcast();
  final callAnswers = StreamController<Map<String, dynamic>>.broadcast();
  final callIce = StreamController<Map<String, dynamic>>.broadcast();
  final callEnds = StreamController<Map<String, dynamic>>.broadcast();

  /// Emit one call signal and wait for the server's acknowledgement.
  ///
  /// The realtime worker answers `{ok, data}` or `{ok: false, error}`; a
  /// missing socket fails immediately instead of waiting for a timeout.
  Future<Map<String, dynamic>> callSignal(
    String event,
    Map<String, Object?> payload,
  ) {
    final current = socket;
    if (current == null || !current.connected) {
      return Future.error(StateError('REALTIME_OFFLINE'));
    }
    final done = Completer<Map<String, dynamic>>();
    current.emitWithAck(event, payload, ack: (dynamic result) {
      if (done.isCompleted) return;
      done.complete(
        result is Map ? Map<String, dynamic>.from(result) : const {},
      );
    });
    return done.future.timeout(const Duration(seconds: 12));
  }
  final Map<String, String> recalled = {};
  final Map<String, Map<String, dynamic>> outgoing = {};
  final Map<String, Map<String, dynamic>> confirmed = {};

  /// Latest claim progress per message id, so reopening a money message reflects
  /// a claim immediately without waiting for a history reload.
  final Map<String, Map<String, dynamic>> _moneyTransfers = {};
  final Map<String, Map<String, int>> receipts = {};
  final Map<String, int> clearedSequences = {};
  final Map<String, Future<List<Map<String, dynamic>>>> syncing = {};
  String? userId, token;
  io.Socket? socket;
  LocalDatabase? local;
  Future<void>? refreshing;
  bool flushing = false;
  bool stopping = false;
  final offline = ValueNotifier<bool>(false);
  final Map<String, Future<dynamic>> _requests = {};
  final Map<String, DateTime> _checked = {};
  Timer? _recovery;
  bool _reconnecting = false;

  static bool connectionFailure(Object error) =>
      error is DioException &&
      (error.type == DioExceptionType.connectionError ||
          error.type == DioExceptionType.connectionTimeout ||
          error.type == DioExceptionType.receiveTimeout ||
          error.type == DioExceptionType.sendTimeout ||
          (error.response?.statusCode ?? 0) >= 500);

  void _connectionLost() {
    offline.value = true;
    if (userId != null && !stopping) {
      _recovery ??= Timer.periodic(const Duration(seconds: 15), (_) {
        unawaited(reconnect());
      });
    }
  }

  Future<void> reconnect() async {
    if (_reconnecting || userId == null || stopping || sessionExpired.value) {
      return;
    }
    _reconnecting = true;
    try {
      await refresh();
      offline.value = false;
      _recovery?.cancel();
      _recovery = null;
      _checked.clear();
      connect();
      changes.add(null);
    } catch (e) {
      if (connectionFailure(e)) _connectionLost();
    } finally {
      _reconnecting = false;
    }
  }

  QChatClient() {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (o, h) {
          if (token != null) o.headers['Authorization'] = 'Bearer $token';
          h.next(o);
        },
        onResponse: (r, h) {
          offline.value = false;
          if (r.requestOptions.method != 'GET') _checked.clear();
          h.next(r);
        },
        onError: (e, h) async {
          if (connectionFailure(e)) _connectionLost();
          if (e.response?.statusCode == 401 &&
              e.requestOptions.extra['retry'] != true &&
              !e.requestOptions.path.startsWith('/auth/')) {
            try {
              await refresh();
              e.requestOptions.extra['retry'] = true;
              e.requestOptions.headers['Authorization'] = 'Bearer $token';
              h.resolve(await dio.fetch(e.requestOptions));
              return;
            } catch (refreshError) {
              if (refreshError is DioException &&
                  connectionFailure(refreshError)) {
                _connectionLost();
                h.reject(refreshError);
                return;
              }
            }
          }
          h.next(e);
        },
      ),
    );
  }
  Future<bool> restore() async {
    userId = await storage.read(key: 'userId');
    if (userId == null) return false;
    local = LocalDatabase(userId!);
    // Open the saved account immediately; network recovery must not block UI.
    unawaited(reconnect());
    return true;
  }

  Future<void> login(Map<String, dynamic> data, {bool register = false}) async {
    final response = await dio.post(
      '/auth/${register ? 'register' : 'login'}',
      data: data,
    );
    await save(Map<String, dynamic>.from(response.data));
    MediaCache.clear();
    VideoMetaCache.clear();
    await local?.close();
    outgoing.clear();
    confirmed.clear();
    _moneyTransfers.clear();
    receipts.clear();
    clearedSequences.clear();
    recalled.clear();
    _checked.clear();
    local = LocalDatabase(userId!);
    connect();
  }

  Future<void> save(Map<String, dynamic> data) async {
    token = data['accessToken'];
    userId = data['userId'];
    await storage.write(key: 'refreshToken', value: data['refreshToken']);
    await storage.write(key: 'userId', value: userId);
    sessionExpired.value = false;
    session.value = userId;
  }

  Future<void> refresh() async {
    if (refreshing != null) return refreshing;
    refreshing = _refresh();
    try {
      await refreshing;
    } on DioException catch (e) {
      if (e.response?.statusCode == 401) _expireSession();
      rethrow;
    } on StateError {
      _expireSession();
      rethrow;
    } finally {
      refreshing = null;
    }
  }

  Future<void> _refresh() async {
    if (sessionExpired.value) throw StateError('Session expired');
    final refresh = await storage.read(key: 'refreshToken');
    if (refresh == null) throw StateError('Session expired');
    final r = await refreshDio.post(
      '$apiUrl/auth/refresh',
      data: {'refreshToken': refresh},
    );
    await save(Map<String, dynamic>.from(r.data));
  }

  void _expireSession() {
    stopping = true;
    _recovery?.cancel();
    _recovery = null;
    socket?.dispose();
    socket = null;
    token = null;
    offline.value = false;
    session.value = null;
    // Preserve the account's local history and outbox for reauthentication.
    sessionExpired.value = true;
  }

  void connect() {
    stopping = true;
    socket?.dispose();
    stopping = false;
    socket = io.io(
      realtimeUrl,
      io.OptionBuilder()
          .setTransports(['websocket'])
          .setAuth({'token': token})
          .disableAutoConnect()
          .enableReconnection()
          .setReconnectionDelay(1000)
          .setReconnectionDelayMax(30000)
          .build(),
    );
    socket!.onConnect((_) {
      offline.value = false;
      _checked.clear();
      flush();
      syncInbox();
      changes.add(null);
    });
    socket!.on('conversation:deleted', (event) async {
      final id = event['conversationId'] as String;
      confirmed.removeWhere((_, m) => m['conversationId'] == id);
      await local?.removeCache('/conversations');
      await local?.removeCache('/conversations/$id');
      await local?.removeCache('messages:$id');
      changes.add(null);
    });
    socket!.on('conversation:updated', (event) async {
      if (event is! Map || event['conversationId'] is! String) return;
      final id = event['conversationId'] as String;
      _checked.remove('/conversations');
      _checked.remove('/conversations/$id');
      // Keep cached settings for offline use; active screens fetch fresh data.
      changes.add(null);
    });
    socket!.on('message:new', (event) async {
      try {
        _checked.clear();
        final message = Map<String, dynamic>.from(event);
        confirmed[message['clientId']] = message;
        messageChanges.add(null);
        await syncing[event['conversationId']];
        await messages(event['conversationId']);
        changes.add(null);
        messageChanges.add(null);
      } catch (_) {}
    });
    for (final name in ['message:delivered', 'message:read']) {
      socket!.on(name, (event) {
        final key = '${event['conversationId']}:${event['userId']}';
        final state = receipts.putIfAbsent(key, () => {});
        final field = name == 'message:read'
            ? 'readSequence'
            : 'deliveredSequence';
        final sequence = event['sequence'] as int;
        if (sequence > (state[field] ?? 0)) state[field] = sequence;
        messageChanges.add(null);
      });
    }
    socket!.on('message:recall', (event) async {
      await applyRecall(event['conversationId'], event['id']);
    });
    socket!.on('money:claimed', (event) async {
      if (event is Map) await applyMoneyClaim(Map<String, dynamic>.from(event));
    });
    socket!.on('money:refunded', (event) async {
      if (event is Map) await applyMoneyClaim(Map<String, dynamic>.from(event));
    });
    for (final name in const [
      'call:offer',
      'call:answer',
      'call:ice-candidate',
      'call:end',
    ]) {
      socket!.on(name, (event) {
        if (event is! Map) return;
        final payload = Map<String, dynamic>.from(event);
        switch (name) {
          case 'call:offer':
            callOffers.add(payload);
          case 'call:answer':
            callAnswers.add(payload);
          case 'call:ice-candidate':
            callIce.add(payload);
          case 'call:end':
            callEnds.add(payload);
        }
      });
    }
    socket!.onDisconnect((_) async {
      if (stopping) return;
      _connectionLost();
      try {
        await refresh();
        socket!.auth = {'token': token};
        socket!.connect();
      } catch (_) {}
    });
    socket!.connect();
  }

  Future<void> applyRecall(
    String conversationId,
    String id, {
    String? at,
  }) async {
    recalled[id] = at ?? recalled[id] ?? DateTime.now().toIso8601String();
    _checked.remove('/conversations');
    messageChanges.add(null);
    final database = local;
    try {
      await database?.transaction(() async {
        final key = 'messages:$conversationId';
        final rows = await database.read(key);
        if (rows is List) {
          await database.cache(key, [
            for (final row in rows) _withRecall(Map<String, dynamic>.from(row)),
          ]);
        }
        await database.removeCache('/conversations');
      });
    } catch (_) {
      // Keep the acknowledged recall visible even if disk storage fails.
    }
    recalls.add(conversationId);
  }

  /// Drops deleted messages from memory and the offline history without
  /// forcing a full conversation reload.
  Future<void> applyDelete(String conversationId, Set<String> ids) async {
    bool gone(Map<String, dynamic> m) =>
        ids.contains(m['id']?.toString()) ||
        ids.contains(m['clientId']?.toString());
    confirmed.removeWhere((_, m) => gone(m));
    outgoing.removeWhere((_, m) => gone(m));
    messageChanges.add(null);
    try {
      final database = local;
      final key = 'messages:$conversationId';
      final rows = await database?.read(key);
      if (rows is List) {
        await database?.cache(key, [
          for (final row in rows)
            if (!gone(Map<String, dynamic>.from(row)))
              Map<String, dynamic>.from(row),
        ]);
      }
      await database?.removeCache('/conversations');
    } catch (_) {}
  }

  Future<void> applyMoneyClaim(Map<String, dynamic> event) async {
    final conversationId = event['conversationId']?.toString();
    final messageId = event['messageId']?.toString();
    if (conversationId == null || messageId == null) return;
    final claims = event['claims'];
    final previous = _moneyTransfers[messageId];
    final transfer = <String, dynamic>{
      ...?previous,
      'status': event['status']?.toString() ?? 'CLAIMED',
      'claimedAt': event['claimedAt']?.toString(),
      'refundedAt': event['refundedAt']?.toString() ?? previous?['refundedAt'],
      'claimedCount': event['claimedCount'] ?? previous?['claimedCount'],
      'recipientCount': event['recipientCount'] ?? previous?['recipientCount'],
      // The POST /claim reply carries the caller's own claim. Socket events do
      // not, so keep the previous copy instead of erasing the opened state.
      if (claims is List && claims.isNotEmpty) 'claims': claims,
    };
    _moneyTransfers[messageId] = transfer;
    Map<String, dynamic> update(Map<String, dynamic> message) =>
        message['id']?.toString() == messageId
        ? {...message, 'moneyTransfer': _moneyOf(message, transfer)}
        : message;

    confirmed.updateAll((_, message) => update(message));
    outgoing.updateAll((_, message) => update(message));
    final database = local;
    try {
      final key = 'messages:$conversationId';
      final cached = await database?.read(key);
      if (cached is List) {
        await database?.cache(key, [
          for (final row in cached) update(Map<String, dynamic>.from(row)),
        ]);
      }
    } catch (_) {}
    messageChanges.add(null);
    changes.add(null);
  }

  Map<String, dynamic> _moneyOf(
    Map<String, dynamic> message,
    Map<String, dynamic> transfer,
  ) {
    final base = message['moneyTransfer'];
    return {if (base is Map) ...Map<String, dynamic>.from(base), ...transfer};
  }

  bool _moneyExpired(Map<String, dynamic> message) {
    final transfer = message['moneyTransfer'];
    if (transfer is! Map || transfer['status'] != 'PENDING') return false;
    final created = DateTime.tryParse(
      (transfer['createdAt'] ?? message['createdAt'] ?? '').toString(),
    );
    return created != null &&
        DateTime.now().difference(created) >= const Duration(hours: 24);
  }

  /// Fetches the latest claim data for a money message so a red packet opened
  /// on another device shows the same state here.
  Future<Map<String, dynamic>> refreshMoneyMessage(
    Map<String, dynamic> message,
  ) async {
    final conversationId = message['conversationId']?.toString();
    final sequence = message['sequence'];
    if (conversationId == null || sequence is! int) return message;
    try {
      final rows = await get(
        '/conversations/$conversationId/messages?before=${sequence + 1}',
        cached: false,
      );
      if (rows is! List) return message;
      for (final row in rows) {
        if (row is! Map || row['id'] != message['id']) continue;
        final fresh = Map<String, dynamic>.from(row);
        final transfer = fresh['moneyTransfer'];
        if (transfer is Map) {
          await applyMoneyClaim({
            'conversationId': conversationId,
            'messageId': fresh['id'],
            'status': transfer['status'],
            'claimedAt': transfer['claimedAt'],
            'refundedAt': transfer['refundedAt'],
            'claimedCount': transfer['claimedCount'],
            'recipientCount': transfer['recipientCount'],
            'splitMode': transfer['splitMode'],
            'claims': transfer['claims'],
          });
        }
        return fresh;
      }
    } catch (_) {
      // Keep the cached copy when the network is unavailable.
    }
    return message;
  }

  Map<String, dynamic> _withRecall(Map<String, dynamic> message) {
    final at = recalled[message['id']];
    if (at == null) return message;
    return {
      ...message,
      'text': '',
      'mediaId': null,
      'media': null,
      'recalledAt': at,
    };
  }

  Future<dynamic> get(String path, {bool cached = true}) async {
    if (!cached) return (await dio.get(path)).data;
    final database = local;
    dynamic saved;
    try {
      saved = await database?.read(path);
    } catch (_) {
      // A storage failure must not prevent an online request.
    }
    if (saved != null) {
      final checked = _checked[path];
      if (checked == null ||
          DateTime.now().difference(checked) > const Duration(seconds: 10)) {
        unawaited(_fetchCached(path, database, saved).catchError((_) => null));
      }
      return saved;
    }
    return _fetchCached(path, database, null);
  }

  Future<dynamic> _fetchCached(
    String path,
    LocalDatabase? database,
    dynamic saved,
  ) async {
    if (_requests.containsKey(path)) return _requests[path];
    final request = _fetchAndStore(path, database, saved);
    _requests[path] = request;
    try {
      return await request;
    } finally {
      _requests.remove(path);
    }
  }

  Future<dynamic> _fetchAndStore(
    String path,
    LocalDatabase? database,
    dynamic saved,
  ) async {
    try {
      if (refreshing != null) await refreshing;
      final data = (await dio.get(path)).data;
      // Never write an old account's response into a newly logged-in account.
      if (database != local) return data;
      _checked[path] = DateTime.now();
      try {
        if (data != null) await database?.cache(path, data);
      } catch (_) {}
      if (saved != null && jsonEncode(saved) != jsonEncode(data)) {
        changes.add(null);
      }
      return data;
    } catch (e) {
      if (connectionFailure(e)) _connectionLost();
      if (database == local &&
          e is DioException &&
          [401, 403, 404].contains(e.response?.statusCode)) {
        await database?.removeCache(path);
        _checked.remove(path);
        if (saved != null) changes.add(null);
      }
      rethrow;
    }
  }

  Future<dynamic> post(String path, Object data) async =>
      (await dio.post(path, data: data)).data;
  Future<dynamic> delete(String path, Object data) async =>
      (await dio.delete(path, data: data)).data;

  Future<dynamic> patch(String path, Object data) async =>
      (await dio.patch(path, data: data)).data;

  Future<void> sendFeedback(String content) async {
    await post('/feedback', {'content': content});
  }

  /// Mirrors a read receipt into the cached conversation list so the red
  /// unread badge clears as soon as the chat is left, without waiting for the
  /// next network refresh.
  Future<void> applyConversationRead(
    String id,
    int sequence, {
    bool clearMarkedUnread = false,
  }) async {
    final cached = await local?.read('/conversations');
    if (cached is! List) return;
    var changed = false;
    for (final conversation in cached) {
      if (conversation is! Map || conversation['id'] != id) continue;
      final members = conversation['members'];
      if (members is! List) continue;
      for (final member in members) {
        if (member is! Map || member['userId'] != userId) continue;
        if (sequence > (member['readSequence'] as int? ?? 0)) {
          member['readSequence'] = sequence;
          changed = true;
        }
        if (clearMarkedUnread && member['markedUnread'] == true) {
          member['markedUnread'] = false;
          changed = true;
        }
      }
    }
    if (!changed) return;
    await local?.cache('/conversations', cached);
    changes.add(null);
  }

  Future<void> applyClearedSequence(String id, int sequence) async {
    if (sequence < (clearedSequences[id] ?? 0)) {
      sequence = clearedSequences[id]!;
    }
    clearedSequences[id] = sequence;
    await local?.cache('clearedSequence:$id', sequence);
    final cached = await local?.read('messages:$id') as List? ?? [];
    await local?.cache(
      'messages:$id',
      cached
          .where((m) => m['sequence'] == null || m['sequence'] > sequence)
          .toList(),
    );
    confirmed.removeWhere(
      (_, m) =>
          m['conversationId'] == id && (m['sequence'] as int? ?? 0) <= sequence,
    );
  }

  Future<void> clearHistory(String id, {bool hide = false}) async {
    final result = await dio.delete(
      '/conversations/$id/history',
      data: {'hide': hide},
    );
    await applyClearedSequence(id, result.data['clearedSequence'] as int);
    await local?.removeCache('/conversations');
    await local?.removeCache('/conversations/$id');
    changes.add(null);
  }

  Future<void> syncInbox() async {
    try {
      final conversations = await get('/conversations', cached: false);
      for (final c in conversations) {
        await messages(c['id']);
      }
      changes.add(null);
      messageChanges.add(null);
    } catch (_) {}
  }

  String messageStatus(Map<String, dynamic> message, List<dynamic> members) {
    if (message['failed'] == true) return 'sendFailed';
    if (message['pending'] == true) return 'sending';
    final sequence = message['sequence'] as int? ?? 0;
    final peers = members.where((m) => m['userId'] != userId).toList();
    bool reached(String field) =>
        peers.isNotEmpty &&
        peers.every((m) {
          final live =
              receipts['${message['conversationId']}:${m['userId']}']?[field] ??
              0;
          return (live > (m[field] ?? 0) ? live : (m[field] ?? 0)) >= sequence;
        });
    if (reached('readSequence')) return 'read';
    if (reached('deliveredSequence')) return 'delivered';
    return 'sent';
  }

  List<Map<String, dynamic>> visibleMessages(
    String id,
    List<Map<String, dynamic>> base,
  ) {
    final rows = <String, Map<String, dynamic>>{};
    for (final m in [...base, ...outgoing.values, ...confirmed.values]) {
      if (m['conversationId'] == id &&
          (m['sequence'] == null ||
              (m['sequence'] as int) > (clearedSequences[id] ?? 0))) {
        final message = _withRecall(m);
        final transfer = _moneyTransfers[message['id']?.toString()];
        rows[m['clientId'] ?? m['id']] = transfer == null
            ? message
            : {...message, 'moneyTransfer': _moneyOf(message, transfer)};
      }
    }
    final result = rows.values.toList();
    result.sort((a, b) {
      if (a['sequence'] != null && b['sequence'] != null) {
        return (a['sequence'] as int).compareTo(b['sequence']);
      }
      if (a['sequence'] != null) return -1;
      if (b['sequence'] != null) return 1;
      return (a['createdAt'] as String).compareTo(b['createdAt']);
    });
    return result;
  }

  Future<void> send(
    String conversation,
    String text, {
    String kind = 'TEXT',
    String? mediaId,
    String? replyToId,
  }) async {
    final payload = {
      'conversationId': conversation,
      'clientId': const Uuid().v4(),
      'kind': kind,
      'text': text,
      'mediaId': ?mediaId,
      'replyToId': ?replyToId,
    };
    final id = payload['clientId']!;
    outgoing[id] = {
      ...payload,
      'id': id,
      'senderId': userId,
      'pending': true,
      'createdAt': DateTime.now().toIso8601String(),
    };
    messageChanges.add(null);
    try {
      await local!.enqueue(payload);
      unawaited(flush());
    } catch (_) {
      outgoing[id]!['failed'] = true;
      messageChanges.add(null);
      rethrow;
    }
  }

  Future<void> flush() async {
    if (flushing || local == null) return;
    flushing = true;
    try {
      while (true) {
        final queue = await local!.pending();
        if (queue.isEmpty) break;
        final p = queue.first;
        try {
          await local!.markFailed(p['clientId'], false);
          outgoing[p['clientId']] = {
            ...p,
            'id': p['clientId'],
            'senderId': userId,
            'pending': true,
            'failed': false,
          };
          messageChanges.add(null);
          final result = Map<String, dynamic>.from(
            await post(
              '/conversations/${p['conversationId']}/messages',
              {...p}
                ..remove('conversationId')
                ..remove('createdAt')
                ..remove('failed'),
            ),
          );
          confirmed[p['clientId']] = result;
          await local!.mergeMessages(p['conversationId'], [result]);
          await local!.remove(p['clientId']);
          outgoing.remove(p['clientId']);
          messageChanges.add(null);
        } catch (_) {
          for (final waiting in await local!.pending()) {
            outgoing[waiting['clientId']]?['failed'] = true;
            await local!.markFailed(waiting['clientId'], true);
          }
          messageChanges.add(null);
          break;
        }
      }
    } finally {
      flushing = false;
      changes.add(null);
    }
  }

  Future<List<Map<String, dynamic>>> messages(String id) async {
    if (syncing.containsKey(id)) return syncing[id]!;
    final future = _messages(id);
    syncing[id] = future;
    try {
      return await future;
    } finally {
      syncing.remove(id);
    }
  }

  Future<List<Map<String, dynamic>>> _messages(String id) async {
    clearedSequences[id] =
        await local?.read('clearedSequence:$id') as int? ?? 0;
    final key = 'messages:$id';
    final old = List<Map<String, dynamic>>.from(
      (await local!.read(key) ?? []).map((e) => Map<String, dynamic>.from(e)),
    );
    // A send acknowledgement can arrive ahead of missing incoming messages.
    // Only a completed history sync may advance this cursor.
    int cursor = await local!.read('cursor:$id') as int? ?? 0;
    try {
      while (true) {
        final batch = List<Map<String, dynamic>>.from(
          (await get(
            '/conversations/$id/messages?after=$cursor',
            cached: false,
          )).map((e) => Map<String, dynamic>.from(e)),
        );
        for (final m in batch) {
          if (outgoing.containsKey(m['clientId']) ||
              confirmed.containsKey(m['clientId'])) {
            confirmed[m['clientId']] = m;
          }
          old.removeWhere((x) => x['id'] == m['id']);
          old.add(m);
          // The server is the source of truth for money state: refresh the
          // overlay so a stale PENDING copy cannot hide a refund or a claim.
          final transfer = m['moneyTransfer'];
          if (transfer is Map) {
            _moneyTransfers[m['id'].toString()] = Map<String, dynamic>.from(
              transfer,
            );
          }
          cursor = m['sequence'];
        }
        if (batch.length < 50) break;
      }
      // Unclaimed money expires after 24 hours on the server. Cached rows can
      // still say PENDING when the app was closed, so pull the latest state
      // once when an expired transfer is on screen.
      if (cursor > 0 && old.any(_moneyExpired)) {
        try {
          final latest = await get(
            '/conversations/$id/messages?before=${cursor + 1}',
            cached: false,
          );
          for (final raw in latest as List) {
            final row = Map<String, dynamic>.from(raw as Map);
            final transfer = row['moneyTransfer'];
            if (transfer is Map) {
              _moneyTransfers[row['id'].toString()] = Map<String, dynamic>.from(
                transfer,
              );
            }
            final index = old.indexWhere((x) => x['id'] == row['id']);
            if (index >= 0) old[index] = row;
          }
        } catch (_) {
          // Keep the cached copy when the network is unavailable.
        }
      }
      await local!.mergeMessages(id, old.map(_withRecall).toList());
      await local!.cache('cursor:$id', cursor);
      for (final m in old) {
        if (outgoing.containsKey(m['clientId'])) {
          confirmed[m['clientId']] = m;
          await local!.remove(m['clientId']);
          outgoing.remove(m['clientId']);
        }
      }
      if (cursor > 0) {
        await post('/conversations/$id/delivered', {'sequence': cursor});
      }
    } catch (_) {
      // Keep the outbox visible even when the first network request fails.
    }
    final pending = (await local!.pending())
        .where((m) => m['conversationId'] == id)
        .map(
          (m) => {
            ...m,
            'id': m['clientId'],
            'senderId': userId,
            'pending': true,
          },
        );
    for (final m in pending) {
      outgoing.putIfAbsent(m['clientId'], () => m);
    }
    return visibleMessages(id, old);
  }

  Future<void> logout() async {
    // Unregister push while the token can still authenticate the request.
    try {
      await onBeforeLogout?.call();
    } catch (_) {}
    try {
      await post('/auth/logout', {});
    } on DioException catch (e) {
      if (e.response?.statusCode != 401) rethrow;
    }
    await clearSession();
  }

  Future<void> clearSession() async {
    MediaCache.clear();
    VideoMetaCache.clear();
    recalled.clear();
    clearedSequences.clear();
    stopping = true;
    _recovery?.cancel();
    _recovery = null;
    _checked.clear();
    _requests.clear();
    offline.value = false;
    socket?.dispose();
    socket = null;
    await local?.clear();
    await local?.close();
    local = null;
    await storage.deleteAll();
    token = null;
    userId = null;
    session.value = null;
    outgoing.clear();
    confirmed.clear();
    _moneyTransfers.clear();
    receipts.clear();
  }

  void dispose() {
    stopping = true;
    _recovery?.cancel();
    socket?.dispose();
    dio.close(force: true);
    refreshDio.close(force: true);
  }
}
