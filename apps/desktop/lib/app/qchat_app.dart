import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/cupertino.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import '../core/design/qchat_widgets.dart';
import '../core/media/qchat_media.dart';
import '../core/theme/qchat_colors.dart';
import '../core/theme/qchat_theme.dart';
import '../core/window/qchat_window_service.dart';
import '../core/localization/strings.dart';
import '../data/app_model.dart';
import '../data/qchat_models.dart';
import '../features/login/login_window.dart';
import '../features/settings/settings_window.dart';
import '../features/shell/main_shell.dart';

/// Makes the single [AppModel] available to the whole window.
class QChatAppScope extends InheritedNotifier<AppModel> {
  const QChatAppScope({
    super.key,
    required AppModel model,
    required super.child,
  }) : super(notifier: model);

  static AppModel of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<QChatAppScope>();
    assert(scope != null, 'QChatAppScope is missing above this widget');
    return scope!.notifier!;
  }

  static AppModel read(BuildContext context) {
    final scope = context.getInheritedWidgetOfExactType<QChatAppScope>();
    assert(scope != null, 'QChatAppScope is missing above this widget');
    return scope!.notifier!;
  }
}

/// Root of one native window. Each window gets its own Flutter engine and its
/// own [AppModel]; settings windows talk to the main window over
/// [QChatSettingsChannel].
class QChatWindowApp extends StatefulWidget {
  const QChatWindowApp({
    super.key,
    required this.kind,
    required this.model,
    required this.initiallyLoggedIn,
    this.primary = true,
  });

  final QChatWindowKind kind;
  final AppModel model;
  final bool initiallyLoggedIn;
  final bool primary;

  @override
  State<QChatWindowApp> createState() => _QChatWindowAppState();
}

class _QChatWindowAppState extends State<QChatWindowApp>
    with WidgetsBindingObserver {
  late bool _lastDark = widget.model.isDark;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.model.addListener(_onModelChanged);
  }

  @override
  void dispose() {
    widget.model.removeListener(_onModelChanged);
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  void _onModelChanged() {
    final dark = widget.model.isDark;
    if (dark != _lastDark) {
      _lastDark = dark;
      unawaited(QChatWindowService.instance.applyTheme(dark));
    }
    setState(() {});
  }

  @override
  void didChangePlatformBrightness() {
    if (widget.model.settings.appearance == QChatAppearance.automatic) {
      setState(() {});
    }
  }

  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final dark = model.isDark;
    return QChatAppScope(
      model: model,
      child: QChatTheme(
        dark: dark,
        fontScale: model.settings.fontScale,
        child: WidgetsApp(
          title: 'QChat',
          color: dark ? QChatColors.darkCanvas : QChatColors.canvas,
          debugShowCheckedModeBanner: false,
          locale: const Locale('en'),
          supportedLocales: const [Locale('en'), Locale('vi'), Locale('zh')],
          localizationsDelegates: const [
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          // WidgetsApp needs this to turn `home` into a route; without it the
          // first frame throws and the native window stays empty.
          pageRouteBuilder: <T>(
            RouteSettings settings,
            WidgetBuilder builder,
          ) => CupertinoPageRoute<T>(settings: settings, builder: builder),
          builder: (context, child) {
            return QChatMediaScope(
              load: _mediaLoader(model),
              child: QChatTheme(
                dark: dark,
                fontScale: model.settings.fontScale,
                language: model.settings.language.code,
                child: child ?? const SizedBox.shrink(),
              ),
            );
          },
          home: switch (widget.kind) {
            QChatWindowKind.settings => SettingsWindow(
              settings: model.settings,
              userName: model.selfName,
              dark: dark,
              initialPanel: model.settingsPanel,
            ),
            QChatWindowKind.login => LoginWindow(
              initiallyDark: dark,
              onSignIn: model.signIn,
              onRegister: model.register,
              onAuthenticated: ({bool transferOnly = false}) =>
                  _finishStandaloneLogin(model, transferOnly: transferOnly),
            ),
            QChatWindowKind.main => _MainWindowHost(
              model: model,
              initiallyLoggedIn: widget.initiallyLoggedIn,
              primary: widget.primary,
            ),
          },
        ),
      ),
    );
  }

  QChatMediaLoader _mediaLoader(AppModel model) {
    if (widget.kind == QChatWindowKind.settings) return _settingsMedia;
    return model.loadMedia;
  }

  /// The Settings window has no API session, so it asks the main window for the
  /// avatar bytes over the settings channel.
  static Future<Uint8List?> _settingsMedia(String id) async {
    if (id.isEmpty) return null;
    final result = await QChatSettingsChannel.call('media', {'id': id});
    final encoded = result['base64']?.toString() ?? '';
    if (encoded.isEmpty) return null;
    try {
      return base64Decode(encoded);
    } catch (_) {
      return null;
    }
  }

  Future<void> _finishStandaloneLogin(
    AppModel model, {
    bool transferOnly = false,
  }) async {
    await model.setLoggedIn(true);
    await QChatWindowService.instance.openWindow(
      QChatWindowArguments(
        kind: QChatWindowKind.main,
        dark: model.isDark,
        payload: {'loggedIn': true, 'transferOnly': transferOnly},
      ),
    );
    await QChatWindowService.instance.close();
  }
}

