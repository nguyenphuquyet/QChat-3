/// Turns a QChat link into the in-app route it opens.
///
/// The app answers two link forms and both lead to the same screens:
///
/// * `qchat://user/<qchatId>`, the scheme the QR codes carry. It always works,
///   because it needs neither a domain nor an app signature, and it is the only
///   scheme the Android and iOS builds register.
/// * `https://chat.nguyenphuquyet.online/u/<qchatId>`, a page somebody can paste
///   into a chat or a browser. The page offers the same `qchat://` URL in a
///   button; the parser accepts the https form too, so a link copied from that
///   page still resolves inside the app.
///
/// The parser is pure Dart and knows nothing about the router, so the link
/// grammar is testable without a phone. `main.dart` runs the result through
/// `GoRouter.go`.
library;

/// The web origin a shareable link uses. It follows `REALTIME_URL` — the same
/// define the API client reads — so a self-hosted build answers its own domain
/// instead of QChat's.
const String qchatWebOrigin = String.fromEnvironment(
  'REALTIME_URL',
  defaultValue: 'https://chat.nguyenphuquyet.online',
);

/// Accepted id characters. QChat ids and conversation ids are opaque UUID-ish
/// strings; anything with a separator, a query or a traversal is refused rather
/// than escaped into a route.
final _idPattern = RegExp(r'^[A-Za-z0-9._@-]{1,128}$');

/// The route [uri] opens, or null when the link is not a QChat link.
///
/// [webHost] only exists for tests and for a host that derives its own domain;
/// production reads [qchatWebOrigin].
String? qchatLinkRoute(Uri uri, {String? webHost}) {
  final scheme = uri.scheme.toLowerCase();
  if (scheme == 'qchat') return _schemeRoute(uri);
  if (scheme != 'https' && scheme != 'http') return null;
  final host = webHost ?? Uri.parse(qchatWebOrigin).host;
  if (uri.host.toLowerCase() != host.toLowerCase()) return null;
  return _webRoute(uri);
}

/// `qchat://<kind>/<id>` — the scheme half of the grammar.
String? _schemeRoute(Uri uri) {
  final segments = _segments(uri);
  switch (uri.host.toLowerCase()) {
    case 'user':
      return _user(segments);
    case 'chat':
    case 'group':
      return _chat(segments);
    case 'miniapp':
      return _miniApp(uri, segments);
    case 'pay':
      return _pay(segments);
    case 'moments':
      return _moments(uri);
    case 'scan':
      return '/scan';
    case 'settings':
      return _settings(segments);
    case 'profile':
      return '/profile';
    case 'friends':
      return '/friends';
    case 'stickers':
      return _stickers(segments);
    case 'media':
      final id = _at(segments, 0);
      return id == null ? null : '/media/${Uri.encodeComponent(id)}';
    default:
      return null;
  }
}

/// `https://<host>/<kind>/<id>` — the shareable half of the grammar. The shapes
/// are deliberately short (`/u/`, not `/user/`) because people type them.
String? _webRoute(Uri uri) {
  final segments = _segments(uri);
  if (segments.isEmpty) return null;
  switch (segments.first.toLowerCase()) {
    case 'u':
    case 'user':
      return _user(segments.sublist(1));
    case 'chat':
    case 'group':
    case 'g':
      return _chat(segments.sublist(1));
    case 'miniapp':
    case 'miniapps':
      return _miniApp(uri, segments.sublist(1));
    case 'pay':
      return _pay(segments.sublist(1));
    case 'moments':
      return _moments(uri);
    case 'scan':
      return '/scan';
    case 'settings':
      return _settings(segments.sublist(1));
    case 'profile':
      return '/profile';
    case 'friends':
      return '/friends';
    case 'stickers':
      return _stickers(segments.sublist(1));
    case 'media':
      final id = _at(segments, 1);
      return id == null ? null : '/media/${Uri.encodeComponent(id)}';
    default:
      return null;
  }
}

String? _user(List<String> segments) {
  final id = _at(segments, 0);
  // The route reads the QChat id from `q`, not from the path: the path form is
  // the internal account id, which a shared link never carries.
  return id == null ? null : '/user?q=${Uri.encodeQueryComponent(id)}&from=qr';
}

String? _chat(List<String> segments) {
  final id = _at(segments, 0);
  return id == null ? null : '/chat/${Uri.encodeComponent(id)}';
}

/// `/miniApps/<appId>` with `channel` kept, so a developer link
/// (`qchat://miniapp/<appId>?channel=dev`) opens the same detail page the store
/// opens and the channel survives the hop.
String? _miniApp(Uri uri, List<String> segments) {
  final appId = _at(segments, 0);
  if (appId == null) return null;
  final channel = uri.queryParameters['channel'];
  final route = '/miniApps/${Uri.encodeComponent(appId)}';
  return channel == null || channel.isEmpty
      ? route
      : '$route?channel=${Uri.encodeQueryComponent(channel)}';
}

/// The payment QR carries a QChat id, which is exactly what the transfer screen
/// posts as the recipient.
String? _pay(List<String> segments) {
  final id = _at(segments, 0);
  return id == null
      ? null
      : '/payments/transfer?to=${Uri.encodeQueryComponent(id)}';
}

String? _moments(Uri uri) {
  final author = uri.queryParameters['authorId'];
  return author == null || author.isEmpty
      ? '/moments'
      : '/moments?authorId=${Uri.encodeQueryComponent(author)}';
}

String? _settings(List<String> segments) {
  final kind = _at(segments, 0);
  return kind == null ? '/settings' : '/settings/${Uri.encodeComponent(kind)}';
}

String? _stickers(List<String> segments) {
  final id = _at(segments, 0);
  return id == null ? '/stickers' : '/stickers/${Uri.encodeComponent(id)}';
}

List<String> _segments(Uri uri) =>
    uri.pathSegments.where((segment) => segment.isNotEmpty).toList();

String? _at(List<String> segments, int index) {
  if (index >= segments.length) return null;
  final value = segments[index];
  return _idPattern.hasMatch(value) ? value : null;
}
