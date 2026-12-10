import Flutter
import UIKit

/// The links the operating system hands the app on iOS.
///
/// With a scene manifest (see `Info.plist`) iOS delivers a custom scheme as a
/// URL context. `qchat://` is the only scheme the app registers, so that is the
/// path every link takes; a browsing `NSUserActivity` is still accepted, for a
/// build that one day claims the domain as a Universal Link. Both are
/// normalised into the same `qchat/links` channel Android uses, with the same
/// two calls:
///
/// * `initialLink` — asked once by `link_gateway.dart`, answers the link that
///   launched the app;
/// * `link` — sent for every link that arrives while it runs.
///
/// A link that arrives before Dart installs its handler is kept, not dropped:
/// `consumed` flips only when `initialLink` reads it.
final class LinkBridge {
  static let shared = LinkBridge()

  private var channel: FlutterMethodChannel?
  private var pending: String?
  private var consumed = false

  private init() {}

  /// Called from `AppDelegate.didInitializeImplicitFlutterEngine`, where the
  /// engine's messenger exists.
  func attach(messenger: FlutterBinaryMessenger) {
    let channel = FlutterMethodChannel(
      name: "qchat/links",
      binaryMessenger: messenger
    )
    channel.setMethodCallHandler { [weak self] call, result in
      guard call.method == "initialLink" else {
        result(FlutterMethodNotImplemented)
        return
      }
      self?.consumed = true
      result(self?.pending)
      self?.pending = nil
    }
    self.channel = channel
  }

  /// Hands a link over. Before Dart asked for the launch link it is stored, so
  /// the cold-start order (scene first, engine second) loses nothing.
  func offer(_ url: URL) {
    let link = url.absoluteString
    if !consumed {
      pending = link
      return
    }
    channel?.invokeMethod("link", arguments: link)
  }
}

class SceneDelegate: FlutterSceneDelegate {
  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    // Cold start: the link that launched the app. A Universal Link arrives as a
    // browsing activity, a `qchat://` link as a URL context.
    if let url = connectionOptions.urlContexts.first?.url {
      LinkBridge.shared.offer(url)
    }
    if let activity = connectionOptions.userActivities.first,
       activity.activityType == NSUserActivityTypeBrowsingWeb,
       let url = activity.webpageURL {
      LinkBridge.shared.offer(url)
    }
    super.scene(scene, willConnectTo: session, options: connectionOptions)
  }

  override func scene(
    _ scene: UIScene,
    openURLContexts URLContexts: Set<UIOpenURLContext>
  ) {
    // Warm start: the app is already running with a scene.
    if let url = URLContexts.first?.url {
      LinkBridge.shared.offer(url)
    }
    super.scene(scene, openURLContexts: URLContexts)
  }

  override func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    if userActivity.activityType == NSUserActivityTypeBrowsingWeb,
       let url = userActivity.webpageURL {
      LinkBridge.shared.offer(url)
    }
    super.scene(scene, continue: userActivity)
  }
}
