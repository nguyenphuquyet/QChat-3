import AudioToolbox
import AVFoundation
import CoreBluetooth
import CoreLocation
import Foundation
import Network
import Photos
import UIKit
import UserNotifications

/// The device APIs the native layer owns directly.
///
/// Real WeChat answers these in the client process; the Base Library only
/// serialises the call. Every value here comes from a live iOS framework:
/// the vibrator, the pasteboard, the screen, `UIDevice`'s battery, `NWPathMonitor`
/// for the network and the authorization APIs for the `getSystemSetting()` /
/// `getAppAuthorizeSetting()` probes.
///
/// The network monitor pushes `onNetworkStatusChange` into the service realm,
/// which routes it to `wx.onNetworkStatusChange`. The probes that the Base
/// Library issues as `getSystemInfo({type: name})` read `reply[name]`, so
/// `settingValue(_:)` gives the value `WechatNativeDispatcher.systemInfo`
/// nests under that name.
final class WechatDevice {
    /// Every invoke name answered by `handle(api:args:)`.
    static let apis: Set<String> = [
        "vibrateShort", "vibrateLong",
        "setClipboardData", "getClipboardData",
        "setKeepScreenOn",
        "getScreenBrightness", "setScreenBrightness",
        "getBatteryInfo", "getBatteryInfoSync",
        "getNetworkType"
    ]

    private let publish: (String, Any) -> Void
    private let lock = NSLock()
    private let monitor = NWPathMonitor()
    private let monitorQueue = DispatchQueue(label: "qchat.wechat.network")
    private let bluetooth = BluetoothState()

    private var monitorStarted = false
    private var disposed = false
    private var currentPath: NWPath?

    private final class NotificationState {
        var authorized = false
        var alert = false
        var badge = false
        var sound = false
    }

    private let notifications = NotificationState()

    /// A central manager only tells us whether Bluetooth is on after it has
    /// been created, and creating one can raise the system permission alert.
    /// It is therefore created lazily only when the host already holds the
    /// Bluetooth grant.
    private final class BluetoothState: NSObject, CBCentralManagerDelegate {
        private let lock = NSRecursiveLock()
        private var central: CBCentralManager?
        private var value: CBManagerState = .unknown

        func start() {
            lock.lock()
            if central == nil {
                central = CBCentralManager(delegate: self, queue: nil)
            }
            lock.unlock()
        }

        func stop() {
            lock.lock()
            central = nil
            lock.unlock()
        }

        var state: CBManagerState {
            lock.lock()
            defer { lock.unlock() }
            return value
        }

        func centralManagerDidUpdateState(_ central: CBCentralManager) {
            lock.lock()
            value = central.state
            lock.unlock()
        }
    }

    init(publish: @escaping (String, Any) -> Void) {
        self.publish = publish
    }

    deinit {
        monitor.cancel()
        bluetooth.stop()
    }

    /// Start the network monitor, enable battery reporting and cache the
    /// notification authorization. Called once the service host is booting.
    func start() {
        onMain {
            UIDevice.current.isBatteryMonitoringEnabled = true
        }
        refreshNotifications()

        lock.lock()
        let shouldStart = !monitorStarted && !disposed
        if shouldStart {
            monitorStarted = true
        }
        lock.unlock()
        if shouldStart {
            monitor.pathUpdateHandler = { [weak self] path in
                self?.publishNetwork(path)
            }
            monitor.start(queue: monitorQueue)
        }
    }

    func dispose() {
        lock.lock()
        if disposed {
            lock.unlock()
            return
        }
        disposed = true
        let wasStarted = monitorStarted
        monitorStarted = false
        lock.unlock()
        if wasStarted {
            monitor.cancel()
        }
        bluetooth.stop()
    }

    // MARK: - Invoke dispatch

    func handle(api: String, args: [String: Any]) -> [String: Any] {
        switch api {
        case "vibrateShort", "vibrateLong":
            AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
            return ["errMsg": "\(api):ok"]

        case "setClipboardData":
            let text = stringValue(args["data"])
            onMain {
                UIPasteboard.general.string = text
            }
            return ["errMsg": "\(api):ok"]

        case "getClipboardData":
            let text = onMain { UIPasteboard.general.string ?? "" }
            return ["errMsg": "\(api):ok", "data": text]

        case "setKeepScreenOn":
            let keepOn = boolValue(args["keepScreenOn"])
            onMain {
                UIApplication.shared.isIdleTimerDisabled = keepOn
            }
            return ["errMsg": "\(api):ok"]

        case "getScreenBrightness":
            let value = onMain { Double(UIScreen.main.brightness) }
            return ["errMsg": "\(api):ok", "value": value]

        case "setScreenBrightness":
            guard let value = numberValue(args["value"]), value >= 0, value <= 1 else {
                return ["errMsg": "\(api):fail parameter error"]
            }
            onMain {
                UIScreen.main.brightness = CGFloat(value)
            }
            return ["errMsg": "\(api):ok"]

        case "getBatteryInfo", "getBatteryInfoSync":
            return batteryInfo(api: api)

        case "getNetworkType":
            return [
                "errMsg": "\(api):ok",
                "networkType": networkTypeValue(),
                "signalStrength": 0,
                "hasSystemProxy": false
            ]

        default:
            return ["errMsg": "\(api):fail not supported"]
        }
    }

