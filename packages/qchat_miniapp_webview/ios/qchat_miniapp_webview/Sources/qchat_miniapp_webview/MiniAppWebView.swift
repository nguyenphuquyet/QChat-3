import AVFoundation
import CoreBluetooth
import CoreLocation
import CoreTelephony
import Flutter
import MessageUI
import Network
import Photos
import SystemConfiguration
import UIKit
import UserNotifications
import WebKit

/// One Mini App View WKWebView.
///
/// It owns the document, the scheme handler, the message handler and the
/// lifecycle. The service runtime (JavaScriptCore) is not part of this class: it
/// receives the same bridge events through the Dart channel and sends render
/// payloads back with `send`.
///
/// The Dart side talks over `qchat/miniapp/<viewId>` exactly as on Android, so
/// `MiniAppWebView` and `MiniAppWebViewController` have one contract on both
/// platforms (ADR 012/018).
final class MiniAppWebView: NSObject, FlutterPlatformView {
    static let viewType = "qchat/miniapp/webview"
    static let bridgeName = "qchatViewBridge"
    static let channelPrefix = "qchat/miniapp/"
    static let bridgeVersion = 1
    static let maxBridgeBytes = 1024 * 1024
    static let bridgeKinds: Set<String> = ["request", "response", "event", "cancel"]

    private let webView: WKWebView
    private let userContentController: WKUserContentController
    private let channel: FlutterMethodChannel
    private let schemeHandler: MiniAppSchemeHandler
    private let bridgeHandler: BridgeMessageHandler
    private let binding: MiniAppBinding?
    private let pageCSS: String

    private var started = false
    private var disposed = false

    /// Connectivity monitor for `wx.onNetworkStatusChange`, started once Dart
    /// has installed its method-call handler.
    private var networkMonitor: NWPathMonitor?
    private let networkQueue = DispatchQueue(label: "qchat.miniapp.network")
    private var lastNetworkStatus: String?

    /// Retained while the SMS composer is on screen; the composer only holds its
    /// delegate weakly, so without this the dismissal would never be handled.
    private var smsComposeDelegate: MiniAppSmsComposeDelegate?

    /// Retained until the asynchronous Bluetooth power read settles.
    private var bluetoothProbe: MiniAppBluetoothProbe?

    /// Errors raised before the Dart side has installed its method-call handler
    /// are queued, not dropped. Dart sends `ready` right after it attaches, and
    /// the queue is flushed then; a validation failure in `init` therefore still
    /// reaches the screen instead of becoming a silent blank view.
    private var dartReady = false
    private var pendingErrors: [(String, String)] = []

