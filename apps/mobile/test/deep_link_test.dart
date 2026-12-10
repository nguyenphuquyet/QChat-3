import 'package:flutter_test/flutter_test.dart';
import 'package:qchat/core/links/deep_link.dart';

/// The link grammar in one place: every entry here is a link a user can receive
/// and the screen it must open. `main.dart` routes the result, and the host
/// registration in `AndroidManifest.xml` / `Info.plist` only has to make the OS
/// deliver the link.
void main() {
  const host = 'chat.nguyenphuquyet.online';

  String? route(String link) => qchatLinkRoute(Uri.parse(link), webHost: host);

  group('qchat scheme', () {
    test('a profile link opens the QChat id lookup used by the scanner', () {
      expect(route('qchat://user/abc123'), '/user?q=abc123&from=qr');
    });

    test('chat and group links open the conversation', () {
      expect(route('qchat://chat/2f5c1a3e-0000'), '/chat/2f5c1a3e-0000');
      expect(route('qchat://group/2f5c1a3e-0000'), '/chat/2f5c1a3e-0000');
    });

    test('a Mini App link keeps the channel it names', () {
      expect(route('qchat://miniapp/qchat.hello'), '/miniApps/qchat.hello');
      expect(
        route('qchat://miniapp/qchat.hello?channel=dev'),
        '/miniApps/qchat.hello?channel=dev',
      );
    });

    test('a payment link starts a transfer to that QChat id', () {
      expect(route('qchat://pay/abc123'), '/payments/transfer?to=abc123');
    });

    test('the remaining screens resolve', () {
      expect(route('qchat://moments'), '/moments');
      expect(
        route('qchat://moments?authorId=abc123'),
        '/moments?authorId=abc123',
      );
      expect(route('qchat://scan'), '/scan');
      expect(route('qchat://settings'), '/settings');
      expect(route('qchat://settings/display'), '/settings/display');
      expect(route('qchat://profile'), '/profile');
      expect(route('qchat://friends'), '/friends');
      expect(route('qchat://stickers/pack-1'), '/stickers/pack-1');
      expect(route('qchat://media/m-1'), '/media/m-1');
    });
  });

  group('https links', () {
    test('shareable pages map to the same screens as the scheme', () {
      expect(route('https://$host/u/abc123'), '/user?q=abc123&from=qr');
      expect(route('https://$host/chat/2f5c1a3e-0000'), '/chat/2f5c1a3e-0000');
      expect(route('https://$host/pay/abc123'), '/payments/transfer?to=abc123');
      expect(route('https://$host/moments'), '/moments');
      expect(route('https://$host/scan'), '/scan');
      expect(route('https://$host/settings'), '/settings');
      expect(route('https://$host/settings/display'), '/settings/display');
      expect(route('https://$host/profile'), '/profile');
      expect(route('https://$host/friends'), '/friends');
      expect(route('https://$host/stickers/pack-1'), '/stickers/pack-1');
      expect(route('https://$host/media/m-1'), '/media/m-1');
      expect(route('https://$host/g/2f5c1a3e-0000'), '/chat/2f5c1a3e-0000');
    });

    test('the store detail is reachable cold', () {
      expect(
        route('https://$host/miniapp/qchat.hello'),
        '/miniApps/qchat.hello',
      );
      expect(
        route('https://$host/miniApps/qchat.hello?channel=dev'),
        '/miniApps/qchat.hello?channel=dev',
      );
    });

    test('another host is not a QChat link', () {
      expect(route('https://example.com/u/abc123'), isNull);
    });

    test('a page that is not a link is ignored', () {
      expect(route('https://$host/'), isNull);
      expect(route('https://$host/developer'), isNull);
      expect(route('https://$host/api/health'), isNull);
    });
  });

  group('refusals', () {
    test('other schemes are not ours', () {
      expect(route('http://$host/u/abc123'), '/user?q=abc123&from=qr');
      expect(route('ftp://$host/u/abc123'), isNull);
      expect(route('https://$host/u/abc123?x=1'), '/user?q=abc123&from=qr');
    });

    test('a missing or malformed id opens nothing', () {
      expect(route('qchat://user'), isNull);
      expect(route('qchat://chat'), isNull);
      expect(route('qchat://pay'), isNull);
      expect(route('https://$host/u/'), isNull);
      expect(route('https://$host/chat/%2e%2e'), isNull);
    });

    test('an id with a separator cannot climb out of its route', () {
      expect(route('qchat://user/a%2Fb'), isNull);
      expect(route('qchat://user/..'), isNull);
      expect(route('https://$host/u/a%2Fb'), isNull);
    });

    test('an unknown kind is ignored instead of guessing a screen', () {
      expect(route('qchat://unknown/abc'), isNull);
      expect(route('https://$host/unknown/abc'), isNull);
    });
  });
}