    /// The value behind one `getSystemSetting()` / `getAppAuthorizeSetting()`
    /// property. The Base Library requests `getSystemInfo({type: name})` and
    /// reads `reply[name]`.
    func settingValue(_ type: String) -> Any {
        switch type {
        case "wifiEnabled":
            return wifiEnabled()
        case "bluetoothEnabled":
            return bluetoothEnabled()
        case "locationEnabled":
            return CLLocationManager.locationServicesEnabled()
        case "deviceOrientation":
            return deviceOrientation()
        case "albumAuthorized":
            let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
            return status == .authorized || status == .limited
        case "bluetoothAuthorized":
            return CBManager.authorization == .allowedAlways
        case "cameraAuthorized":
            return AVCaptureDevice.authorizationStatus(for: .video) == .authorized
        case "locationAuthorized":
            let status = CLLocationManager.authorizationStatus()
            return status == .authorizedAlways || status == .authorizedWhenInUse
        case "locationReducedAccuracy":
            return CLLocationManager().accuracyAuthorization == .reducedAccuracy
        case "microphoneAuthorized":
            return AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
        case "notificationAlertAuthorized":
            return notificationState { $0.alert }
        case "notificationAuthorized":
            return notificationState { $0.authorized }
        case "notificationBadgeAuthorized":
            return notificationState { $0.badge }
        case "notificationSoundAuthorized":
            return notificationState { $0.sound }
        case "phoneCalendarAuthorized":
            return false
        default:
            return false
        }
    }

    // MARK: - Battery and network

    private func batteryInfo(api: String) -> [String: Any] {
        let reading: (level: Int, charging: Bool) = onMain {
            let device = UIDevice.current
            let raw = device.batteryLevel
            let level = raw < 0 ? 0 : Int((raw * 100).rounded())
            let charging = device.batteryState == .charging || device.batteryState == .full
            return (min(max(level, 0), 100), charging)
        }
        return [
            "errMsg": "\(api):ok",
            "level": reading.level,
            "isCharging": reading.charging
        ]
    }

    private func networkTypeValue() -> String {
        lock.lock()
        let path = currentPath
        lock.unlock()
        guard let path else { return "unknown" }
        if path.status != .satisfied { return "none" }
        if path.usesInterfaceType(.wifi) || path.usesInterfaceType(.wiredEthernet) {
            return "wifi"
        }
        if path.usesInterfaceType(.cellular) { return "4g" }
        return "unknown"
    }

    private func publishNetwork(_ path: NWPath) {
        lock.lock()
        if disposed {
            lock.unlock()
            return
        }
        currentPath = path
        lock.unlock()

        let connected = path.status == .satisfied
        let type: String
        if !connected {
            type = "none"
        } else if path.usesInterfaceType(.wifi) || path.usesInterfaceType(.wiredEthernet) {
            type = "wifi"
        } else if path.usesInterfaceType(.cellular) {
            type = "4g"
        } else {
            type = "unknown"
        }
        publish("onNetworkStatusChange", ["isConnected": connected, "networkType": type])
    }

    private func wifiEnabled() -> Bool {
        lock.lock()
        let path = currentPath
        lock.unlock()
        guard let path, path.status == .satisfied else { return false }
        return path.usesInterfaceType(.wifi) || path.usesInterfaceType(.wiredEthernet)
    }

    private func bluetoothEnabled() -> Bool {
        guard CBManager.authorization == .allowedAlways else { return false }
        bluetooth.start()
        return bluetooth.state == .poweredOn
    }

    private func deviceOrientation() -> String {
        onMain {
            switch UIDevice.current.orientation {
            case .portrait, .portraitUpsideDown:
                return "portrait"
            case .landscapeLeft, .landscapeRight:
                return "landscape"
            default:
                break
            }
            let scene = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .first
            switch scene?.interfaceOrientation {
            case .landscapeLeft, .landscapeRight:
                return "landscape"
            default:
                return "portrait"
            }
        }
    }

    // MARK: - Notifications

    private func refreshNotifications() {
        UNUserNotificationCenter.current().getNotificationSettings { [weak self] settings in
            guard let self else { return }
            let authorized = settings.authorizationStatus == .authorized ||
                settings.authorizationStatus == .provisional ||
                settings.authorizationStatus == .ephemeral
            self.lock.lock()
            self.notifications.authorized = authorized
            self.notifications.alert = settings.alertSetting == .enabled
            self.notifications.badge = settings.badgeSetting == .enabled
            self.notifications.sound = settings.soundSetting == .enabled
            self.lock.unlock()
        }
    }

    private func notificationState(_ read: (NotificationState) -> Bool) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return read(notifications)
    }

    // MARK: - Helpers

    private func stringValue(_ value: Any?) -> String {
        switch value {
        case let text as String:
            return text
        case let number as NSNumber:
            return number.stringValue
        case nil, is NSNull:
            return ""
        default:
            return String(describing: value!)
        }
    }

    private func boolValue(_ value: Any?) -> Bool {
        switch value {
        case let number as NSNumber:
            return number.boolValue
        case let text as String:
            return text == "true" || text == "1"
        default:
            return false
        }
    }

    private func numberValue(_ value: Any?) -> Double? {
        switch value {
        case let number as NSNumber:
            return number.doubleValue
        case let text as String:
            return Double(text)
        default:
            return nil
        }
    }

    /// UIKit and `UIScreen` reads must happen on the main thread; the service
    /// dispatcher runs on its own queue.
    private func onMain<T>(_ body: () -> T) -> T {
        if Thread.isMainThread {
            return body()
        }
        return DispatchQueue.main.sync(execute: body)
    }
}