    init(
        frame: CGRect,
        viewId: Int64,
        args: Any?,
        messenger: FlutterBinaryMessenger,
        assets: MiniAppHostAssets
    ) {
        var validBinding: MiniAppBinding?
        var validRoot: URL?
        var validCSS = ""
        var startError: (String, String)?

        switch MiniAppOrigin.binding(from: args) {
        case let .invalid(code, message):
            startError = (code, message)
        case let .valid(candidate):
            let filesRoot = MiniAppInstallPaths.filesDirectory()
                .resolvingSymlinksInPath()
                .standardizedFileURL
            let root = MiniAppInstallPaths
                .versionDirectory(appId: candidate.appId, version: candidate.version)
                .resolvingSymlinksInPath()
                .standardizedFileURL
            var isDirectory: ObjCBool = false
            let exists = FileManager.default.fileExists(
                atPath: root.path,
                isDirectory: &isDirectory
            )
            if !exists || !isDirectory.boolValue {
                startError = (
                    MiniAppErrorCodes.packageInstallFailed,
                    "The installed version directory is missing."
                )
            } else if !root.path.hasPrefix(filesRoot.path + "/") {
                startError = (
                    MiniAppErrorCodes.packageInstallFailed,
                    "The installed version directory is missing."
                )
            } else {
                switch MiniAppBundle.pageCSS(rootDirectory: root, route: candidate.route) {
                case let .invalid(code, message):
                    startError = (code, message)
                case let .valid(css):
                    validBinding = candidate
                    validRoot = root
                    validCSS = css
                }
            }
        }

        self.binding = validBinding
        self.pageCSS = validCSS

        let schemeHandler = MiniAppSchemeHandler(
            binding: validBinding,
            rootDirectory: validRoot,
            assets: assets
        )
        self.schemeHandler = schemeHandler

        let userContentController = WKUserContentController()
        self.userContentController = userContentController

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        // The packaged `video` component (ADR 020) is a `<video playsinline>`.
        // On iPhone WebKit defaults to fullscreen playback, which would ignore
        // that attribute and make the P2 component behave differently from
        // Android. Autoplay is still gated by the user-action rule below.
        configuration.allowsInlineMediaPlayback = true
        configuration.allowsPictureInPictureMediaPlayback = false
        configuration.mediaTypesRequiringUserActionForPlayback = .all
        configuration.dataDetectorTypes = []
        configuration.userContentController = userContentController
        configuration.setURLSchemeHandler(schemeHandler, forURLScheme: MiniAppOrigin.scheme)

        let webView = WKWebView(frame: frame, configuration: configuration)
        self.webView = webView
        self.channel = FlutterMethodChannel(
            name: Self.channelPrefix + String(viewId),
            binaryMessenger: messenger
        )
        self.bridgeHandler = BridgeMessageHandler()

        super.init()

        bridgeHandler.owner = self
        userContentController.add(bridgeHandler, name: Self.bridgeName)

        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        // The page is the chrome: no scrollbar is drawn over it while the user
        // scrolls, the same rule the Android host applies.
        webView.scrollView.showsVerticalScrollIndicator = false
        webView.scrollView.showsHorizontalScrollIndicator = false
        // A Mini App is a fixed canvas: the page never zooms under the host
        // chrome. Disabling the recognizer stops the two-finger gesture, and
        // pinning the zoom scales keeps a programmatic zoom at the fit size.
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        webView.scrollView.minimumZoomScale = 1
        webView.scrollView.maximumZoomScale = 1

        channel.setMethodCallHandler { [weak self] call, result in
            self?.handle(call, result: result)
        }

        if let startError = startError {
            reportError(startError.0, startError.1)
        } else if let binding = validBinding {
            webView.load(URLRequest(url: binding.pageURL))
        }
    }

    deinit {
        // `userContentController` retains `bridgeHandler`, which holds `self`
        // weakly, so there is no cycle to break; the WebView is released with
        // this object when Flutter removes the platform view.
        stopNetworkMonitor()
        webView.stopLoading()
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
        userContentController.removeScriptMessageHandler(forName: Self.bridgeName)
        userContentController.removeAllUserScripts()
    }

    func view() -> UIView {
        webView
    }

    // MARK: - Flutter channel

