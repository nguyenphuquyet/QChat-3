/// The links the operating system hands the app.
///
/// Android delivers them twice: once as the launch intent of a cold start, and
/// again through `onNewIntent` while the activity is alive (`singleTop`). iOS
/// delivers them through the scene delegate. `qchat://` is the only scheme the
/// builds register; a browsing `NSUserActivity` is accepted too, for a build
/// that one day claims the domain as a Universal Link. `MainActivity.kt` and
/// `SceneDelegate.swift` normalise all of that into one method channel:
///
/// * `initialLink` — asked once, answers the link that launched the app;
/// * `link` — called for every link that arrives while it runs.
///
/// Desktop has no host half, so [start] quietly does nothing there.
library;

import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// The channel `MainActivity` and `SceneDelegate` answer on.
const String qchatLinkChannel = 'qchat/links';

class LinkGateway {
  LinkGateway({MethodChannel channel = const MethodChannel(qchatLinkChannel)})
    : _channel = channel;

  final MethodChannel _channel;
  final _links = StreamController<String>.broadcast();
  bool _started = false;

  /// Every link the host forwards, raw, in the order it arrived.
  Stream<String> get links => _links.stream;

  /// Installs the handler and replays the link that launched the app.
  ///
  /// It is safe to call twice, and it never throws: a host without the channel
  /// (desktop, tests) simply has no links.
  Future<void> start() async {
    if (_started) return;
    _started = true;
    if (kIsWeb) return;
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'link') _forward(call.arguments);
      return null;
    });
    try {
      _forward(await _channel.invokeMethod<String>('initialLink'));
    } on MissingPluginException {
      // Desktop and tests: no native half, nothing to open.
    } on PlatformException {
      // A host that cannot read its launch intent must not break startup.
    }
  }

  void _forward(Object? link) {
    if (link is String && link.isNotEmpty && !_links.isClosed) _links.add(link);
  }

  Future<void> dispose() async {
    _channel.setMethodCallHandler(null);
    await _links.close();
  }
}
