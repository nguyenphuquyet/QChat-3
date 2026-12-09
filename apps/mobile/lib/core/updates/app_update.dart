import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../design_system/dialogs.dart';
import '../localization/strings.dart';
import '../network/client.dart';

/// One release the admin console published for this platform.
class AppUpdate {
  const AppUpdate({
    required this.version,
    required this.build,
    required this.force,
    required this.url,
    required this.notes,
  });

  final String version;
  final int build;
  final bool force;
  final String url;
  final String notes;

  /// Ask the server whether this installation is behind.
  ///
  /// The endpoint is public: the dialog must be able to appear on the sign-in
  /// screen too. A network or parse failure silently means "no update", so a
  /// flaky connection never blocks the app.
  static Future<AppUpdate?> check() async {
    if (kIsWeb) return null;
    final platform = switch (defaultTargetPlatform) {
      TargetPlatform.android => 'android',
      TargetPlatform.iOS => 'ios',
      _ => null,
    };
    if (platform == null) return null;
    try {
      final info = await PackageInfo.fromPlatform();
      final dio = Dio(
        BaseOptions(
          baseUrl: apiUrl,
          connectTimeout: const Duration(seconds: 8),
          receiveTimeout: const Duration(seconds: 8),
        ),
      );
      final response = await dio.get<dynamic>(
        '/app/update',
        queryParameters: {
          'platform': platform,
          'version': info.version,
          'build': int.tryParse(info.buildNumber) ?? 0,
        },
      );
      final data = response.data;
      if (data is! Map || data['updateAvailable'] != true) return null;
      final latest = data['latest'];
      if (latest is! Map) return null;
      final url = (latest['url'] as String? ?? '').trim();
      if (url.isEmpty) return null;
      return AppUpdate(
        version: latest['version'] as String? ?? info.version,
        build: latest['build'] as int? ?? 0,
        force: latest['force'] == true,
        url: url,
        notes: latest['notes'] as String? ?? '',
      );
    } catch (_) {
      return null;
    }
  }
}

/// Show the update dialog. A forced release cannot be dismissed and keeps the
/// dialog open after "Cập nhật ngay", so the only way forward is the store link.
Future<void> showAppUpdateDialog(BuildContext context, AppUpdate update) {
  final notes = update.notes.trim();
  final message = [
    tr(context, 'updateMessage').replaceAll('{version}', update.version),
    if (notes.isNotEmpty) notes,
    if (update.force) tr(context, 'updateRequired'),
  ].join('\n\n');
  return showQChatDialog<void>(
    context,
    title: tr(context, 'updateTitle'),
    message: message,
    barrierDismissible: !update.force,
    canPop: !update.force,
    actions: [
      if (!update.force)
        QChatDialogAction(label: tr(context, 'updateLater')),
      QChatDialogAction(
        label: tr(context, 'updateNow'),
        primary: true,
        closeOnPressed: !update.force,
        onPressed: () {
          unawaited(
            launchUrl(
              Uri.parse(update.url),
              mode: LaunchMode.externalApplication,
            ).catchError((_) => false),
          );
        },
      ),
    ],
  );
}
