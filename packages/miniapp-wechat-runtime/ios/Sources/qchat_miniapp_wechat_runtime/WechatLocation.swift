import CoreLocation
import Foundation
import MapKit
import UIKit

/// The real location APIs behind `wx.getLocation`, `wx.getFuzzyLocation`,
/// `wx.startLocationUpdate` / `wx.stopLocationUpdate` and `wx.openLocation`.
///
/// Real WeChat answers these from the client process: the Base Library only
/// serialises the call and checks the arguments. This class reads
/// `CLLocationManager`:
///
/// - `getLocation` takes one fresh fix (best accuracy when `isHighAccuracy` is
///   set) and reports the whole `CLLocation`;
/// - `getFuzzyLocation` takes a kilometre-level fix and reports a city pair;
/// - `enableLocationUpdate` starts a continuous stream that is published as
///   `onLocationChange`, and a runtime failure is published as
///   `onLocationChangeError`;
/// - `disableLocationUpdate` stops that stream;
/// - `openLocation` opens the coordinates in Apple Maps.
///
/// Every API asks the embedder for `scope.userLocation` before it touches the
/// device, so QChat's sheet and the iOS prompt run first.
///
/// `wx.chooseLocation` is answered by `WechatLocationPicker`, not here: it needs
/// a map UI. `wx.choosePoi` (a plain POI list) stays unsupported, so it keeps
/// the dispatcher's `fail not supported` answer instead of pretending a place
/// was chosen.
final class WechatLocation: NSObject, CLLocationManagerDelegate {
    /// Every invoke name answered by `handle(api:args:complete:)`.
    static let apis: Set<String> = [
        "getLocation",
        "getFuzzyLocation",
        "enableLocationUpdate",
        "disableLocationUpdate",
        "openLocation"
    ]

    private let permission: WechatPermissionHandler?
    private let publish: (String, Any) -> Void

    private var managerInstance: CLLocationManager?

    /// One pending one-shot fix. `CLLocationManager` allows one
    /// `requestLocation()` at a time, so overlapping calls are queued and
    /// answered in order.
    private struct FixRequest {
        let api: String
        let args: [String: Any]
        let fuzzy: Bool
        let complete: ([String: Any]) -> Void
    }

    private var fixes: [FixRequest] = []
    private var fixTimer: DispatchWorkItem?
    private var fixing = false
    private var updating = false
    private var updateType = "wgs84"
    private var disposed = false

    private static let defaultTimeout: TimeInterval = 15

    init(permission: WechatPermissionHandler?, publish: @escaping (String, Any) -> Void) {
        self.permission = permission
        self.publish = publish
        super.init()
    }

    /// Answer one invoke. A `nil` result means the answer arrives later through
    /// `complete`, after the permission sheet or Core Location responds.
    func handle(
        api: String,
        args: [String: Any],
        complete: @escaping ([String: Any]) -> Void
    ) -> [String: Any]? {
        switch api {
        case "getLocation", "getFuzzyLocation":
            let fuzzy = api == "getFuzzyLocation"
            onMain { self.oneShot(api: api, args: args, fuzzy: fuzzy, complete: complete) }
            return nil

        case "enableLocationUpdate":
            // Old clients stop the stream by invoking the start API with
            // `enable:false` instead of `disableLocationUpdate`.
            if (args["enable"] as? Bool) == false {
                onMain { self.stopUpdates() }
                return ["errMsg": "\(api):ok"]
            }
            onMain { self.startUpdates(api: api, args: args, complete: complete) }
            return nil

        case "disableLocationUpdate":
            onMain { self.stopUpdates() }
            return ["errMsg": "\(api):ok"]

        case "openLocation":
            return openLocation(api: api, args: args)

        default:
            return ["errMsg": "\(api):fail not supported"]
        }
    }

    func dispose() {
        onMainSync {
            self.disposed = true
            self.fixing = false
            self.updating = false
            self.fixTimer?.cancel()
            self.fixTimer = nil
            self.fixes.removeAll()
            self.managerInstance?.stopUpdatingLocation()
        }
    }

    // MARK: - One-shot fixes

