import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// Android refuses an APK whose `<queries>` intent carries two
/// `<data android:scheme>` elements: `ParsingPackageUtils` answers "intent tag
/// may have at most one data scheme", and the installer reports the whole APK
/// as `INSTALL_PARSE_FAILED_MANIFEST_MALFORMED`. Nothing in the Gradle or
/// Flutter build catches it — the APK builds green and only fails on a phone —
/// so the manifest is checked here instead.
void main() {
  final manifest = File('android/app/src/main/AndroidManifest.xml');

  String readManifest() {
    expect(
      manifest.existsSync(),
      isTrue,
      reason: 'run flutter test from apps/mobile so the manifest path resolves',
    );
    // Comments may mention elements; they must not count as declarations.
    return manifest.readAsStringSync().replaceAll(RegExp(r'<!--[\s\S]*?-->'), '');
  }

  List<String> queriesIntents(String body) {
    final queries = RegExp(r'<queries>([\s\S]*?)</queries>').firstMatch(body);
    expect(queries, isNotNull, reason: 'the manifest declares <queries>');
    return RegExp(r'<intent>([\s\S]*?)</intent>')
        .allMatches(queries!.group(1)!)
        .map((match) => match.group(1)!)
        .toList();
  }

  test('every <queries> intent declares at most one data scheme', () {
    final intents = queriesIntents(readManifest());
    expect(intents, isNotEmpty);
    for (final intent in intents) {
      final schemes = RegExp(r'<data\b[^>]*android:scheme=')
          .allMatches(intent)
          .length;
      expect(
        schemes,
        lessThanOrEqualTo(1),
        reason: 'one <intent> per <data android:scheme>; Android rejects the '
            'APK at install time otherwise:\n$intent',
      );
    }
  });

  test('the browser query still covers http and https', () {
    final body = readManifest();
    expect(body, contains('android:scheme="https"'));
    expect(body, contains('android:scheme="http"'));
  });

  test('no intent-filter declares two data schemes', () {
    // The platform rule is not limited to <queries>: an activity filter with two
    // schemes fails the same way, with the same unreadable install error.
    final body = readManifest();
    final filters = RegExp(
      r'<intent-filter[^>]*>([\s\S]*?)</intent-filter>',
    ).allMatches(body).map((match) => match.group(1)!).toList();
    expect(filters, isNotEmpty);
    for (final filter in filters) {
      final schemes = RegExp(r'<data\b[^>]*android:scheme=')
          .allMatches(filter)
          .length;
      expect(schemes, lessThanOrEqualTo(1), reason: filter);
    }
  });

  test('MainActivity answers the qchat scheme and the https App Link', () {
    final body = readManifest();
    final activity = RegExp(
      r'<activity[\s\S]*?android:name="\.MainActivity"[\s\S]*?</activity>',
    ).firstMatch(body)?.group(0);
    expect(activity, isNotNull);
    final filters = RegExp(
      r'<intent-filter[^>]*>([\s\S]*?)</intent-filter>',
    ).allMatches(activity!).map((match) => match.group(0)!).toList();

    final custom = filters.where(
      (filter) => filter.contains('android:scheme="qchat"'),
    );
    expect(custom, hasLength(1), reason: 'the QR scheme must be registered');
    expect(custom.single, contains('android.intent.category.BROWSABLE'));
    expect(custom.single, contains('android.intent.category.DEFAULT'));

    final appLink = filters.firstWhere(
      (filter) => filter.contains('android:scheme="https"'),
    );
    expect(appLink, contains('android:autoVerify="true"'));
    expect(
      appLink,
      contains('android:host="chat.nguyenphuquyet.online"'),
    );
    for (final prefix in [
      '/u/',
      '/chat/',
      '/group/',
      '/g/',
      '/miniapp/',
      '/miniApps/',
      '/pay/',
      '/moments',
      '/scan',
      '/settings',
      '/profile',
      '/friends',
      '/stickers',
      '/media/',
    ]) {
      expect(
        appLink,
        contains('android:pathPrefix="$prefix"'),
        reason: 'the App Link filter covers $prefix',
      );
    }
  });
}
