import Flutter
import UIKit
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private var systemChannel: FlutterMethodChannel?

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
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "QChatMiniAppSystem") {
      let channel = FlutterMethodChannel(
        name: "qchat/miniapp/system",
        binaryMessenger: registrar.messenger()
      )
      channel.setMethodCallHandler { call, result in
        switch call.method {
        case "openAppAuthorizeSetting":
          // The app's own page in Settings, where its permissions are listed.
          guard let url = URL(string: UIApplication.openSettingsURLString) else {
            result(FlutterError(code: "API_FAILED",
                                message: "This system has no app settings URL.",
                                details: nil))
            return
          }
          UIApplication.shared.open(url, options: [:]) { opened in
            if opened {
              result(nil)
            } else {
              result(FlutterError(code: "API_FAILED",
                                  message: "The system refused to open the settings screen.",
                                  details: nil))
            }
          }
        case "openSystemBluetoothSetting":
          // WeChat documents this screen as Android-only. iOS has no public URL
          // for Bluetooth settings, so the call fails instead of opening a
          // private Preferences deep link that the App Store rejects.
          result(FlutterError(code: "API_UNSUPPORTED",
                              message: "iOS has no public Bluetooth settings URL.",
                              details: nil))
        default:
          result(FlutterMethodNotImplemented)
        }
      }
      systemChannel = channel
    }
  }
}