    private func oneShot(
        api: String,
        args: [String: Any],
        fuzzy: Bool,
        complete: @escaping ([String: Any]) -> Void
    ) {
        withPermission(api: api, complete: complete) {
            self.fixes.append(FixRequest(api: api, args: args, fuzzy: fuzzy, complete: complete))
            self.pump()
        }
    }

    private func pump() {
        guard !disposed, !fixing, let request = fixes.first else { return }
        let manager = locationManager()
        fixing = true
        manager.desiredAccuracy = request.fuzzy
            ? kCLLocationAccuracyKilometer
            : accuracy(for: request.args)
        let timer = DispatchWorkItem { [weak self] in
            self?.finishFix(with: nil, error: "timeout")
        }
        fixTimer = timer
        DispatchQueue.main.asyncAfter(
            deadline: .now() + timeout(for: request),
            execute: timer
        )
        manager.requestLocation()
    }

    private func finishFix(with location: CLLocation?, error: String?) {
        fixTimer?.cancel()
        fixTimer = nil
        guard fixing, !fixes.isEmpty else { return }
        let request = fixes.removeFirst()
        fixing = false
        if disposed {
            return
        }
        if let location {
            request.complete(success(api: request.api, args: request.args, fuzzy: request.fuzzy, location: location))
        } else {
            request.complete(fail(request.api, error ?? "location failed"))
        }
        pump()
    }

    /// `highAccuracyExpireTime` is the Mini Program's own budget; WeChat clamps
    /// it, and a missing or silly value falls back to fifteen seconds.
    private func timeout(for request: FixRequest) -> TimeInterval {
        if request.fuzzy { return Self.defaultTimeout }
        guard (request.args["isHighAccuracy"] as? Bool) == true,
              let number = request.args["highAccuracyExpireTime"] as? NSNumber else {
            return Self.defaultTimeout
        }
        let milliseconds = number.doubleValue
        if milliseconds <= 0 { return Self.defaultTimeout }
        return min(max(milliseconds / 1000.0, 3), 30)
    }

    private func accuracy(for args: [String: Any]) -> CLLocationAccuracy {
        (args["isHighAccuracy"] as? Bool) == true
            ? kCLLocationAccuracyBest
            : kCLLocationAccuracyHundredMeters
    }

    // MARK: - Continuous updates

    private func startUpdates(
        api: String,
        args: [String: Any],
        complete: @escaping ([String: Any]) -> Void
    ) {
        withPermission(api: api, complete: complete) {
            let manager = self.locationManager()
            manager.desiredAccuracy = kCLLocationAccuracyBest
            manager.distanceFilter = kCLDistanceFilterNone
            self.updateType = args["type"] as? String ?? "wgs84"
            self.updating = true
            manager.startUpdatingLocation()
            complete(["errMsg": "\(api):ok"])
        }
    }

    private func stopUpdates() {
        updating = false
        managerInstance?.stopUpdatingLocation()
    }

    // MARK: - CLLocationManagerDelegate

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard !disposed, let location = locations.last else { return }
        if fixing {
            finishFix(with: location, error: nil)
        }
        if updating {
            publish("onLocationChange", payload(location, type: updateType))
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard !disposed else { return }
        let clError = error as? CLError
        // `kCLErrorLocationUnknown` is transient: Core Location is still trying,
        // and the request's own timeout is the real deadline.
        if clError?.code == .locationUnknown { return }
        let denied = clError?.code == .denied
        let code = denied ? 2 : 1
        if fixing {
            finishFix(with: nil, error: denied ? "auth deny" : "location failed")
        }
        if updating {
            publishError(code)
        }
    }

    // MARK: - openLocation

