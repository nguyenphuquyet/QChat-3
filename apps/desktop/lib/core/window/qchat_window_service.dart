import 'dart:convert';
import 'dart:io';

import 'package:desktop_multi_window/desktop_multi_window.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_acrylic/flutter_acrylic.dart';
import 'package:window_manager/window_manager.dart';

import '../theme/qchat_colors.dart';

enum QChatWindowKind { main, login, settings }

class QChatWindowArguments {
  const QChatWindowArguments({
    required this.kind,
    this.dark = false,
    this.payload = const <String, dynamic>{},
  });

  final QChatWindowKind kind;
  final bool dark;
  final Map<String, dynamic> payload;

  String encode() =>
      jsonEncode({'kind': kind.name, 'dark': dark, 'payload': payload});

  static QChatWindowArguments decode(String raw) {
    if (raw.trim().isEmpty) {
      return const QChatWindowArguments(kind: QChatWindowKind.main);
    }
    try {
      final map = jsonDecode(raw);
      if (map is! Map) {
        return const QChatWindowArguments(kind: QChatWindowKind.main);
      }
      final kindName = map['kind'] as String? ?? 'main';
      return QChatWindowArguments(
        kind: QChatWindowKind.values.firstWhere(
          (e) => e.name == kindName,
          orElse: () => QChatWindowKind.main,
        ),
        dark: map['dark'] == true,
        payload: (map['payload'] as Map?)?.cast<String, dynamic>() ?? const {},
      );
    } catch (_) {
      return const QChatWindowArguments(kind: QChatWindowKind.main);
    }
  }
}

class QChatWindowService {
  QChatWindowService._();

  static final instance = QChatWindowService._();

  bool micaActive = false;
  String? currentWindowId;

  /// Set `QCHAT_GLASS=on` to try Mica/acrylic behind the shell. It is opt-in:
  /// the backdrop is drawn by DWM, and on machines whose GPU driver cannot
  /// composite it the window becomes a hole onto the desktop. Opaque is the
  /// default so the app always looks the same.
  static bool get glassEnabled {
    final value = Platform.environment['QCHAT_GLASS']?.toLowerCase();
    return value == 'on' || value == '1' || value == 'true' || value == 'mica';
  }

  static Color get _solidDark => const Color(0xff1b1b1b);
  static const _solidLight = Color(0xffffffff);

  Future<QChatWindowArguments> currentArguments() async {
    try {
      final controller = await WindowController.fromCurrentEngine();
      currentWindowId = controller.windowId;
      return QChatWindowArguments.decode(controller.arguments);
    } catch (_) {
      return const QChatWindowArguments(kind: QChatWindowKind.main);
    }
  }

  Future<void> initializeWindow(QChatWindowArguments arguments) async {
    if (!Platform.isWindows) return;
    await windowManager.ensureInitialized();
    await Window.initialize();
    final glass = await _applyEffect(dark: arguments.dark);
    micaActive = glass;
    try {
      final controller = await WindowController.fromCurrentEngine();
      currentWindowId = controller.windowId;
      await controller.setWindowMethodHandler((call) async {
        if (call.method == 'focus') {
          await windowManager.show();
          await windowManager.focus();
        }
        return null;
      });
    } catch (_) {}

    final (size, minimum, resizable) = switch (arguments.kind) {
      QChatWindowKind.main => (
        const Size(960, 700),
        const Size(860, 600),
        true,
      ),
      QChatWindowKind.settings => (
        const Size(728, 688),
        const Size(680, 620),
        false,
      ),
      QChatWindowKind.login => (
        const Size(400, 560),
        const Size(400, 560),
        false,
      ),
    };

    await windowManager.waitUntilReadyToShow(
      WindowOptions(
        size: size,
        minimumSize: minimum,
        center: true,
        title: switch (arguments.kind) {
          QChatWindowKind.main => 'QChat',
          // The Settings window gets a localized title from its open payload;
          // Taskbar hover is the only place this text is visible.
          QChatWindowKind.settings =>
            arguments.payload['title']?.toString() ?? 'Settings',
          QChatWindowKind.login => 'QChat',
        },
        backgroundColor: glass
            ? QChatColors.transparent
            : (arguments.dark ? _solidDark : _solidLight),
        titleBarStyle: TitleBarStyle.hidden,
        skipTaskbar: false,
      ),
      () async {
        await windowManager.setResizable(resizable);
        if (!resizable) {
          await windowManager.setMaximumSize(size);
        }
        await windowManager.show();
        await windowManager.focus();
      },
    );
  }

  Future<bool> _applyEffect({required bool dark}) async {
    if (!Platform.isWindows || !glassEnabled) return false;
    try {
      await Window.setEffect(
        effect: WindowEffect.mica,
        dark: dark,
        color: QChatColors.transparent,
      );
      return true;
    } catch (_) {
      try {
        await Window.setEffect(
          effect: WindowEffect.acrylic,
          dark: dark,
          color: dark ? const Color(0xaa1c1c1c) : const Color(0xccffffff),
        );
        return true;
      } catch (_) {
        return false;
      }
    }
  }

  Future<void> applyTheme(bool dark) async {
    final glass = await _applyEffect(dark: dark);
    if (!glass) {
      try {
        await windowManager.setBackgroundColor(dark ? _solidDark : _solidLight);
      } catch (_) {}
    }
  }

  Future<void> reveal() async {
    if (!Platform.isWindows) return;
    try {
      await windowManager.show();
      await windowManager.focus();
    } catch (_) {}
  }

