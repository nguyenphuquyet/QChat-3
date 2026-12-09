package com.qchat.miniapp.wechat

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import androidx.core.util.Consumer
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The real location APIs behind `wx.getLocation`, `wx.getFuzzyLocation`,
 * `wx.startLocationUpdate` / `wx.stopLocationUpdate` and `wx.openLocation`.
 *
 * Real WeChat answers these from the client process: the Base Library only
 * serialises the call and checks the arguments. This class reads the Android
 * `LocationManager`:
 *
 * - `getLocation` takes one fresh fix (GPS when the precise permission is held,
 *   the network provider otherwise) and reports the whole `Location`;
 * - `getFuzzyLocation` takes a network fix and reports a city-level pair;
 * - `enableLocationUpdate` starts a one-second update stream that is published
 *   as `onLocationChange`, and provider loss is published as
 *   `onLocationChangeError`;
 * - `disableLocationUpdate` stops that stream;
 * - `openLocation` opens the coordinates in the installed map application.
 *
 * Every API asks the embedder for `scope.userLocation` before it touches the
 * device, so the QChat sheet and the Android runtime prompt run first.
 *
 * `wx.chooseLocation` is answered by [WechatLocationPicker], not here: it needs
 * a map UI. `wx.choosePoi` (a plain POI list) stays unsupported, so it keeps
 * the dispatcher's `fail not supported` answer instead of pretending a place
 * was chosen.
 */
