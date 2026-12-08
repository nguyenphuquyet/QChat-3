import Foundation
import UIKit

/// The navigation operations the dispatcher delegates to the bridge.
protocol WechatNavigationHandling: AnyObject {
    func navigateTo(url: String) -> [String: Any]
    func navigateBack(delta: Int) -> [String: Any]
    func replaceRoute(url: String, type: String) -> [String: Any]
}

/// The native API dispatcher.
///
/// It mirrors `dispatchApi` in `src/service-host.ts` and
/// `WechatRuntimeBridge.dispatch` on Android, so a bundle that runs in the Node
/// host gets the same framework payloads on iOS. The framework probes and the
/// real file system are answered here; network tasks live in the bridge and the
/// media pickers are the asynchronous exception.
final class WechatNativeDispatcher {
    private let bundle: WechatBundle
    private let storage: WechatStorage
    private weak var navigation: WechatNavigationHandling?
    /// Resolve the view controller that presents a system picker. Called on the
    /// main thread, because it reads the container's window.
    private let presenter: (() -> UIViewController?)?

    /// The real sandbox behind `wx.getFileSystemManager()`. The base library
    /// keeps the API shape and parameter validation; each operation reaches this
    /// dispatcher as an individual invoke (`readFileSync`, `mkdirSync`, ...).
    private lazy var files = WechatFileSystem(appId: bundle.appId)

    /// Vibration, clipboard, screen, battery and the live network state.
    private let device: WechatDevice

    init(
        bundle: WechatBundle,
        storage: WechatStorage,
        navigation: WechatNavigationHandling?,
        presenter: (() -> UIViewController?)? = nil,
        device: WechatDevice
    ) {
        self.bundle = bundle
        self.storage = storage
        self.navigation = navigation
        self.presenter = presenter
        self.device = device
    }

    /// Answer one bridge call.
    ///
    /// A `nil` result means "pending": the base library keeps the caller's
    /// callback and the answer arrives later through `complete`, which the
    /// bridge routes to `WechatServiceHost.invokeCallback` (service side) or
    /// `WechatViewHost.invokeCallback` (view side). The media pickers are the
    /// only APIs that answer asynchronously; everything else answers here.
    func dispatch(
        api: String,
        argsJson: String?,
        complete: (([String: Any]) -> Void)? = nil
    ) -> [String: Any]? {
        let args = WechatJson.parseObject(argsJson) ?? [:]
        let key = args["key"] as? String ?? ""
        let data = args["data"] is NSNull ? nil : args["data"]
        let dataType = args["dataType"] as? String

        // `wx.getFileSystemManager()` and the `wx.saveFile` family. The base
        // library performs the parameter checks and permission rules, so every
        // call that arrives here is a real sandbox operation.
        if WechatFileSystem.apis.contains(api) {
            return files.handle(api: api, args: args)
        }

        // Vibration, clipboard, screen, battery and the live network state.
        if WechatDevice.apis.contains(api) {
            return device.handle(api: api, args: args)
        }

        switch api {
        case "getSystemInfo", "getSystemInfoSync", "getSystemInfoAsync":
            return systemInfo(api, args: args)

        case "getWindowInfo":
            return windowInfo()

        case "getMenuButtonBoundingClientRect":
            return menuButtonRect()

        case "getABTestConfig":
            return [
                "errMsg": "getABTestConfig:ok",
                "testConfig": "0",
                "data": ["testConfig": "0"]
            ]

        case "setStorage", "setStorageAsync", "setStorageSync":
            return storage.set(api: api, key: key, data: data, dataType: dataType)

        case "getStorage", "getStorageAsync", "getStorageSync":
            return storage.get(api: api, key: key)

        case "getStorageInfo", "getStorageInfoSync":
            return storage.info()

        case "removeStorage", "removeStorageSync":
            return storage.remove(api: api, key: key)

        case "clearStorage", "clearStorageSync":
            return storage.clear(api: api)

        case "getAppConfig":
            return ["errMsg": "getAppConfig:ok", "data": "[]"]

        case "operateWXData":
            return [
                "errMsg": "operateWXData:ok",
                "data": [
                    "data": "{}",
                    "err_no": 0
                ] as [String: Any]
            ]

        case "getPermissionBytes":
            return ["errMsg": "getPermissionBytes:ok", "data": []]

        case "getSetting":
            // The scopes this host can grant are asked again through
            // `authorize` and the page permission sheet, so the setting map is
            // empty: reporting a stale grant would let the runtime skip the
            // prompt after the user revoked it in system settings.
            return [
                "errMsg": "getSetting:ok",
                "authSetting": [String: Any]()
            ]

        // The runtime turns a web capture's data URL body into a real temp
        // file. It is also a public API on the web target, so both paths share
        // this implementation.
        case "base64ToTempFilePath":
            let base64 = args["base64Data"] as? String ?? ""
            let fileType = args["fileType"] as? String ?? "jpg"
            let encoded = Self.stripDataURLPrefix(base64)
            guard let bytes = Data(
                base64Encoded: encoded,
                options: .ignoreUnknownCharacters
            ), !bytes.isEmpty else {
                return ["errMsg": "base64ToTempFilePath:fail invalid base64"]
            }
            guard let url = WechatRuntimeAssets.writeTempFile(
                bytes,
                fileExtension: fileType
            ) else {
                return ["errMsg": "base64ToTempFilePath:fail write failed"]
            }
            return [
                "errMsg": "base64ToTempFilePath:ok",
                "tempFilePath": url.absoluteString
            ]

        // The media APIs answer asynchronously: the base library keeps the
        // callback, a system picker runs, and the result resolves the pending
        // call through `complete`.
        case "chooseImage", "chooseMedia", "chooseVideo", "chooseMessageFile":
            guard let request = WechatMediaPicker.fromArgs(api: api, args: args) else {
                return ["errMsg": "\(api):fail parameter error"]
            }
            guard let complete else {
                return ["errMsg": "\(api):fail host callback unavailable"]
            }
            let controller = onMain { () -> UIViewController? in
                guard let presenter = self.presenter else { return nil }
                return presenter()
            }
            guard let controller else {
                return ["errMsg": "\(api):fail no presenter"]
            }
            WechatMediaPicker.shared.pick(
                request: request,
                presenter: controller,
                complete: complete
            )
            return nil

        case "navigateTo":
            return navigation?.navigateTo(url: args["url"] as? String ?? "")
                ?? ["errMsg": "navigateTo:fail host navigation is unavailable"]

        case "navigateBack":
            return navigation?.navigateBack(delta: Self.delta(args["delta"]))
                ?? ["errMsg": "navigateBack:fail host navigation is unavailable"]

        case "redirectTo", "reLaunch", "switchTab":
            return navigation?.replaceRoute(url: args["url"] as? String ?? "", type: api)
                ?? ["errMsg": "\(api):fail host navigation is unavailable"]

        default:
            // Nothing else is implemented natively. Answering `ok` here used
            // to make an unimplemented API look successful (`wx.connectSocket`,
            // `wx.openDocument`, `wx.unzip`, ...), so the Mini Program believed
            // it had opened a socket or unzipped a file when nothing happened.
            // WeChat's own failure shape is `fail <reason>`; the Base Library
            // turns it into the `fail` callback.
            return ["errMsg": "\(api):fail not supported"]
        }
    }