  /// Turns a primary login window into the main window in place. Used when the
  /// app is launched while signed out and the user then signs in.
  Future<void> promoteToMainWindow() async {
    if (!Platform.isWindows) return;
    try {
      await windowManager.setMaximumSize(const Size(10000, 10000));
      await windowManager.setResizable(true);
      await windowManager.setMinimumSize(const Size(860, 600));
      await windowManager.setSize(const Size(960, 700));
      await windowManager.center();
      await windowManager.setTitle('QChat');
    } catch (_) {}
  }

  Future<void> setLoginLayout() async {
    if (!Platform.isWindows) return;
    try {
      await windowManager.setResizable(false);
      // The main window starts with an 860x600 minimum, so lower the limits
      // before asking for the small login size; otherwise Win32 clamps the
      // resize and the login form fills a large window.
      await windowManager.setMinimumSize(const Size(400, 560));
      await windowManager.setMaximumSize(const Size(400, 560));
      await windowManager.setSize(const Size(400, 560));
      await windowManager.center();
      await windowManager.setTitle('QChat');
    } catch (_) {}
  }

  Future<WindowController?> openWindow(
    QChatWindowArguments arguments, {
    bool singleton = true,
  }) async {
    if (!Platform.isWindows) return null;
    try {
      if (singleton) {
        final existing = await WindowController.getAll();
        for (final controller in existing) {
          final parsed = QChatWindowArguments.decode(controller.arguments);
          if (parsed.kind == arguments.kind &&
              controller.windowId != currentWindowId) {
            await controller.invokeMethod('focus');
            return controller;
          }
        }
      }
      final controller = await WindowController.create(
        WindowConfiguration(
          arguments: arguments.encode(),
          hiddenAtLaunch: true,
        ),
      );
      return controller;
    } catch (_) {
      return null;
    }
  }

  Future<void> close() async {
    if (!Platform.isWindows) return;
    try {
      await windowManager.close();
    } catch (_) {}
  }

  Future<void> destroy() async {
    if (!Platform.isWindows) return;
    try {
      await windowManager.destroy();
    } catch (_) {}
  }

  Future<void> minimize() async {
    if (!Platform.isWindows) return;
    await windowManager.minimize();
  }

  Future<void> toggleMaximize() async {
    if (!Platform.isWindows) return;
    if (await windowManager.isMaximized()) {
      await windowManager.unmaximize();
    } else {
      await windowManager.maximize();
    }
  }

  Future<bool> isMaximized() async {
    if (!Platform.isWindows) return false;
    return windowManager.isMaximized();
  }

  Future<void> startDragging() async {
    if (!Platform.isWindows) return;
    await windowManager.startDragging();
  }

  Future<void> setAlwaysOnTop(bool value) async {
    if (!Platform.isWindows) return;
    await windowManager.setAlwaysOnTop(value);
  }

  Future<void> resize(Size size) async {
    if (!Platform.isWindows) return;
    await windowManager.setSize(size);
    await windowManager.center();
  }
}

/// Cross-window settings channel. The main window owns the handler, every
/// settings window calls it, and the main shell updates live.
class QChatSettingsChannel {
  static const _name = 'qchat/settings';
  static final _channel = WindowMethodChannel(
    _name,
    mode: ChannelMode.unidirectional,
  );

  /// [onCall] answers request/response calls from a settings window, e.g.
  /// `profile`, `sessions` or `password`. It receives the action name and its
  /// arguments, and returns a JSON-safe map. Only the main window owns the
  /// account session, so every authenticated action is routed through it.
  static Future<void> host(
    Future<void> Function(Map<String, dynamic>) apply, {
    Future<void> Function()? onLogout,
    Future<void> Function()? onClearChats,
    Future<Map<String, dynamic>> Function(String action, Map<String, dynamic>)?
    onCall,
  }) async {
    await _channel.setMethodCallHandler((call) async {
      if (call.method == 'apply' && call.arguments is Map) {
        await apply(Map<String, dynamic>.from(call.arguments as Map));
      } else if (call.method == 'logout') {
        await onLogout?.call();
      } else if (call.method == 'clearChats') {
        await onClearChats?.call();
      } else if (call.method == 'call' && call.arguments is Map) {
        final request = Map<String, dynamic>.from(call.arguments as Map);
        final action = request['action']?.toString() ?? '';
        final args = request['args'] is Map
            ? Map<String, dynamic>.from(request['args'] as Map)
            : const <String, dynamic>{};
        final handler = onCall;
        if (handler == null || action.isEmpty) {
          return <String, dynamic>{'ok': false, 'error': 'No account session.'};
        }
        return await handler(action, args);
      }
      return null;
    });
  }

  /// Sends [action] to the main window and returns its answer. An empty map
  /// means the main window is gone or the action failed.
  static Future<Map<String, dynamic>> call(
    String action, [
    Map<String, dynamic> args = const <String, dynamic>{},
  ]) async {
    try {
      final result = await _channel.invokeMethod<dynamic>('call', {
        'action': action,
        'args': args,
      });
      if (result is Map) return Map<String, dynamic>.from(result);
    } catch (_) {}
    return const <String, dynamic>{};
  }

  static Future<void> apply(Map<String, dynamic> value) async {
    try {
      await _channel.invokeMethod('apply', value);
    } catch (_) {}
  }

  static Future<void> requestLogout() async {
    try {
      await _channel.invokeMethod('logout');
    } catch (_) {}
  }

  static Future<void> requestClearChats() async {
    try {
      await _channel.invokeMethod('clearChats');
    } catch (_) {}
  }
}
