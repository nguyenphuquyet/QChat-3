import 'dart:typed_data';

import 'package:flutter/widgets.dart';

/// Loads the bytes of a QChat media id (avatars, wallpapers, moment photos).
///
/// The shell installs one loader per window: the main window resolves ids
/// through `QChatApi`, the Settings window asks the main window over the
/// settings channel because it has no API session of its own.
typedef QChatMediaLoader = Future<Uint8List?> Function(String id);

/// Provides the window's [QChatMediaLoader] to every avatar and image below it.
class QChatMediaScope extends InheritedWidget {
  const QChatMediaScope({super.key, required this.load, required super.child});

  final QChatMediaLoader load;

  static QChatMediaLoader of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<QChatMediaScope>()?.load ??
      _missing;

  static Future<Uint8List?> _missing(String id) async => null;

  @override
  bool updateShouldNotify(QChatMediaScope oldWidget) => oldWidget.load != load;
}

/// Process-wide byte cache for media ids, shared by every window engine in the
/// same process. Avatars repeat in the inbox, the chat header and the contact
/// list, so one download per id is enough.
class QChatMediaCache {
  static final Map<String, Uint8List> _memory = {};
  static final Map<String, Future<Uint8List?>> _pending = {};
  static int _total = 0;
  static const _limit = 48 * 1024 * 1024;

  static Uint8List? peek(String id) => _memory[id];

  static Future<Uint8List?> load(String id, QChatMediaLoader loader) {
    if (id.isEmpty) return Future.value();
    final cached = _memory[id];
    if (cached != null) return Future.value(cached);
    final pending = _pending[id];
    if (pending != null) return pending;
    final future = loader(id)
        .then<Uint8List?>((bytes) {
          if (bytes != null && bytes.isNotEmpty) _put(id, bytes);
          return bytes;
        })
        .catchError((Object _) => null);
    _pending[id] = future;
    future.whenComplete(() => _pending.remove(id));
    return future;
  }

  static void _put(String id, Uint8List bytes) {
    _memory.remove(id);
    while (_total + bytes.length > _limit && _memory.isNotEmpty) {
      final first = _memory.keys.first;
      _total -= _memory.remove(first)?.length ?? 0;
    }
    _memory[id] = bytes;
    _total += bytes.length;
  }

  static void clear() {
    _memory.clear();
    _pending.clear();
    _total = 0;
  }
}

/// Draws the media behind [id] once its bytes arrive, showing [placeholder]
/// until then and [error] when the server has nothing to return.
class QChatMediaImage extends StatefulWidget {
  const QChatMediaImage({
    super.key,
    required this.id,
    this.fit = BoxFit.cover,
    this.placeholder,
    this.error,
  });

  final String id;
  final BoxFit fit;
  final Widget? placeholder;
  final Widget? error;

  @override
  State<QChatMediaImage> createState() => _QChatMediaImageState();
}

class _QChatMediaImageState extends State<QChatMediaImage> {
  Future<Uint8List?>? _future;
  String _requested = '';

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_requested != widget.id) _start();
  }

  @override
  void didUpdateWidget(QChatMediaImage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.id != widget.id) _start();
  }

  void _start() {
    _requested = widget.id;
    _future = QChatMediaCache.load(widget.id, QChatMediaScope.of(context));
  }

  @override
  Widget build(BuildContext context) {
    final future = _future;
    if (future == null) return widget.placeholder ?? const SizedBox.shrink();
    return FutureBuilder<Uint8List?>(
      future: future,
      builder: (context, snapshot) {
        final bytes = snapshot.data;
        if (bytes == null || bytes.isEmpty) {
          return snapshot.connectionState == ConnectionState.done
              ? widget.error ?? widget.placeholder ?? const SizedBox.shrink()
              : widget.placeholder ?? const SizedBox.shrink();
        }
        return Image.memory(
          bytes,
          fit: widget.fit,
          gaplessPlayback: true,
          errorBuilder: (context, error, stack) =>
              widget.error ?? widget.placeholder ?? const SizedBox.shrink(),
        );
      },
    );
  }
}