    /// Close any file descriptors the Mini Program left open.
    func dispose() {
        files.dispose()
    }

    /// `getSystemInfo` / `getSystemInfoSync` / `getSystemInfoAsync`.
    ///
    /// `wx.getDeviceInfo`, `wx.getWindowInfo`, `wx.getAppBaseInfo`,
    /// `wx.getSystemSetting` and `wx.getAppAuthorizeSetting` all funnel through
    /// this call. The first three pass a `type` naming a whole group and read
    /// the flat reply; the last two pass a single property name and read
    /// `reply[type]`, so that shape is answered separately.
    private func systemInfo(_ api: String, args: [String: Any]) -> [String: Any] {
        let metrics = windowMetrics()
        let width = metrics.width
        let height = metrics.height
        let density = metrics.scale
        let statusBar = metrics.top

        let info: [String: Any] = [
            "errMsg": "\(api):ok",
            "brand": "Apple",
            "model": onMain { UIDevice.current.model },
            "pixelRatio": density,
            "screenWidth": width,
            "screenHeight": height,
            "windowWidth": width,
            "windowHeight": height,
            "statusBarHeight": statusBar,
            "screenTop": statusBar,
            "language": Locale.preferredLanguages.first ?? "zh-Hans",
            "version": "8.0.0",
            "system": "iOS " + onMain { UIDevice.current.systemVersion },
            "platform": "ios",
            "fontSizeSetting": 16,
            "SDKVersion": WechatRuntimeManifest.version,
            "benchmarkLevel": 1,
            "theme": theme(),
            "memorySize": memorySizeMb(),
            "deviceOrientation": device.settingValue("deviceOrientation"),
            "wifiEnabled": device.settingValue("wifiEnabled"),
            "bluetoothEnabled": device.settingValue("bluetoothEnabled"),
            "locationEnabled": device.settingValue("locationEnabled"),
            "albumAuthorized": device.settingValue("albumAuthorized"),
            "bluetoothAuthorized": device.settingValue("bluetoothAuthorized"),
            "cameraAuthorized": device.settingValue("cameraAuthorized"),
            "locationAuthorized": device.settingValue("locationAuthorized"),
            "locationReducedAccuracy": device.settingValue("locationReducedAccuracy"),
            "microphoneAuthorized": device.settingValue("microphoneAuthorized"),
            "notificationAlertAuthorized": device.settingValue("notificationAlertAuthorized"),
            "notificationAuthorized": device.settingValue("notificationAuthorized"),
            "notificationBadgeAuthorized": device.settingValue("notificationBadgeAuthorized"),
            "notificationSoundAuthorized": device.settingValue("notificationSoundAuthorized"),
            "phoneCalendarAuthorized": device.settingValue("phoneCalendarAuthorized"),
            "safeArea": [
                "top": statusBar,
                "left": 0,
                "right": width,
                "bottom": height - metrics.bottom,
                "width": width,
                "height": height - statusBar - metrics.bottom
            ] as [String: Any]
        ]

        let type = args["type"] as? String ?? ""
        let grouped = type.isEmpty ||
            type == "deviceInfo" ||
            type == "windowInfo" ||
            type == "appBaseInfo"
        if !grouped {
            // A single `getSystemSetting` / `getAppAuthorizeSetting` probe.
            return ["errMsg": "\(api):ok", type: device.settingValue(type)]
        }
        return info
    }