internal class WechatLocation(
    private val context: Context,
    private val permissions: WechatPermissionHandler?,
    private val publish: (String, JSONObject) -> Unit,
) {
    companion object {
        /** Every invoke name answered by [handle]. */
        val APIS: Set<String> = setOf(
            "getLocation",
            "getFuzzyLocation",
            "enableLocationUpdate",
            "disableLocationUpdate",
            "openLocation",
        )

        private const val DEFAULT_TIMEOUT_MS = 15_000L
        private const val UPDATE_INTERVAL_MS = 1_000L

        // `onLocationChangeError` code 1 is a system/provider failure; code 2
        // is a refused permission. The Base Library forwards the number to the
        // Mini Program unchanged.
        private const val ERROR_SYSTEM = 1
        private const val ERROR_PERMISSION = 2
    }

    private val main = Handler(Looper.getMainLooper())
    private val disposed = AtomicBoolean(false)
    private var listener: LocationListener? = null

    /**
     * Answer one invoke. A `null` result means the answer arrives later through
     * [answer], after the permission sheet or the location system responds.
     */
    fun handle(api: String, args: JSONObject, answer: (JSONObject) -> Unit): JSONObject? =
        when (api) {
            "getLocation" -> {
                oneShot(api, args, fuzzy = false, answer = answer)
                null
            }

            "getFuzzyLocation" -> {
                oneShot(api, args, fuzzy = true, answer = answer)
                null
            }

            "enableLocationUpdate" -> {
                // Old clients stop the stream by invoking the start API with
                // `enable:false` instead of `disableLocationUpdate`.
                if (args.optBoolean("enable", true)) {
                    startUpdates(api, args, answer)
                    null
                } else {
                    stopUpdates(api)
                }
            }

            "disableLocationUpdate" -> stopUpdates(api)

            "openLocation" -> openLocation(api, args)

            else -> fail(api, "not supported")
        }

    fun dispose() {
        disposed.set(true)
        stopUpdatesInternal()
        listener = null
        main.removeCallbacksAndMessages(null)
    }

    // ---- one-shot fixes -----------------------------------------------------

    private fun oneShot(
        api: String,
        args: JSONObject,
        fuzzy: Boolean,
        answer: (JSONObject) -> Unit,
    ) {
        withPermission(api, answer) {
            val manager = locationManager()
            if (manager == null) {
                answer(fail(api, "location service unavailable"))
                return@withPermission
            }
            if (!locationEnabled(manager)) {
                answer(fail(api, "location service disabled"))
                return@withPermission
            }
            val provider = provider(manager, fuzzy = fuzzy)
            if (provider == null) {
                answer(fail(api, "location service disabled"))
                return@withPermission
            }
            val timeoutMs = timeout(args, fuzzy)
            requestFix(manager, provider, timeoutMs, api, args, fuzzy, answer)
        }
    }

    @SuppressLint("MissingPermission")
    private fun requestFix(
        manager: LocationManager,
        provider: String,
        timeoutMs: Long,
        api: String,
        args: JSONObject,
        fuzzy: Boolean,
        answer: (JSONObject) -> Unit,
    ) {
        val answered = AtomicBoolean(false)
        val cancellation = CancellationSignal()
        val finish: (JSONObject) -> Unit = { result ->
            if (answered.compareAndSet(false, true)) answer(result)
        }
        main.postDelayed(
            Runnable {
                cancellation.cancel()
                finish(fail(api, "timeout"))
            },
            timeoutMs,
        )
        try {
            LocationManagerCompat.getCurrentLocation(
                manager,
                provider,
                cancellation,
                ContextCompat.getMainExecutor(context),
                Consumer { location ->
                    if (!disposed.get()) {
                        if (location == null) {
                            finish(fail(api, "location failed"))
                        } else {
                            finish(success(api, args, fuzzy, location))
                        }
                    }
                },
            )
        } catch (error: SecurityException) {
            finish(fail(api, "auth deny"))
        } catch (error: Exception) {
            finish(fail(api, "system error"))
        }
    }

    /**
     * How long `getLocation` may wait for a fix. `highAccuracyExpireTime` is the
     * Mini Program's own budget; WeChat clamps it and otherwise waits fifteen
     * seconds, so a missing or silly value cannot hang the promise.
     */
    private fun timeout(args: JSONObject, fuzzy: Boolean): Long {
        if (fuzzy) return DEFAULT_TIMEOUT_MS
        if (!args.optBoolean("isHighAccuracy", false)) return DEFAULT_TIMEOUT_MS
        val requested = args.optLong("highAccuracyExpireTime", 0L)
        if (requested <= 0L) return DEFAULT_TIMEOUT_MS
        return requested.coerceIn(3_000L, 30_000L)
    }

    // ---- continuous updates -------------------------------------------------

    @SuppressLint("MissingPermission")
    private fun startUpdates(api: String, args: JSONObject, answer: (JSONObject) -> Unit) {
        withPermission(api, answer) {
            val manager = locationManager()
            if (manager == null) {
                answer(fail(api, "location service unavailable"))
                return@withPermission
            }
            if (!locationEnabled(manager)) {
                publishError(ERROR_SYSTEM)
                answer(fail(api, "location service disabled"))
                return@withPermission
            }
            val provider = provider(manager, fuzzy = false)
            if (provider == null) {
                publishError(ERROR_SYSTEM)
                answer(fail(api, "location service disabled"))
                return@withPermission
            }
            stopUpdatesInternal()
            val type = args.optString("type", "wgs84")
            val listener = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    if (disposed.get()) return
                    publish("onLocationChange", payload(location, type))
                }

                override fun onProviderDisabled(provider: String) {
                    if (disposed.get()) return
                    publishError(ERROR_SYSTEM)
                }
            }
            try {
                manager.requestLocationUpdates(
                    provider,
                    UPDATE_INTERVAL_MS,
                    0f,
                    listener,
                    Looper.getMainLooper(),
                )
                this.listener = listener
                answer(JSONObject().put("errMsg", "$api:ok"))
            } catch (error: SecurityException) {
                answer(fail(api, "auth deny"))
            } catch (_: Exception) {
                answer(fail(api, "system error"))
            }
        }
    }

    private fun stopUpdates(api: String): JSONObject {
        stopUpdatesInternal()
        return JSONObject().put("errMsg", "$api:ok")
    }

    private fun stopUpdatesInternal() {
        val manager = locationManager() ?: return
        val current = listener ?: return
        listener = null
        try {
            manager.removeUpdates(current)
        } catch (_: Exception) {
            // The provider went away with the process; nothing to unregister.
        }
    }

    // ---- openLocation -------------------------------------------------------

    /**
     * `wx.openLocation` is fire-and-forget in the Base Library (`T.IN`), so the
     * reply never reaches the Mini Program. The coordinates still open the
     * installed map application; when none handles a `geo:` intent the web map
     * is opened instead, which is a real navigation rather than a silent `ok`.
     */
    private fun openLocation(api: String, args: JSONObject): JSONObject {
        val latitude = args.optDouble("latitude", Double.NaN)
        val longitude = args.optDouble("longitude", Double.NaN)
        if (latitude.isNaN() || longitude.isNaN() ||
            latitude < -90.0 || latitude > 90.0 ||
            longitude < -180.0 || longitude > 180.0
        ) {
            return fail(api, "parameter error")
        }
        val label = args.optString("name").ifEmpty { args.optString("address") }
        val geo = "geo:$latitude,$longitude?q=$latitude,$longitude" +
            if (label.isEmpty()) "" else "(${Uri.encode(label)})"
        try {
            context.startActivity(
                Intent(Intent.ACTION_VIEW, Uri.parse(geo))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            return JSONObject().put("errMsg", "$api:ok")
        } catch (_: ActivityNotFoundException) {
            // No map application can take a `geo:` URI.
        } catch (_: Exception) {
            return fail(api, "system error")
        }
        val web = "https://www.google.com/maps/search/?api=1&query=$latitude,$longitude"
        return try {
            context.startActivity(
                Intent(Intent.ACTION_VIEW, Uri.parse(web))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            JSONObject().put("errMsg", "$api:ok")
        } catch (_: Exception) {
            fail(api, "no map application")
        }
    }

    // ---- permission ---------------------------------------------------------

    /**
     * Run [work] once the Mini Program may read the device. The QChat sheet and
     * the Android runtime prompt run first; a refusal answers `auth deny`.
     */
    private fun withPermission(
        api: String,
        answer: (JSONObject) -> Unit,
        work: () -> Unit,
    ) {
        if (hasPermission()) {
            work()
            return
        }
        val handler = permissions
        if (handler == null) {
            answer(fail(api, "no permission handler"))
            return
        }
        handler.request(WechatPermissionHandler.LOCATION) { granted ->
            main.post {
                if (disposed.get()) return@post
                if (granted) {
                    work()
                } else {
                    publishError(ERROR_PERMISSION)
                    answer(fail(api, "auth deny"))
                }
            }
        }
    }

    private fun hasPermission(): Boolean =
        hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
            hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)

    private fun hasPermission(permission: String): Boolean = try {
        ContextCompat.checkSelfPermission(context, permission) ==
            PackageManager.PERMISSION_GRANTED
    } catch (_: Exception) {
        false
    }

    // ---- payloads -----------------------------------------------------------

    private fun success(
        api: String,
        args: JSONObject,
        fuzzy: Boolean,
        location: Location,
    ): JSONObject {
        val result = JSONObject().put("errMsg", "$api:ok")
        // `getFuzzyLocation` always reports GCJ02 and only the pair; WeChat
        // says so in its own documentation. `getLocation` follows `type`.
        val type = if (fuzzy) "gcj02" else args.optString("type", "wgs84")
        val shifted = if (type == "gcj02") {
            WechatCoordinates.toGcj02(location.latitude, location.longitude)
        } else {
            location.latitude to location.longitude
        }
        result.put("latitude", shifted.first).put("longitude", shifted.second)
        if (!fuzzy) {
            result.put("speed", if (location.hasSpeed()) location.speed.toDouble() else 0.0)
            result.put("accuracy", if (location.hasAccuracy()) location.accuracy.toDouble() else 0.0)
            result.put("altitude", if (location.hasAltitude()) location.altitude else 0.0)
            result.put(
                "verticalAccuracy",
                if (location.hasVerticalAccuracy()) location.verticalAccuracyMeters.toDouble() else 0.0,
            )
            result.put(
                "horizontalAccuracy",
                if (location.hasAccuracy()) location.accuracy.toDouble() else 0.0,
            )
        }
        return result
    }

    private fun payload(location: Location, type: String): JSONObject {
        val shifted = if (type == "gcj02") {
            WechatCoordinates.toGcj02(location.latitude, location.longitude)
        } else {
            location.latitude to location.longitude
        }
        return JSONObject()
            .put("latitude", shifted.first)
            .put("longitude", shifted.second)
            .put("speed", if (location.hasSpeed()) location.speed.toDouble() else 0.0)
            .put("accuracy", if (location.hasAccuracy()) location.accuracy.toDouble() else 0.0)
            .put("altitude", if (location.hasAltitude()) location.altitude else 0.0)
            .put(
                "verticalAccuracy",
                if (location.hasVerticalAccuracy()) location.verticalAccuracyMeters.toDouble() else 0.0,
            )
            .put(
                "horizontalAccuracy",
                if (location.hasAccuracy()) location.accuracy.toDouble() else 0.0,
            )
    }

    private fun publishError(code: Int) {
        if (disposed.get()) return
        publish("onLocationChangeError", JSONObject().put("errCode", code))
    }

    private fun fail(api: String, reason: String): JSONObject =
        JSONObject().put("errMsg", "$api:fail $reason")

    // ---- system helpers -----------------------------------------------------

    private fun locationManager(): LocationManager? =
        context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager

    private fun locationEnabled(manager: LocationManager): Boolean = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            manager.isLocationEnabled
        } else {
            manager.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
        }
    } catch (_: Exception) {
        false
    }

    /**
     * The provider a call should read: the network provider for a fuzzy fix or
     * when only the approximate permission is held, GPS for a precise fix.
     */
    private fun provider(manager: LocationManager, fuzzy: Boolean): String? {
        val fine = hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)
        val gps = isEnabled(manager, LocationManager.GPS_PROVIDER)
        val network = isEnabled(manager, LocationManager.NETWORK_PROVIDER)
        if (fuzzy) {
            return when {
                network -> LocationManager.NETWORK_PROVIDER
                fine && gps -> LocationManager.GPS_PROVIDER
                else -> null
            }
        }
        return when {
            fine && gps -> LocationManager.GPS_PROVIDER
            network -> LocationManager.NETWORK_PROVIDER
            else -> null
        }
    }

    private fun isEnabled(manager: LocationManager, provider: String): Boolean = try {
        manager.isProviderEnabled(provider)
    } catch (_: Exception) {
        false
    }
}
