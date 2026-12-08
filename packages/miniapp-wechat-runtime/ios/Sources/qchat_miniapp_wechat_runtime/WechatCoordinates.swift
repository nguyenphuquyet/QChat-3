import Foundation

/// The WGS84 -> GCJ02 shift the Chinese map ecosystem uses.
///
/// `CLLocationManager` reports WGS84 coordinates, while
/// `wx.getLocation({type:"gcj02"})`, `wx.getFuzzyLocation` and every WeChat map
/// API speak GCJ02. Without the shift a real fix lands a few hundred metres off
/// on a Chinese map, so the location module applies the standard transform.
///
/// The algorithm is the published `eviltransform` one: outside mainland China
/// the datum is left untouched, because the offset is only defined there.
enum WechatCoordinates {
    private static let a = 6378245.0
    private static let ee = 0.00669342162296594323

    /// The `(latitude, longitude)` pair in GCJ02.
    static func toGcj02(latitude: Double, longitude: Double) -> (Double, Double) {
        if outsideChina(latitude: latitude, longitude: longitude) {
            return (latitude, longitude)
        }
        var deltaLatitude = transformLatitude(x: longitude - 105.0, y: latitude - 35.0)
        var deltaLongitude = transformLongitude(x: longitude - 105.0, y: latitude - 35.0)
        let radianLatitude = latitude / 180.0 * Double.pi
        var magic = sin(radianLatitude)
        magic = 1 - ee * magic * magic
        let sqrtMagic = sqrt(magic)
        deltaLatitude = (deltaLatitude * 180.0) /
            ((a * (1 - ee)) / (magic * sqrtMagic) * Double.pi)
        deltaLongitude = (deltaLongitude * 180.0) /
            (a / sqrtMagic * cos(radianLatitude) * Double.pi)
        return (latitude + deltaLatitude, longitude + deltaLongitude)
    }

    private static func outsideChina(latitude: Double, longitude: Double) -> Bool {
        longitude < 72.004 || longitude > 137.8347 ||
            latitude < 0.8293 || latitude > 55.8271
    }

    private static func transformLatitude(x: Double, y: Double) -> Double {
        var result = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y +
            0.1 * x * y + 0.2 * sqrt(abs(x))
        result += (20.0 * sin(6.0 * x * Double.pi) +
            20.0 * sin(2.0 * x * Double.pi)) * 2.0 / 3.0
        result += (20.0 * sin(y * Double.pi) +
            40.0 * sin(y / 3.0 * Double.pi)) * 2.0 / 3.0
        result += (160.0 * sin(y / 12.0 * Double.pi) +
            320.0 * sin(y * Double.pi / 30.0)) * 2.0 / 3.0
        return result
    }

    private static func transformLongitude(x: Double, y: Double) -> Double {
        var result = 300.0 + x + 2.0 * y + 0.1 * x * x +
            0.1 * x * y + 0.1 * sqrt(abs(x))
        result += (20.0 * sin(6.0 * x * Double.pi) +
            20.0 * sin(2.0 * x * Double.pi)) * 2.0 / 3.0
        result += (20.0 * sin(x * Double.pi) +
            40.0 * sin(x / 3.0 * Double.pi)) * 2.0 / 3.0
        result += (150.0 * sin(x / 12.0 * Double.pi) +
            300.0 * sin(x / 30.0 * Double.pi)) * 2.0 / 3.0
        return result
    }
}