    private func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
        switch call.method {
        case "ready":
            flushErrors()
            startNetworkMonitor()
            result(nil)
        case "send":
            guard !disposed, started else {
                result(
                    FlutterError(
                        code: MiniAppErrorCodes.bridgePageClosed,
                        message: "The page is closed.",
                        details: nil
                    )
                )
                return
            }
            guard let arguments = call.arguments as? [String: Any],
                  let message = arguments["message"] as? String,
                  message.utf8.count <= Self.maxBridgeBytes else {
                result(
                    FlutterError(
                        code: MiniAppErrorCodes.bridgeInvalidMessage,
                        message: "The message is missing or too large.",
                        details: nil
                    )
                )
                return
            }
            webView.evaluateJavaScript(
                "window.__qchatView.receive(\(jsString(message)))",
                completionHandler: nil
            )
            result(nil)
        case "destroy":
            if !disposed {
                webView.evaluateJavaScript(
                    "window.__qchatView.destroy()",
                    completionHandler: nil
                )
                started = false
            }
            result(nil)
        case "userAgent":
            // The renderer is this WKWebView, so `navigator.userAgent` inside the
            // document is the real answer to wx.getRendererUserAgent. A
            // torn-down view, or a platform that cannot report one, answers nil
            // so the runtime fails with API_UNSUPPORTED instead of a made-up UA.
            guard !disposed else {
                result(nil)
                return
            }
            webView.evaluateJavaScript("navigator.userAgent") { value, _ in
                let agent = (value as? String)?
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                result(agent?.isEmpty == false ? agent : nil)
            }
        case "openAppAuthorizeSetting":
            // iOS has one settings page per app, opened by URL; the call is
            // answered from the completion handler so a refusal is not a fake
            // success. A torn-down view answers false.
            guard !disposed,
                  let url = URL(string: UIApplication.openSettingsURLString) else {
                result(false)
                return
            }
            UIApplication.shared.open(url, options: [:]) { opened in
                result(opened)
            }
        case "openSystemBluetoothSetting":
            // iOS exposes no public URL for the system Bluetooth screen, so the
            // call fails instead of opening an unrelated page.
            result(false)
        case "makePhoneCall":
            // tel: only opens the dialer with the number prefilled; iOS asks the
            // user before placing the call, so nothing is dialled silently.
            guard !disposed,
                  let arguments = call.arguments as? [String: Any],
                  let number = arguments["phoneNumber"] as? String,
                  !number.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  let url = phoneURL(scheme: "tel", number: number) else {
                result(false)
                return
            }
            UIApplication.shared.open(url, options: [:]) { opened in
                result(opened)
            }
        case "sendSms":
            guard !disposed,
                  let arguments = call.arguments as? [String: Any],
                  let number = arguments["phoneNumber"] as? String,
                  !number.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  let presenter = topViewController(),
                  presenter.view.window != nil else {
                result(false)
                return
            }
            // The sms: URL cannot carry a body, so the composer is the only
            // surface that can prefill WeChat's `content`. A device that cannot
            // send text (no Messages account) answers false instead of opening
            // a composer that would drop the message.
            guard MFMessageComposeViewController.canSendText() else {
                result(false)
                return
            }
            let composer = MFMessageComposeViewController()
            composer.recipients = [number]
            if let body = arguments["content"] as? String, !body.isEmpty {
                composer.body = body
            }
            // The composer is a popover on iPad; full screen avoids the popover
            // anchor requirement and matches the iPhone sheet.
            composer.modalPresentationStyle = .fullScreen
            let delegate = MiniAppSmsComposeDelegate { [weak self] in
                self?.smsComposeDelegate = nil
            }
            composer.messageComposeDelegate = delegate
            smsComposeDelegate = delegate
            presenter.present(composer, animated: true) {
                result(true)
            }
        case "batteryInfo":
            // UIDevice reports -1 until monitoring is enabled; a device that
            // still has no level answers nil so the runtime fails the call
            // instead of inventing a number.
            let device = UIDevice.current
            device.isBatteryMonitoringEnabled = true
            let level = device.batteryLevel
            guard level >= 0 else {
                result(nil)
                return
            }
            let state = device.batteryState
            result([
                "level": Int((level * 100).rounded()),
                "isCharging": state == .charging || state == .full,
            ])
        case "networkType":
            result(readNetworkType())
        case "appAuthorizeSetting":
            guard !disposed else {
                result(nil)
                return
            }
            readAppAuthorizeSetting { setting in
                result(setting)
            }
        case "systemSetting":
            guard !disposed else {
                result(nil)
                return
            }
            readSystemSetting { setting in
                result(setting)
            }
        case "setKeepScreenOn":
            guard !disposed,
                  let arguments = call.arguments as? [String: Any],
                  let enabled = arguments["keepScreenOn"] as? Bool else {
                result(false)
                return
            }
            UIApplication.shared.isIdleTimerDisabled = enabled
            result(true)
        case "getScreenBrightness":
            guard !disposed else {
                result(nil)
                return
            }
            result(Double(UIScreen.main.brightness))
        case "setScreenBrightness":
            guard !disposed,
                  let arguments = call.arguments as? [String: Any],
                  let number = arguments["value"] as? NSNumber else {
                result(false)
                return
            }
            let value = number.doubleValue
            guard value >= 0, value <= 1 else {
                result(false)
                return
            }
            UIScreen.main.brightness = CGFloat(value)
            result(true)
        default:
            result(FlutterMethodNotImplemented)
        }
    }

    /// Reads the device switches for `wx.getSystemSetting`.
    ///
    /// iOS has no public Wi-Fi switch, so `wifiEnabled` is left out instead of
    /// guessed. Bluetooth settles through `CBCentralManager` asynchronously;
    /// location and orientation are read immediately.
    private func readSystemSetting(_ completion: @escaping ([String: Any]?) -> Void) {
        var setting: [String: Any] = [:]
        setting["locationEnabled"] = CLLocationManager.locationServicesEnabled()
        if let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first {
            switch scene.interfaceOrientation {
            case .landscapeLeft, .landscapeRight:
                setting["deviceOrientation"] = "landscape"
            case .portrait, .portraitUpsideDown:
                setting["deviceOrientation"] = "portrait"
            default:
                break
            }
        }
        let probe = MiniAppBluetoothProbe()
        bluetoothProbe = probe
        probe.read { [weak self] enabled in
            self?.bluetoothProbe = nil
            var answer = setting
            if let enabled = enabled {
                answer["bluetoothEnabled"] = enabled
            }
            completion(answer.isEmpty ? nil : answer)
        }
    }

    /// Reads the app's privacy state for `wx.getAppAuthorizeSetting`.
    ///
    /// Each system framework reports its own authorization status; notifications
    /// settle asynchronously, so the dictionary is completed once that read
    /// arrives. A framework that only knows "not determined" keeps that value
    /// instead of guessing a denial.
    private func readAppAuthorizeSetting(_ completion: @escaping ([String: Any]) -> Void) {
        func mediaState(_ status: AVAuthorizationStatus) -> String {
            switch status {
            case .authorized: return "authorized"
            case .denied, .restricted: return "denied"
            case .notDetermined: return "not determined"
            @unknown default: return "not determined"
            }
        }
        let album: String
        switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
        case .authorized, .limited: album = "authorized"
        case .denied, .restricted: album = "denied"
        case .notDetermined: album = "not determined"
        @unknown default: album = "not determined"
        }
        let location = CLLocationManager()
        let locationState: String
        switch location.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse: locationState = "authorized"
        case .denied, .restricted: locationState = "denied"
        case .notDetermined: locationState = "not determined"
        @unknown default: locationState = "not determined"
        }
        let bluetooth: String
        switch CBManager.authorization {
        case .allowedAlways: bluetooth = "authorized"
        case .denied, .restricted: bluetooth = "denied"
        case .notDetermined: bluetooth = "not determined"
        @unknown default: bluetooth = "not determined"
        }
        let reduced = location.accuracyAuthorization == .reducedAccuracy
        var setting: [String: Any] = [
            "albumAuthorized": album,
            "bluetoothAuthorized": bluetooth,
            "cameraAuthorized": mediaState(AVCaptureDevice.authorizationStatus(for: .video)),
            "locationAuthorized": locationState,
            "microphoneAuthorized": mediaState(AVCaptureDevice.authorizationStatus(for: .audio)),
            "locationReducedAccuracy": reduced,
            "locationAccuracy": reduced ? "reduced" : "full",
        ]
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let notification: String
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral: notification = "authorized"
            case .denied: notification = "denied"
            case .notDetermined: notification = "not determined"
            @unknown default: notification = "not determined"
            }
            setting["notificationAuthorized"] = notification
            DispatchQueue.main.async {
                completion(setting)
            }
        }
    }

    /// Reads the active connection type for `wx.getNetworkType`.
    ///
    /// The reachability flags answer Wi-Fi versus cellular without a user
    /// prompt; the cellular generation comes from CoreTelephony. A device with
    /// no path answers `none`, and a radio the SDK cannot name answers
    /// `unknown`, never a made-up generation.
    private func readNetworkType() -> String? {
        guard !disposed else { return nil }
        guard let reachability = SCNetworkReachabilityCreateWithName(nil, "apple.com") else {
            return nil
        }
        var flags = SCNetworkReachabilityFlags()
        guard SCNetworkReachabilityGetFlags(reachability, &flags) else {
            return nil
        }
        if !flags.contains(.reachable) {
            return "none"
        }
        if !flags.contains(.isWWAN) {
            return "wifi"
        }
        return cellularGeneration()
    }

    /// Maps the current cellular radio technology to WeChat's generation names.
    private func cellularGeneration() -> String {
        let info = CTTelephonyNetworkInfo()
        guard let technology = info.serviceCurrentRadioAccessTechnology?.values.first else {
            return "unknown"
        }
        switch technology {
        case CTRadioAccessTechnologyGPRS,
             CTRadioAccessTechnologyEdge,
             CTRadioAccessTechnologyCDMA1x:
            return "2g"
        case CTRadioAccessTechnologyWCDMA,
             CTRadioAccessTechnologyHSDPA,
             CTRadioAccessTechnologyHSUPA,
             CTRadioAccessTechnologyCDMAEVDORev0,
             CTRadioAccessTechnologyCDMAEVDORevA,
             CTRadioAccessTechnologyCDMAEVDORevB,
             CTRadioAccessTechnologyeHRPD:
            return "3g"
        case CTRadioAccessTechnologyLTE:
            return "4g"
        default:
            if #available(iOS 14.1, *) {
                if technology == CTRadioAccessTechnologyNR ||
                    technology == CTRadioAccessTechnologyNRNSA {
                    return "5g"
                }
            }
            return "unknown"
        }
    }

    /// Starts the connectivity monitor that feeds `wx.onNetworkStatusChange`.
    ///
    /// The monitor is created once Dart has installed its method-call handler
    /// (`ready`), so a change raised while the view was being created is not
    /// delivered to a channel nobody listens on yet. The path update runs on a
    /// background queue; the status is published on the main thread because the
    /// Flutter channel is main-thread bound, and a duplicate snapshot is dropped.
    private func startNetworkMonitor() {
        guard !disposed, networkMonitor == nil else { return }
        let monitor = NWPathMonitor()
        lastNetworkStatus = nil
        monitor.pathUpdateHandler = { [weak self] path in
            guard let self = self else { return }
            let networkType = Self.networkType(for: path)
            DispatchQueue.main.async {
                self.publishNetworkStatus(networkType)
            }
        }
        monitor.start(queue: networkQueue)
        networkMonitor = monitor
    }

    private func stopNetworkMonitor() {
        guard let monitor = networkMonitor else { return }
        networkMonitor = nil
        monitor.cancel()
    }

    private func publishNetworkStatus(_ networkType: String) {
        guard !disposed, started else { return }
        let isConnected = networkType != "none"
        let status = "\(isConnected)|\(networkType)"
        if status == lastNetworkStatus { return }
        lastNetworkStatus = status
        channel.invokeMethod(
            "onNetworkStatusChange",
            arguments: [
                "isConnected": isConnected,
                "networkType": networkType,
            ]
        )
    }

    /// Maps an `NWPath` to the names `wx.onNetworkStatusChange` documents.
    private static func networkType(for path: NWPath) -> String {
        guard path.status == .satisfied else { return "none" }
        if path.usesInterfaceType(.wifi) || path.usesInterfaceType(.wiredEthernet) {
            return "wifi"
        }
        if path.usesInterfaceType(.cellular) {
            let info = CTTelephonyNetworkInfo()
            guard let technology = info.serviceCurrentRadioAccessTechnology?.values.first else {
                return "unknown"
            }
            switch technology {
            case CTRadioAccessTechnologyGPRS,
                 CTRadioAccessTechnologyEdge,
                 CTRadioAccessTechnologyCDMA1x:
                return "2g"
            case CTRadioAccessTechnologyWCDMA,
                 CTRadioAccessTechnologyHSDPA,
                 CTRadioAccessTechnologyHSUPA,
                 CTRadioAccessTechnologyCDMAEVDORev0,
                 CTRadioAccessTechnologyCDMAEVDORevA,
                 CTRadioAccessTechnologyCDMAEVDORevB,
                 CTRadioAccessTechnologyeHRPD:
                return "3g"
            case CTRadioAccessTechnologyLTE:
                return "4g"
            default:
                if #available(iOS 14.1, *) {
                    if technology == CTRadioAccessTechnologyNR ||
                        technology == CTRadioAccessTechnologyNRNSA {
                        return "5g"
                    }
                }
                return "unknown"
            }
        }
        return "unknown"
    }

    /// Builds a dialer/SMS URL with the number percent-encoded.
    ///
    /// Only the characters a phone number legitimately uses stay literal, so a
    /// `#` or a space cannot turn into a URL fragment or break the intent.
    private func phoneURL(scheme: String, number: String) -> URL? {
        var allowed = CharacterSet(charactersIn: "+*0123456789")
        allowed.formUnion(.alphanumerics)
        guard let encoded = number.addingPercentEncoding(withAllowedCharacters: allowed) else {
            return nil
        }
        return URL(string: "\(scheme):\(encoded)")
    }

    /// The controller that can present the SMS composer: the window's root with
    /// any already-presented sheet on top.
    private func topViewController() -> UIViewController? {
        var controller = webView.window?.rootViewController
        while let presented = controller?.presentedViewController {
            controller = presented
        }
        return controller
    }

    // MARK: - Bridge

    fileprivate func handleBridgeMessage(_ message: WKScriptMessage) {
        guard !disposed, message.name == Self.bridgeName, let binding = binding else {
            return
        }

        // A custom-scheme document has an opaque origin, so the main frame and
        // the frame URL are checked instead of an origin string. The document
        // itself can only come from the scheme handler above.
        guard message.frameInfo.isMainFrame else {
            reportError(
                MiniAppErrorCodes.bridgeOriginRejected,
                "The message did not come from the Mini App page."
            )
            return
        }
        guard let frameURL = message.frameInfo.request.url,
              MiniAppOrigin.isAppURL(frameURL, binding: binding) else {
            reportError(
                MiniAppErrorCodes.bridgeOriginRejected,
                "The message did not come from the app origin."
            )
            return
        }
        guard let current = webView.url?.absoluteString,
              current.hasPrefix(binding.baseURL.absoluteString) else {
            reportError(
                MiniAppErrorCodes.bridgeOriginRejected,
                "The document is not the installed Mini App page."
            )
            return
        }

        guard let data = message.body as? String else {
            reportError(
                MiniAppErrorCodes.bridgeInvalidMessage,
                "The bridge message must be a string."
            )
            return
        }
        guard data.utf8.count <= Self.maxBridgeBytes else {
            reportError(
                MiniAppErrorCodes.bridgeTooLarge,
                "The bridge message is too large."
            )
            return
        }

        guard let object = try? JSONSerialization.jsonObject(with: Data(data.utf8)),
              let envelope = object as? [String: Any] else {
            reportError(
                MiniAppErrorCodes.bridgeInvalidMessage,
                "The bridge message is not JSON."
            )
            return
        }
        guard let version = envelope["v"] as? Int, version == Self.bridgeVersion else {
            reportError(
                MiniAppErrorCodes.bridgeInvalidMessage,
                "The bridge version is not supported."
            )
            return
        }
        guard let kind = envelope["kind"] as? String, Self.bridgeKinds.contains(kind) else {
            reportError(
                MiniAppErrorCodes.bridgeInvalidMessage,
                "The bridge kind is unknown."
            )
            return
        }
        guard envelope["appId"] as? String == binding.appId,
              envelope["sessionId"] as? String == binding.sessionId,
              envelope["pageId"] as? String == binding.pageId else {
            reportError(
                MiniAppErrorCodes.bridgePageMismatch,
                "The message is bound to another app, session or page."
            )
            return
        }

        channel.invokeMethod("onMessage", arguments: ["message": data])
    }

    // MARK: - Start

    private func injectCSSAndStart(_ binding: MiniAppBinding) {
        let style = "(function(){" +
            "var s=document.createElement('style');" +
            "s.id='qchat-page-style';" +
            "s.textContent=\(jsString(pageCSS));" +
            "document.head.appendChild(s);" +
            "})()"
        webView.evaluateJavaScript(style, completionHandler: nil)

        let startObject: [String: String] = [
            "appId": binding.appId,
            "sessionId": binding.sessionId,
            "pageId": binding.pageId,
        ]
        guard let startData = try? JSONSerialization.data(
            withJSONObject: startObject,
            options: []
        ),
            let startJSON = String(data: startData, encoding: .utf8) else {
            reportError(
                MiniAppErrorCodes.runtimeCrash,
                "The view binding could not be encoded."
            )
            return
        }

        // A bare `window.__qchatView.start(...)` answers `nil` both when the
        // host bundle did not load and when `start` throws, which only surfaces
        // as "did not answer start". Android wraps the call the same way, so
        // both platforms report the same code and message from this seam.
        let script = "(function(){" +
            "var v=window.__qchatView;" +
            "if(!v||typeof v.start!=='function'){" +
            "return JSON.stringify({ok:false,error:{code:'RUNTIME_CRASH'," +
            "message:'The view bundle is not loaded.'}});}" +
            "try{return v.start(\(jsString(startJSON)));}" +
            "catch(e){return JSON.stringify({ok:false,error:{code:'RUNTIME_CRASH'," +
            "message:'The view start threw: '+((e&&e.message)||String(e))}});}" +
            "})()"
        webView.evaluateJavaScript(script) { [weak self] result, error in
            guard let self = self, !self.disposed else { return }
            if let error = error {
                self.reportError(
                    MiniAppErrorCodes.runtimeCrash,
                    "The view did not answer start: \(error.localizedDescription)"
                )
                return
            }
            guard let raw = result as? String else {
                self.reportError(
                    MiniAppErrorCodes.runtimeCrash,
                    "The view did not answer start."
                )
                return
            }
            guard let object = try? JSONSerialization.jsonObject(with: Data(raw.utf8)),
                  let parsed = object as? [String: Any] else {
                self.reportError(
                    MiniAppErrorCodes.runtimeCrash,
                    "The view answered start with invalid JSON."
                )
                return
            }
            guard parsed["ok"] as? Bool == true else {
                let failure = parsed["error"] as? [String: Any]
                let code = (failure?["code"] as? String).flatMap {
                    $0.isEmpty ? nil : $0
                } ?? MiniAppErrorCodes.runtimeCrash
                let message = (failure?["message"] as? String).flatMap {
                    $0.isEmpty ? nil : $0
                } ?? "The view refused to start."
                self.reportError(code, message)
                return
            }
        }
    }

    // MARK: - Errors

    private func reportError(_ code: String, _ message: String) {
        guard !disposed else { return }
        guard dartReady else {
            pendingErrors.append((code, message))
            return
        }
        channel.invokeMethod(
            "onError",
            arguments: ["code": code, "message": message]
        )
    }

    private func flushErrors() {
        dartReady = true
        guard !pendingErrors.isEmpty else { return }
        let errors = pendingErrors
        pendingErrors.removeAll()
        for (code, message) in errors {
            channel.invokeMethod(
                "onError",
                arguments: ["code": code, "message": message]
            )
        }
    }

    // MARK: - JavaScript strings

    /// A JavaScript string literal for [value]. `JSONSerialization` escapes the
    /// same characters a JSON string needs, which is a subset of JavaScript's.
    private func jsString(_ value: String) -> String {
        guard let data = try? JSONSerialization.data(
            withJSONObject: [value],
            options: []
        ),
            let array = String(data: data, encoding: .utf8) else {
            return "\"\""
        }
        return String(array.dropFirst().dropLast())
    }
}

