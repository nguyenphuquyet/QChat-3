/// The Flutter side of the official WeChat runtime platform view (Slice 6).
///
/// The Mini Program itself is drawn by a native view: on Android a
/// `WechatPageContainer` (a [FrameLayout]) of `WebView`s driven by
/// `WechatRuntimeHost`, on iOS a [UIView] of `WKWebView`s driven by the same
/// host in Swift. Dart only creates the view, starts it, and receives lifecycle
/// callbacks. No Mini App JavaScript runs in Dart.
library;

import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../../core/design_system/dialogs.dart';
import '../../core/localization/strings.dart';

/// The view type both native factories register.
const String wechatRuntimeViewType = 'qchat/miniapp/wechat';

/// Creation arguments the native host reads.
const String wechatRuntimeViewChannelPrefix = 'qchat/miniapp/wechat/';

/// One installed bundle booted by the native WeChat host.
class WechatRuntimeView extends StatefulWidget {
  const WechatRuntimeView({
    super.key,
    required this.appId,
    required this.version,
    required this.versionDir,
    this.onReady,
    this.onError,
    this.onLog,
    this.onNavigation,
    this.onBusy,
  });

  final String appId;
  final String version;

  /// `<Application Support>/miniapps/apps/<appId>/versions/<version>`.
  final String versionDir;

  /// The service host booted and the entry page is up.
  final VoidCallback? onReady;

  /// A startup or runtime failure with its registry code.
  final void Function(String code, String message)? onError;
  final void Function(String line)? onLog;

  /// The host navigated to [route] in [webviewId].
  final void Function(String route, int webviewId)? onNavigation;

  /// A page started loading (`true`) and painted its first frame (`false`).
  ///
  /// A tab switch to a tab that was never opened, and every `redirectTo` /
  /// `reLaunch` / `navigateTo`, loads a fresh document. The host draws its own
  /// loading over the native view for that window instead of a cross-fade.
  final void Function(bool loading)? onBusy;

  @override
  State<WechatRuntimeView> createState() => _WechatRuntimeViewState();
}

class _WechatRuntimeViewState extends State<WechatRuntimeView> {
  MethodChannel? _channel;
  bool _started = false;

  @override
  Widget build(BuildContext context) {
    if (Platform.isAndroid) {
      return AndroidView(
        viewType: wechatRuntimeViewType,
        creationParams: _creationParams,
        creationParamsCodec: const StandardMessageCodec(),
        onPlatformViewCreated: _onCreated,
      );
    }
    if (Platform.isIOS) {
      return UiKitView(
        viewType: wechatRuntimeViewType,
        creationParams: _creationParams,
        creationParamsCodec: const StandardMessageCodec(),
        onPlatformViewCreated: _onCreated,
      );
    }
    // Desktop and tests have no native host. The launcher refuses to open an app
    // there, so this is only a defensive placeholder.
    return const SizedBox.shrink();
  }

  Map<String, Object?> get _creationParams => <String, Object?>{
    'appId': widget.appId,
    'version': widget.version,
    'versionDir': widget.versionDir,
  };

  void _onCreated(int id) {
    final channel = MethodChannel('$wechatRuntimeViewChannelPrefix$id');
    _channel = channel;
    channel.setMethodCallHandler(_onCall);
    // Start only once the handler is installed, so a synchronous native error
    // cannot be lost before Dart is listening.
    unawaitedStart(channel);
  }

  Future<void> unawaitedStart(MethodChannel channel) async {
    try {
      await channel.invokeMethod<void>('start');
      _started = true;
    } on PlatformException catch (error) {
      widget.onError?.call(
        error.code.isEmpty ? 'RUNTIME_CRASH' : error.code,
        error.message ?? '',
      );
    }
  }

  Future<Object?> _onCall(MethodCall call) async {
    switch (call.method) {
      case 'onReady':
        widget.onReady?.call();
        break;
      case 'onError':
        final args = call.arguments;
        if (args is Map) {
          widget.onError?.call(
            args['code'] is String ? args['code'] as String : 'RUNTIME_CRASH',
            args['message'] is String ? args['message'] as String : '',
          );
        } else {
          widget.onError?.call('RUNTIME_CRASH', '');
        }
        break;
      case 'onLog':
        if (call.arguments is String) {
          widget.onLog?.call(call.arguments as String);
        }
        break;
      case 'onNavigation':
        final args = call.arguments;
        if (args is Map) {
          widget.onNavigation?.call(
            args['route'] is String ? args['route'] as String : '',
            args['webviewId'] is int ? args['webviewId'] as int : 1,
          );
        }
        break;
      case 'onLoading':
        widget.onBusy?.call(true);
        break;
      case 'onPainted':
        widget.onBusy?.call(false);
        break;
      case 'requestPermission':
        // The native runtime asked for the camera, the microphone or the
        // location. WeChat's own allow sheet comes first; the native side
        // requests the operating system permission only after this answer.
        return _requestPermission(call.arguments);
    }
    return null;
  }

  Future<bool> _requestPermission(Object? arguments) async {
    final permission = arguments is String ? arguments : '';
    if (!mounted) return false;
    final message = tr(
      context,
      permission == 'camera'
          ? 'miniAppsCameraRequest'
          : permission == 'location'
              ? 'miniAppsLocationRequest'
              : 'miniAppsMicrophoneRequest',
    );
    final allowed = await showQChatDialog<bool>(
      context,
      title: tr(context, 'miniAppsPermissionTitle'),
      message: message,
      barrierDismissible: false,
      actions: [
        QChatDialogAction(label: tr(context, 'miniAppsDeny'), result: false),
        QChatDialogAction(
          label: tr(context, 'miniAppsAllow'),
          primary: true,
          result: true,
        ),
      ],
    );
    return allowed ?? false;
  }

  @override
  void dispose() {
    final channel = _channel;
    _channel = null;
    if (_started) {
      channel?.invokeMethod<void>('dispose').catchError((Object _) {});
    }
    channel?.setMethodCallHandler(null);
    super.dispose();
  }
}
