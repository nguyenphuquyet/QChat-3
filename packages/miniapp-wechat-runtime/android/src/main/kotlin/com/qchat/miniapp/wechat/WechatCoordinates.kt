package com.qchat.miniapp.wechat

/**
 * The WGS84 -> GCJ02 shift the Chinese map ecosystem uses.
 *
 * Android's [android.location.LocationManager] reports WGS84 coordinates, while
 * `wx.getLocation({type:"gcj02"})`, `wx.getFuzzyLocation` and every WeChat map
 * API speak GCJ02. Without the shift a real fix lands a few hundred metres off
 * on a Chinese map, so the location module applies the standard transform.
 *
 * The algorithm is the published `eviltransform` one: outside mainland China the
 * datum is left untouched, because the offset is only defined there.
 */
internal object WechatCoordinates {
    private const val A = 6378245.0
    private const val EE = 0.00669342162296594323

    /** The `(latitude, longitude)` pair in GCJ02. */
    fun toGcj02(latitude: Double, longitude: Double): Pair<Double, Double> {
        if (outsideChina(latitude, longitude)) return latitude to longitude
        var deltaLat = transformLatitude(longitude - 105.0, latitude - 35.0)
        var deltaLongitude = transformLongitude(longitude - 105.0, latitude - 35.0)
        val radianLatitude = latitude / 180.0 * Math.PI
        var magic = Math.sin(radianLatitude)
        magic = 1 - EE * magic * magic
        val sqrtMagic = Math.sqrt(magic)
        deltaLat = (deltaLat * 180.0) /
            ((A * (1 - EE)) / (magic * sqrtMagic) * Math.PI)
        deltaLongitude = (deltaLongitude * 180.0) /
            (A / sqrtMagic * Math.cos(radianLatitude) * Math.PI)
        return (latitude + deltaLat) to (longitude + deltaLongitude)
    }

    private fun outsideChina(latitude: Double, longitude: Double): Boolean =
        longitude < 72.004 || longitude > 137.8347 ||
            latitude < 0.8293 || latitude > 55.8271

    private fun transformLatitude(x: Double, y: Double): Double {
        var result = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y +
            0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
        result += (20.0 * Math.sin(6.0 * x * Math.PI) +
            20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0
        result += (20.0 * Math.sin(y * Math.PI) +
            40.0 * Math.sin(y / 3.0 * Math.PI)) * 2.0 / 3.0
        result += (160.0 * Math.sin(y / 12.0 * Math.PI) +
            320.0 * Math.sin(y * Math.PI / 30.0)) * 2.0 / 3.0
        return result
    }

    private fun transformLongitude(x: Double, y: Double): Double {
        var result = 300.0 + x + 2.0 * y + 0.1 * x * x +
            0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
        result += (20.0 * Math.sin(6.0 * x * Math.PI) +
            20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0
        result += (20.0 * Math.sin(x * Math.PI) +
            40.0 * Math.sin(x / 3.0 * Math.PI)) * 2.0 / 3.0
        result += (150.0 * Math.sin(x / 12.0 * Math.PI) +
            300.0 * Math.sin(x / 30.0 * Math.PI)) * 2.0 / 3.0
        return result
    }
}
