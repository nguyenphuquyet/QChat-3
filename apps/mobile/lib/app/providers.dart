import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/links/link_gateway.dart';
import '../core/network/client.dart';
import '../core/notifications/push_notifications.dart';

final clientProvider = Provider<QChatClient>((ref) {
  final client = QChatClient();
  ref.onDispose(client.dispose);
  return client;
});

/// Firebase Cloud Messaging, wired to the signed-in session. Desktop builds
/// never touch Firebase: [PushNotifications.start] returns immediately.
final pushProvider = Provider<PushNotifications>((ref) {
  final push = PushNotifications(ref.read(clientProvider));
  ref.onDispose(push.dispose);
  return push;
});

/// Deep links: `qchat://…` and the https pages on the QChat domain. The host
/// forwards them from `MainActivity` and `SceneDelegate`; `main.dart` turns them
/// into routes.
final linkGatewayProvider = Provider<LinkGateway>((ref) {
  final gateway = LinkGateway();
  ref.onDispose(gateway.dispose);
  return gateway;
});

typedef AppPreferences = ({String locale, bool dark, bool startMuted});

class Preferences extends Notifier<AppPreferences> {
  late Future<void> ready;
  int revision = 0;
  Future<void> writes = Future.value();
  @override
  AppPreferences build() {
    ready = restore();
    return (locale: 'vi', dark: false, startMuted: false);
  }

  Future<void> restore() async {
    final version = revision;
    try {
      final saved = await SharedPreferences.getInstance();
      if (!ref.mounted || revision != version) return;
      final locale = saved.getString('qchat.locale') ?? 'vi';
      state = (
        locale: ['vi', 'en', 'zh'].contains(locale) ? locale : 'vi',
        dark: saved.getBool('qchat.dark') ?? false,
        startMuted: saved.getBool('qchat.startMuted') ?? false,
      );
    } catch (_) {
      // Defaults remain usable when device storage is unavailable.
    }
  }

  Future<void> save(AppPreferences next) {
    revision++;
    state = next;
    writes = writes.catchError((_) {}).then((_) async {
      try {
        final saved = await SharedPreferences.getInstance();
        await saved.setString('qchat.locale', next.locale);
        await saved.setBool('qchat.dark', next.dark);
        await saved.setBool('qchat.startMuted', next.startMuted);
      } catch (_) {
        // Preferences are a convenience: a broken plugin must not surface as an
        // unhandled error. The in-memory state above already reflects the change.
      }
    });
    return writes;
  }

  Future<void> language(String value) =>
      save((locale: value, dark: state.dark, startMuted: state.startMuted));
  Future<void> appearance(bool value) =>
      save((locale: state.locale, dark: value, startMuted: state.startMuted));
  Future<void> muteOnJoin(bool value) =>
      save((locale: state.locale, dark: state.dark, startMuted: value));
}

final preferencesProvider = NotifierProvider<Preferences, AppPreferences>(
  Preferences.new,
);
