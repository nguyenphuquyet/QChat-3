import AVFoundation
import CoreLocation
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
    // Deep links: `SceneDelegate` receives them and `LinkBridge` forwards them
    // on the channel `link_gateway.dart` listens to.
    LinkBridge.shared.attach(messenger: engineBridge.applicationRegistrar.messenger())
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

private final class WechatRuntimePlatformView: NSObject, FlutterPlatformView {
  private let container: UIView
  private let channel: FlutterMethodChannel
  private let permissions: WechatRuntimePermissionBridge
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
    let channel = FlutterMethodChannel(
      name: "qchat/miniapp/wechat/\(viewId)",
      binaryMessenger: messenger
    )
    self.channel = channel
    self.permissions = WechatRuntimePermissionBridge(channel: channel)
    super.init()
    container.backgroundColor = .white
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
      version: version,
      permissions: permissions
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

  func onPageLoading(route: String, webviewId: Int) {
    emit("onLoading", ["route": route, "webviewId": webviewId])
  }

  func onPagePainted(route: String, webviewId: Int) {
    emit("onPainted", ["route": route, "webviewId": webviewId])
  }
}

/// The iOS half of the Mini Program permission flow.
///
/// A page's `<camera>` (and `wx.authorize` for `scope.camera`/`scope.record`)
/// reaches this class through `WechatPermissionHandler`. `wx.getLocation` and
/// `wx.authorize` for `scope.userLocation` arrive the same way. Two prompts run
/// in order, like WeChat:
///
/// 1. QChat's own allow sheet, drawn in Dart, because WeChat asks the user for
///    the Mini Program before iOS asks for the app;
/// 2. the iOS camera/microphone/location authorization, which is what actually
///    lets WebKit's `getUserMedia` open the device and Core Location read a fix.
///
/// The WebView's media-capture decision waits for that answer, so a granted
/// camera starts without the component having to retry.
final class WechatRuntimePermissionBridge: NSObject, WechatPermissionHandler {
  private let channel: FlutterMethodChannel
  // A `<camera mode="scanCode">` can ask for video and audio in one request.
  // The dialogs are queued so each prompt is answered before the next opens.
  private var queue: [(String, (Bool) -> Void)] = []
  // Once the user allowed the Mini Program this session, a later `wx.authorize`
  // or a second `<camera>` must not ask again; only the operating-system check
  // is repeated, because it can be revoked from Settings at any time.
  private var granted = Set<String>()
  private var busy = false
  // A Core Location authorization request must keep its manager alive until the
  // delegate reports the user's answer.
  private var locationAuthorization: LocationAuthorization?

  init(channel: FlutterMethodChannel) {
    self.channel = channel
    super.init()
  }

  func request(permission: String, completion: @escaping (Bool) -> Void) {
    DispatchQueue.main.async {
      self.queue.append((permission, completion))
      self.drain()
    }
  }

  private func drain() {
    guard !busy, !queue.isEmpty else { return }
    let (permission, callback) = queue.removeFirst()
    busy = true
    if granted.contains(permission) {
      requestSystemPermission(permission, callback: callback)
      return
    }
    channel.invokeMethod("requestPermission", arguments: permission) {
      [weak self] result in
      guard let self else { return }
      if result as? Bool == true {
        self.granted.insert(permission)
        self.requestSystemPermission(permission, callback: callback)
      } else {
        self.finish(callback, granted: false)
      }
    }
  }

  private func requestSystemPermission(_ permission: String, callback: @escaping (Bool) -> Void) {
    switch permission {
    case WechatPermission.camera:
      requestCamera(callback)
    case WechatPermission.microphone:
      requestMicrophone(callback)
    case WechatPermission.location:
      requestLocation(callback)
    default:
      finish(callback, granted: false)
    }
  }

  private func requestCamera(_ callback: @escaping (Bool) -> Void) {
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      finish(callback, granted: true)
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { [weak self] allowed in
        DispatchQueue.main.async {
          self?.finish(callback, granted: allowed)
        }
      }
    default:
      finish(callback, granted: false)
    }
  }

  private func requestMicrophone(_ callback: @escaping (Bool) -> Void) {
    let session = AVAudioSession.sharedInstance()
    switch session.recordPermission {
    case .granted:
      finish(callback, granted: true)
    case .undetermined:
      session.requestRecordPermission { [weak self] allowed in
        DispatchQueue.main.async {
          self?.finish(callback, granted: allowed)
        }
      }
    default:
      finish(callback, granted: false)
    }
  }

  private func requestLocation(_ callback: @escaping (Bool) -> Void) {
    guard CLLocationManager.locationServicesEnabled() else {
      finish(callback, granted: false)
      return
    }
    switch CLLocationManager().authorizationStatus {
    case .authorizedWhenInUse, .authorizedAlways:
      finish(callback, granted: true)
    case .notDetermined:
      let pending = LocationAuthorization { [weak self] allowed in
        self?.locationAuthorization = nil
        self?.finish(callback, granted: allowed)
      }
      locationAuthorization = pending
      pending.request()
    default:
      finish(callback, granted: false)
    }
  }

  /// One `requestWhenInUseAuthorization` prompt. Core Location reports the
  /// answer through the delegate, so the manager has to stay alive until then.
  private final class LocationAuthorization: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private let completion: (Bool) -> Void
    private var finished = false

    init(completion: @escaping (Bool) -> Void) {
      self.completion = completion
      super.init()
      manager.delegate = self
    }

    func request() {
      manager.requestWhenInUseAuthorization()
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
      guard !finished else { return }
      switch manager.authorizationStatus {
      case .authorizedWhenInUse, .authorizedAlways:
        finish(true)
      case .denied, .restricted:
        finish(false)
      default:
        break
      }
    }

    private func finish(_ allowed: Bool) {
      finished = true
      completion(allowed)
    }
  }

  private func finish(_ callback: @escaping (Bool) -> Void, granted allowed: Bool) {
    busy = false
    callback(allowed)
    DispatchQueue.main.async { self.drain() }
  }
}
