import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app/qchat_app.dart';
import 'core/window/qchat_window_service.dart';
import 'data/app_model.dart';
import 'data/qchat_api.dart';
import 'data/qchat_models.dart';
import 'data/qchat_socket.dart';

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

  final api = QChatApi(preferences: preferences);
  final socket = QChatSocket();
  final model = AppModel(
    settings: settings,
    preferences: preferences,
    api: api,
    socket: socket,
  );
  final initialPanel = arguments.payload['section'];
  if (initialPanel is String && initialPanel.isNotEmpty) {
    model.settingsPanel = initialPanel;
  }
  final profileName = arguments.payload['userName'];
  if (profileName is String && profileName.isNotEmpty) {
    model.profileName = profileName;
  }

  // A settings window never reads chats; only the main and login windows
  // restore the account token and load the inbox from the server.
  var loggedIn = false;
  if (arguments.kind != QChatWindowKind.settings) {
    loggedIn = await api.restore() || arguments.payload['loggedIn'] == true;
    if (loggedIn) unawaited(model.refreshFromServer());
  }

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