    private func theme() -> String {
        onMain {
            let scene = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .first
            let style = scene?.windows.first?.traitCollection.userInterfaceStyle
                ?? UITraitCollection.current.userInterfaceStyle
            return style == .dark ? "dark" : "light"
        }
    }

    private func memorySizeMb() -> Int {
        Int(ProcessInfo.processInfo.physicalMemory / (1024 * 1024))
    }

    /// `wx.getWindowInfo()`. A Mini Program reads `statusBarHeight` here to
    /// place its custom navigation bar below the notch; reporting 0 (or a
    /// generic 20) puts the bar under the status bar on every modern iPhone.
    private func windowInfo() -> [String: Any] {
        let metrics = windowMetrics()
        return [
            "errMsg": "getWindowInfo:ok",
            "pixelRatio": metrics.scale,
            "screenWidth": metrics.width,
            "screenHeight": metrics.height,
            "windowWidth": metrics.width,
            "windowHeight": metrics.height,
            "statusBarHeight": metrics.top,
            "screenTop": metrics.top,
            "safeArea": [
                "top": metrics.top,
                "left": 0,
                "right": metrics.width,
                "bottom": metrics.height - metrics.bottom,
                "width": metrics.width,
                "height": metrics.height - metrics.top - metrics.bottom
            ] as [String: Any]
        ]
    }

    /// `wx.getMenuButtonBoundingClientRect()`. The capsule is the QChat control
    /// (94x32, inset 7 from the right) centred in a 44 pt header, which is six
    /// points below the status bar.
    private func menuButtonRect() -> [String: Any] {
        let metrics = windowMetrics()
        let width = 94.0
        let height = 32.0
        let top = metrics.top + 6
        let right = metrics.width - 7
        return [
            "errMsg": "getMenuButtonBoundingClientRect:ok",
            "width": width,
            "height": height,
            "top": top,
            "right": right,
            "bottom": top + height,
            "left": right - width
        ]
    }

    private func windowMetrics() -> (
        width: Double,
        height: Double,
        scale: Double,
        top: Double,
        bottom: Double
    ) {
        onMain {
            let screen = UIScreen.main
            var top: CGFloat = 20
            var bottom: CGFloat = 0
            let scene = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .first
            if let window = scene?.windows.first(where: { $0.isKeyWindow })
                ?? scene?.windows.first {
                top = max(window.safeAreaInsets.top, top)
                bottom = window.safeAreaInsets.bottom
            }
            return (
                width: Double(screen.bounds.width),
                height: Double(screen.bounds.height),
                scale: Double(max(screen.scale, 1)),
                top: Double(top),
                bottom: Double(bottom)
            )
        }
    }

    /// Accept both a bare base64 body and a full `data:<mime>;base64,` URL.
    static func stripDataURLPrefix(_ text: String) -> String {
        guard text.hasPrefix("data:"), let comma = text.firstIndex(of: ",") else {
            return text
        }
        return String(text[text.index(after: comma)...])
    }

    private static func delta(_ value: Any?) -> Int {
        switch value {
        case let number as NSNumber:
            return max(1, number.intValue)
        case let text as String:
            return max(1, Int(text) ?? 1)
        default:
            return 1
        }
    }

    /// UIKit reads must happen on the main thread; the service dispatcher runs on
    /// its own queue, the view dispatcher already runs on main.
    private func onMain<T>(_ body: () -> T) -> T {
        if Thread.isMainThread {
            return body()
        }
        return DispatchQueue.main.sync(execute: body)
    }
}
