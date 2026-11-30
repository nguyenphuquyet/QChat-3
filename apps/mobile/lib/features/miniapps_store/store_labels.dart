import 'package:flutter/widgets.dart';

import '../../core/localization/strings.dart';

/// Localized category name, falling back to the raw value for a category this
/// build does not translate yet.
///
/// The store returns the developer's category as a free string; the label is a
/// presentation concern, so an unknown value is shown as-is rather than hidden.
String storeCategoryLabel(BuildContext context, String category) {
  if (category.isEmpty) return '';
  final key = 'miniAppsCat${category[0].toUpperCase()}${category.substring(1)}';
  final label = tr(context, key);
  return label == key
      ? '${category[0].toUpperCase()}${category.substring(1)}'
      : label;
}

/// The catalog label for a declared permission id, or the id itself when this
/// build does not translate it yet.
String miniAppPermissionLabel(BuildContext context, String permission) {
  final key = switch (permission) {
    'toast' => 'permissionToast',
    'user.profile' => 'permissionUserProfile',
    'media.choose' => 'permissionMediaChoose',
    'share' => 'permissionShare',
    'storage' => 'permissionStorage',
    'qchat.api' => 'permissionQchatApi',
    'network' => 'permissionNetwork',
    _ => null,
  };
  if (key == null) return permission;
  final label = tr(context, key);
  return label == key ? permission : label;
}