// MARK: - WKNavigationDelegate

extension MiniAppWebView: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if url.absoluteString == "about:blank" {
            decisionHandler(.allow)
            return
        }
        guard let binding = binding,
              MiniAppOrigin.isAppURL(url, binding: binding) else {
            // No remote document, script, image or fetch may load. The CSP
            // already says so; this is the second, native gate.
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard !disposed, !started, let binding = binding else { return }
        guard webView.url?.absoluteString == binding.pageURL.absoluteString else {
            return
        }
        started = true
        injectCSSAndStart(binding)
    }

    func webView(
        _ webView: WKWebView,
        didFail navigation: WKNavigation!,
        withError error: Error
    ) {
        reportError(MiniAppErrorCodes.runtimeCrash, loadFailure(error))
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        reportError(MiniAppErrorCodes.runtimeCrash, loadFailure(error))
    }

    /// The document load failure, with the underlying domain and code.
    ///
    /// `localizedDescription` alone is not enough on a release build: a device in
    /// Vietnamese reports WebKitErrorDomain 102 as "Tải khung bị gián đoạn",
    /// which names neither the layer nor the cause. The domain and code are the
    /// only diagnostics the screen can carry to a support request.
    private func loadFailure(_ error: Error) -> String {
        let failure = error as NSError
        return "The view document failed to load: "
            + "\(failure.localizedDescription) "
            + "(\(failure.domain) \(failure.code))"
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        reportError(
            MiniAppErrorCodes.runtimeCrash,
            "The WebView content process was lost."
        )
    }
}

