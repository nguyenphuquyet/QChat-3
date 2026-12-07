import Flutter
import UIKit
import UserNotifications
import qchat_miniapp_wechat_runtime

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    // flutter_local_notifications draws QChat's foreground notifications through
    // the shared centre; without a delegate iOS drops them while the app is open.
    UNUserNotificationCenter.current().delegate = self as? UNUserNotificationCenterDelegate
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    // The official WeChat runtime is a platform view; Dart creates it from
    // `wechat_runtime_view.dart` after installing a `qchat-miniapp-bundle`.
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "WechatRuntimePlugin") {
      registrar.register(
        WechatRuntimeViewFactory(messenger: registrar.messenger()),
        withId: "qchat/miniapp/wechat"
      )
    }
  }
}

/// The iOS half of the Flutter bridge to the official WeChat runtime.
///
/// Dart creates a `qchat/miniapp/wechat` view, then calls `start` once its method
/// handler is installed. The platform view owns the [UIView] that
/// [WechatRuntimeHost] attaches its page `WKWebView`s to. Lifecycle callbacks
/// travel back through a per-view channel.
final class WechatRuntimeViewFactory: NSObject, FlutterPlatformViewFactory {
  private let messenger: FlutterBinaryMessenger

  init(messenger: FlutterBinaryMessenger) {
    self.messenger = messenger
    super.init()
  }

  func createArgsCodec() -> FlutterMessageCodec & NSObjectProtocol {
    return FlutterStandardMessageCodec.sharedInstance()
  }

  func create(
    withFrame frame: CGRect,
    viewIdentifier viewId: Int64,
    arguments args: Any?
  ) -> FlutterPlatformView {
    return WechatRuntimePlatformView(
      frame: frame,
      viewId: viewId,
      args: args as? [String: Any] ?? [:],
      messenger: messenger
    )
  }
}

/// `#RGB` / `#RRGGBB` to a colour, white when the value is absent or malformed.
private func pageBackgroundColor(_ hex: Any?) -> UIColor {
  guard let raw = hex as? String else { return .white }
  var digits = raw.trimmingCharacters(in: .whitespaces).uppercased()
  guard digits.hasPrefix("#") else { return .white }
  digits.removeFirst()
  if digits.count == 3 {
    digits = digits.map { "\($0)\($0)" }.joined()
  }
  guard digits.count == 6, digits.allSatisfy({ $0.isHexDigit }),
        let value = UInt32(digits, radix: 16) else { return .white }
  return UIColor(
    red: CGFloat((value >> 16) & 0xFF) / 255,
    green: CGFloat((value >> 8) & 0xFF) / 255,
    blue: CGFloat(value & 0xFF) / 255,
    alpha: 1
  )
}

private final class WechatRuntimePlatformView: NSObject, FlutterPlatformView {
  private let container: UIView
  private let channel: FlutterMethodChannel
  private let args: [String: Any]
  private var host: WechatRuntimeHost?

  init(
    frame: CGRect,
    viewId: Int64,
    args: [String: Any],
    messenger: FlutterBinaryMessenger
  ) {
    self.container = UIView(frame: frame)
    self.args = args
    self.channel = FlutterMethodChannel(
      name: "qchat/miniapp/wechat/\(viewId)",
      binaryMessenger: messenger
    )
    super.init()
    // A fresh page stays invisible until its document loads, so the container
    // is what the user sees while a tab or a detail page builds. WeChat shows
    // the Mini Program's own `window.backgroundColor` there, never the platform
    // white. Dart sends the normalised value from `app-config.json`.
    container.backgroundColor = pageBackgroundColor(args["backgroundColor"])
    channel.setMethodCallHandler { [weak self] call, result in
      guard let self else {
        result(nil)
        return
      }
      switch call.method {
      case "start":
        result(self.start())
      case "dispose":
        self.stop()
        result(nil)
      default:
        result(FlutterMethodNotImplemented)
      }
    }
  }

  func view() -> UIView {
    return container
  }

  private func start() -> Bool {
    if host != nil { return true }
    guard
      let appId = args["appId"] as? String,
      let version = args["version"] as? String,
      let versionDir = args["versionDir"] as? String
    else {
      emit("onError", [
        "code": "LAUNCH_PACKAGE_UNREADABLE",
        "message": "The platform view was created without an app.",
      ])
      return false
    }

    let created = WechatRuntimeHost(
      bundleRoot: URL(fileURLWithPath: versionDir),
      appId: appId,
      version: version
    )
    host = created
    let ok = created.start(container: container, listener: self)
    // `start()` only boots the service; Dart hears `onReady` when the entry
    // page document has loaded. Emitting here raced the page and turned a slow
    // first frame into a white screen the user could not tell from a failure.
    return ok
  }

  private func stop() {
    host?.stop()
    host = nil
  }

  private func emit(_ method: String, _ arguments: Any?) {
    DispatchQueue.main.async { [weak self] in
      self?.channel.invokeMethod(method, arguments: arguments)
    }
  }
}

extension WechatRuntimePlatformView: WechatRuntimeHost.Listener {
  func onLog(line: String) {
    emit("onLog", line)
  }

  func onError(code: String, message: String) {
    emit("onError", ["code": code, "message": message])
  }

  func onNavigation(route: String, webviewId: Int) {
    emit("onNavigation", ["route": route, "webviewId": webviewId])
  }

  func onPageReady(route: String, webviewId: Int) {
    emit("onReady", ["route": route, "webviewId": webviewId])
  }
}