    private func openLocation(api: String, args: [String: Any]) -> [String: Any] {
        guard let latitude = number(args["latitude"]),
              let longitude = number(args["longitude"]),
              (-90.0...90.0).contains(latitude),
              (-180.0...180.0).contains(longitude) else {
            return fail(api, "parameter error")
        }
        let coordinate = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
        let name = (args["name"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            ?? (args["address"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            ?? ""
        let opened: Bool = onMainSync {
            let placemark = MKPlacemark(coordinate: coordinate)
            let item = MKMapItem(placemark: placemark)
            item.name = name.isEmpty ? "Location" : name
            return item.openInMaps(launchOptions: [
                MKLaunchOptionsMapCenterKey: NSValue(mkCoordinate: coordinate),
                MKLaunchOptionsMapSpanKey: NSValue(
                    mkCoordinateSpan: MKCoordinateSpan(
                        latitudeDelta: 0.02,
                        longitudeDelta: 0.02
                    )
                )
            ])
        }
        return opened
            ? ["errMsg": "\(api):ok"]
            : fail(api, "no map application")
    }

    // MARK: - Permission

    /// Run `work` once the Mini Program may read the device. The QChat sheet and
    /// the iOS prompt run first; a refusal answers `auth deny` and publishes the
    /// permission error to `wx.onLocationChangeError`.
    private func withPermission(
        api: String,
        complete: @escaping ([String: Any]) -> Void,
        work: @escaping () -> Void
    ) {
        if !CLLocationManager.locationServicesEnabled() {
            publishError(1)
            complete(fail(api, "location service disabled"))
            return
        }
        if authorized() {
            work()
            return
        }
        guard let permission else {
            complete(fail(api, "no permission handler"))
            return
        }
        permission.request(permission: WechatPermission.location) { [weak self] granted in
            guard let self else { return }
            self.onMain {
                guard !self.disposed else { return }
                if granted {
                    work()
                } else {
                    self.publishError(2)
                    complete(self.fail(api, "auth deny"))
                }
            }
        }
    }

    private func authorized() -> Bool {
        let status = locationManager().authorizationStatus
        return status == .authorizedWhenInUse || status == .authorizedAlways
    }

    // MARK: - Payloads

    private func success(
        api: String,
        args: [String: Any],
        fuzzy: Bool,
        location: CLLocation
    ) -> [String: Any] {
        var result: [String: Any] = ["errMsg": "\(api):ok"]
        // `getFuzzyLocation` always reports GCJ02 and only the pair; WeChat's
        // own documentation says so. `getLocation` follows `type`.
        let type = fuzzy ? "gcj02" : (args["type"] as? String ?? "wgs84")
        let pair = coordinate(location, type: type)
        result["latitude"] = pair.0
        result["longitude"] = pair.1
        if !fuzzy {
            result["speed"] = max(0, location.speed)
            result["accuracy"] = max(0, location.horizontalAccuracy)
            result["altitude"] = location.altitude
            result["verticalAccuracy"] = max(0, location.verticalAccuracy)
            result["horizontalAccuracy"] = max(0, location.horizontalAccuracy)
        }
        return result
    }

    private func payload(_ location: CLLocation, type: String) -> [String: Any] {
        let pair = coordinate(location, type: type)
        return [
            "latitude": pair.0,
            "longitude": pair.1,
            "speed": max(0, location.speed),
            "accuracy": max(0, location.horizontalAccuracy),
            "altitude": location.altitude,
            "verticalAccuracy": max(0, location.verticalAccuracy),
            "horizontalAccuracy": max(0, location.horizontalAccuracy)
        ]
    }

    private func coordinate(_ location: CLLocation, type: String) -> (Double, Double) {
        let latitude = location.coordinate.latitude
        let longitude = location.coordinate.longitude
        if type == "gcj02" {
            return WechatCoordinates.toGcj02(latitude: latitude, longitude: longitude)
        }
        return (latitude, longitude)
    }

    private func publishError(_ code: Int) {
        if disposed { return }
        publish("onLocationChangeError", ["errCode": code])
    }

    private func fail(_ api: String, _ reason: String) -> [String: Any] {
        ["errMsg": "\(api):fail \(reason)"]
    }

    // MARK: - System helpers

    private func locationManager() -> CLLocationManager {
        if let existing = managerInstance { return existing }
        let created = CLLocationManager()
        created.delegate = self
        managerInstance = created
        return created
    }

    private func number(_ value: Any?) -> Double? {
        switch value {
        case let number as NSNumber:
            return number.doubleValue
        case let text as String:
            return Double(text)
        default:
            return nil
        }
    }

    private func onMain(_ body: @escaping () -> Void) {
        if Thread.isMainThread {
            body()
        } else {
            DispatchQueue.main.async(execute: body)
        }
    }

    private func onMainSync<T>(_ body: @escaping () -> T) -> T {
        if Thread.isMainThread {
            return body()
        }
        return DispatchQueue.main.sync(execute: body)
    }
}
