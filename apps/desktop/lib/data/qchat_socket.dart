import 'dart:async';

import 'package:socket_io_client/socket_io_client.dart' as io;

/// Socket.io connection to the QChat realtime gateway.
///
/// The mobile app uses the same events (`message:new`, `message:read`,
/// `message:recall`, `conversation:updated`, ...). The desktop listens so a
/// message sent from a phone appears immediately instead of waiting for the
/// 5 second poll.
class QChatSocket {
  io.Socket? _socket;
  String _url = '';
  String _token = '';

  final _messages = StreamController<Map<String, dynamic>>.broadcast();
  final _receipts = StreamController<QChatReceipt>.broadcast();
  final _recalls = StreamController<Map<String, dynamic>>.broadcast();
  final _conversations = StreamController<QChatConversationEvent>.broadcast();
  final _claims = StreamController<Map<String, dynamic>>.broadcast();
  final _connection = StreamController<bool>.broadcast();

  Stream<Map<String, dynamic>> get messages => _messages.stream;
  Stream<QChatReceipt> get receipts => _receipts.stream;
  Stream<Map<String, dynamic>> get recalls => _recalls.stream;
  Stream<QChatConversationEvent> get conversations => _conversations.stream;
  Stream<Map<String, dynamic>> get claims => _claims.stream;
  Stream<bool> get connection => _connection.stream;

  bool get connected => _socket?.connected ?? false;

  void connect({required String url, required String token}) {
    if (_socket != null && _url == url && _token == token && connected) return;
    disconnect();
    _url = url;
    _token = token;
    final socket = io.io(
      url,
      io.OptionBuilder()
          .setTransports(['websocket'])
          .setAuth({'token': token})
          .enableReconnection()
          .setReconnectionDelay(1000)
          .setReconnectionDelayMax(15000)
          .build(),
    );
    _socket = socket;
    socket.onConnect((_) => _connection.add(true));
    socket.onDisconnect((_) => _connection.add(false));
    socket.onConnectError((_) => _connection.add(false));
    socket.on('message:new', (data) {
      final row = _map(data);
      if (row != null) _messages.add(row);
    });
    socket.on('message:read', (data) {
      final row = _map(data);
      if (row != null) _receipts.add(QChatReceipt(row, read: true));
    });
    socket.on('message:delivered', (data) {
      final row = _map(data);
      if (row != null) _receipts.add(QChatReceipt(row, read: false));
    });
    socket.on('message:recall', (data) {
      final row = _map(data);
      if (row != null) _recalls.add(row);
    });
    socket.on('conversation:updated', (data) {
      final row = _map(data);
      final id = row?['conversationId']?.toString();
      if (id != null && id.isNotEmpty) {
        _conversations.add(QChatConversationEvent(id, deleted: false));
      }
    });
    socket.on('conversation:deleted', (data) {
      final row = _map(data);
      final id = row?['conversationId']?.toString();
      if (id != null && id.isNotEmpty) {
        _conversations.add(QChatConversationEvent(id, deleted: true));
      }
    });
    socket.on('money:claimed', (data) {
      final row = _map(data);
      if (row != null) _claims.add(row);
    });
    socket.on('money:refunded', (data) {
      final row = _map(data);
      if (row != null) _claims.add(row);
    });
  }

  void disconnect() {
    final socket = _socket;
    _socket = null;
    if (socket != null) {
      socket.dispose();
    }
  }

  void dispose() {
    disconnect();
    _messages.close();
    _receipts.close();
    _recalls.close();
    _conversations.close();
    _claims.close();
    _connection.close();
  }

  static Map<String, dynamic>? _map(dynamic data) {
    if (data is Map) return Map<String, dynamic>.from(data);
    return null;
  }
}

class QChatReceipt {
  const QChatReceipt(this.data, {required this.read});

  final Map<String, dynamic> data;
  final bool read;

  String get conversationId => data['conversationId']?.toString() ?? '';
  String get userId => data['userId']?.toString() ?? '';
  int get sequence => data['sequence'] is int ? data['sequence'] as int : 0;
}

class QChatConversationEvent {
  const QChatConversationEvent(this.id, {required this.deleted});

  final String id;
  final bool deleted;
}
