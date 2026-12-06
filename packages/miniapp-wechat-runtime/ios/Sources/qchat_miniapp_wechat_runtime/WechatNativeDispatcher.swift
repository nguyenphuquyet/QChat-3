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
/// host gets the same framework payloads on iOS. Only the probes the framework
/// needs are answered; network/media/file/socket APIs are deliberately absent.
final class WechatNativeDispatcher {
    private let bundle: WechatBundle
    private let storage: WechatStorage
    private weak var navigation: WechatNavigationHandling?

    init(
        bundle: WechatBundle,
        storage: WechatStorage,
        navigation: WechatNavigationHandling?
    ) {
        self.bundle = bundle
        self.storage = storage
        self.navigation = navigation
    }

    func dispatch(api: String, argsJson: String?) -> [String: Any] {
        let args = WechatJson.parseObject(argsJson) ?? [:]
        let key = args["key"] as? String ?? ""
        let data = args["data"] is NSNull ? nil : args["data"]
        let dataType = args["dataType"] as? String

        switch api {
        case "getSystemInfo", "getSystemInfoSync", "getSystemInfoAsync":
            return systemInfo(api)

        case "getNetworkType":
            return [
                "errMsg": "getNetworkType:ok",
                "networkType": "wifi",
                "data": ["networkType": "wifi"]
            ]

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

        case "stat", "statSync":
            return [
                "errMsg": "\(api):ok",
                "stats": [
                    "mode": 0,
                    "size": 0,
                    "lastAccessedTime": 0,
                    "lastModifiedTime": 0,
                    "isDirectory": false,
                    "isFile": true
                ] as [String: Any]
            ]

        case "access", "accessSync":
            return ["errMsg": "\(api):ok"]

        case "getPermissionBytes":
            return ["errMsg": "getPermissionBytes:ok", "data": []]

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
            return ["errMsg": "\(api):ok"]
        }
    }

    private func systemInfo(_ api: String) -> [String: Any] {
        let metrics: (width: Double, height: Double, scale: Double) = onMain {
            let screen = UIScreen.main
            return (
                width: Double(screen.bounds.width),
                height: Double(screen.bounds.height),
                scale: Double(max(screen.scale, 1))
            )
        }
        let width = metrics.width
        let height = metrics.height
        let density = metrics.scale

        return [
            "errMsg": "\(api):ok",
            "brand": "Apple",
            "model": onMain { UIDevice.current.model },
            "pixelRatio": density,
            "screenWidth": width,
            "screenHeight": height,
            "windowWidth": width,
            "windowHeight": height,
            "statusBarHeight": 0,
            "language": Locale.preferredLanguages.first ?? "zh-Hans",
            "version": "8.0.0",
            "system": "iOS " + onMain { UIDevice.current.systemVersion },
            "platform": "ios",
            "fontSizeSetting": 16,
            "SDKVersion": WechatRuntimeManifest.version,
            "benchmarkLevel": 1,
            "deviceOrientation": "portrait",
            "safeArea": [
                "top": 0,
                "left": 0,
                "right": width,
                "bottom": height,
                "width": width,
                "height": height
            ] as [String: Any]
        ]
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