// MARK: - WKUIDelegate

extension MiniAppWebView: WKUIDelegate {
    /// A Mini App reaches the camera through `getUserMedia` inside its own
    /// document. The app's Info.plist already carries `NSCameraUsageDescription`,
    /// so camera capture is granted to the frame that asked; microphone capture
    /// is never handed to page script. The decision is passed straight through,
    /// so a page that is refused sees a real `getUserMedia` rejection.
    @available(iOS 15.0, *)
    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        decisionHandler(type == .camera ? .grant : .deny)
    }
}

/// Holds the owner weakly so the user content controller cannot keep the
/// platform view alive. `WKUserContentController` retains its script message
/// handlers strongly, and the platform view owns the WebView.
private final class BridgeMessageHandler: NSObject, WKScriptMessageHandler {
    weak var owner: MiniAppWebView?

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        owner?.handleBridgeMessage(message)
    }
}

/// Dismisses the SMS composer and releases it when the user finishes.
private final class MiniAppSmsComposeDelegate: NSObject, MFMessageComposeViewControllerDelegate {
    private let onFinish: () -> Void

    init(onFinish: @escaping () -> Void) {
        self.onFinish = onFinish
    }

    func messageComposeViewController(
        _ controller: MFMessageComposeViewController,
        didFinishWith result: MessageComposeResult
    ) {
        controller.dismiss(animated: true) { [onFinish] in
            onFinish()
        }
    }
}

/// One-shot Bluetooth power probe for `wx.getSystemSetting`.
///
/// `CBCentralManager` reports its state asynchronously, so the probe stays alive
/// until the first settled state arrives. `.unknown` is not an answer: the probe
/// waits for the following update, and a manager that never settles answers nil
/// after a short deadline instead of leaving the Dart call pending forever.
private final class MiniAppBluetoothProbe: NSObject, CBCentralManagerDelegate {
    private var manager: CBCentralManager?
    private var completion: ((Bool?) -> Void)?

    func read(_ completion: @escaping (Bool?) -> Void) {
        self.completion = completion
        manager = CBCentralManager(
            delegate: self,
            queue: .main,
            options: [CBCentralManagerOptionShowPowerAlertKey: false]
        )
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            self?.finish(nil)
        }
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        switch central.state {
        case .poweredOn:
            finish(true)
        case .poweredOff:
            finish(false)
        case .unknown:
            return
        default:
            finish(nil)
        }
    }

    private func finish(_ answer: Bool?) {
        guard let completion = completion else { return }
        self.completion = nil
        manager = nil
        completion(answer)
    }
}
