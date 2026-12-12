import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app/qchat_app.dart';
import 'core/window/qchat_window_service.dart';
import 'data/app_model.dart';
import 'data/qchat_models.dart';

Future<void> main(List<String> args) async {
  WidgetsFlutterBinding.ensureInitialized();

  final service = QChatWindowService.instance;
  final arguments = await service.currentArguments();
  await service.initializeWindow(arguments);

  final preferences = await SharedPreferences.getInstance();
  final settings = arguments.kind == QChatWindowKind.settings
      ? QChatSettings.fromJson(
          (arguments.payload['settings'] as Map?)?.cast<String, dynamic>(),
        )
      : AppModel.settingsFrom(preferences);

  final model = AppModel(settings: settings, preferences: preferences);
  final initialPanel = arguments.payload['section'];
  if (initialPanel is String && initialPanel.isNotEmpty) {
    model.settingsPanel = initialPanel;
  }
  final loggedIn =
      arguments.payload['loggedIn'] == true ||
      AppModel.loggedInFrom(preferences);

  runApp(
    QChatWindowApp(
      kind: arguments.kind,
      model: model,
      initiallyLoggedIn: loggedIn,
      primary: arguments.kind != QChatWindowKind.settings,
    ),
  );

  WidgetsBinding.instance.addPostFrameCallback((_) {
    service.reveal();
  });
}