class _MainWindowHost extends StatefulWidget {
  const _MainWindowHost({
    required this.model,
    required this.initiallyLoggedIn,
    required this.primary,
  });

  final AppModel model;
  final bool initiallyLoggedIn;
  final bool primary;

  @override
  State<_MainWindowHost> createState() => _MainWindowHostState();
}

class _MainWindowHostState extends State<_MainWindowHost> {
  late bool _loggedIn = widget.initiallyLoggedIn;

  @override
  void initState() {
    super.initState();
    unawaited(
      QChatSettingsChannel.host(
        widget.model.applySettingsJson,
        onLogout: _logout,
        onClearChats: () async => widget.model.clearAllChats(),
        onCall: widget.model.settingsCall,
      ),
    );
    if (_loggedIn) {
      widget.model.startSync();
    } else {
      // First launch with no session: use the compact login window, exactly
      // like the dedicated login window, until credentials are accepted.
      unawaited(QChatWindowService.instance.setLoginLayout());
    }
  }

  @override
  void dispose() {
    widget.model.stopSync();
    super.dispose();
  }

  Future<void> _authenticate({bool transferOnly = false}) async {
    final model = widget.model;
    await model.setLoggedIn(true);
    model.transferOnly = transferOnly;
    if (transferOnly) {
      model.selectedChatId = 'file-transfer';
      model.section = AppSection.chats;
    }
    model.startSync();
    final chat = model.selectedConversation;
    if (chat != null) unawaited(model.loadMessages(chat.id));
    if (mounted) setState(() => _loggedIn = true);
    await QChatWindowService.instance.promoteToMainWindow();
  }

  Future<void> _logout() async {
    final model = widget.model;
    await model.signOut();
    await QChatWindowService.instance.setLoginLayout();
    if (mounted) setState(() => _loggedIn = false);
  }

  Future<void> _openSettings([String? section]) async {
    final model = widget.model;
    final controller = await QChatWindowService.instance.openWindow(
      QChatWindowArguments(
        kind: QChatWindowKind.settings,
        dark: model.isDark,
        payload: {
          'settings': model.settings.toJson(),
          'userName': model.selfName,
          'dark': model.isDark,
          'section': section ?? 'account',
          'title': tr(context, 'Settings'),
        },
      ),
    );
    if (controller == null) {
      if (mounted) {
        showQChatToast(
          context,
          tr(context, 'The settings window could not be opened.'),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_loggedIn) {
      return LoginWindow(
        initiallyDark: widget.model.isDark,
        onSignIn: widget.model.signIn,
        onRegister: widget.model.register,
        onAuthenticated: _authenticate,
      );
    }
    return MainShell(onLogout: _logout, onOpenSettings: _openSettings);
  }
}
