package com.qchat.miniapp.wechat

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.telephony.TelephonyManager
import android.view.View
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The device APIs the native layer owns directly.
 *
 * Real WeChat answers these from the client process: the Base Library only
 * serialises the call and checks the arguments. This class does the same with
 * the Android system services:
 *
 * - `vibrateShort` / `vibrateLong` drive the device vibrator;
 * - `setClipboardData` / `getClipboardData` read and write the system clipboard;
 * - `setKeepScreenOn` sets `keepScreenOn` on the page container;
 * - `getScreenBrightness` / `setScreenBrightness` read the panel and write the
 *   activity window attribute (no `WRITE_SETTINGS` permission needed);
 * - `getBatteryInfo` reads the battery manager;
 * - `getNetworkType` reads the live `ConnectivityManager` state and
 *   `onNetworkStatusChange` is pushed when the default network changes.
 *
 * It also answers the individual `getSystemInfo({type})` probes the Base
 * Library's `getSystemSetting` / `getAppAuthorizeSetting` getters issue at
 * startup (`wifiEnabled`, `cameraAuthorized`, ...). Those getters read a key
 * named after the requested type, so the reply is `{errMsg, <type>: value}`.
 */
internal class WechatDevice(
    private val context: Context,
    private val container: View?,
    private val publish: (String, JSONObject) -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private val disposed = AtomicBoolean(false)
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    /** The value the Mini Program last wrote through `setScreenBrightness`. */
    @Volatile
    private var windowBrightness: Double? = null

    /** Start watching the default network so changes can be pushed. */
    fun start() {
        if (disposed.get()) return
        val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE)
            as? ConnectivityManager ?: return
        try {
            val callback = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) = notifyNetwork()

                override fun onLost(network: Network) = notifyNetwork()

                override fun onCapabilitiesChanged(
                    network: Network,
                    capabilities: NetworkCapabilities,
                ) = notifyNetwork()
            }
            manager.registerDefaultNetworkCallback(callback)
            networkCallback = callback
        } catch (_: Exception) {
            // Without ACCESS_NETWORK_STATE (or on an unusual device) the
            // manager refuses the callback; `getNetworkType` still works.
        }
    }

    fun dispose() {
        if (!disposed.compareAndSet(false, true)) return
        val callback = networkCallback
        networkCallback = null
        if (callback != null) {
            try {
                val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE)
                    as? ConnectivityManager
                manager?.unregisterNetworkCallback(callback)
            } catch (_: Exception) {
                // Already unregistered or the process is going away.
            }
        }
    }

    /** Every invoke name answered here. */
    fun handle(api: String, args: JSONObject): JSONObject = when (api) {
        "vibrateShort" -> vibrate(api, short = true)
        "vibrateLong" -> vibrate(api, short = false)
        "setClipboardData" -> setClipboardData(api, args)
        "getClipboardData" -> getClipboardData(api)
        "setKeepScreenOn" -> setKeepScreenOn(api, args)
        "getScreenBrightness" -> getScreenBrightness(api)
        "setScreenBrightness" -> setScreenBrightness(api, args)
        "getBatteryInfo", "getBatteryInfoSync" -> batteryInfo(api)
        "getNetworkType" -> networkType(api)
        else -> JSONObject().put("errMsg", "$api:fail not supported")
    }

    /**
     * The value behind one `getSystemSetting()` / `getAppAuthorizeSetting()`
     * property. The Base Library requests `getSystemInfo({type: name})` and
     * reads `reply[name]`, so unknown names fall back to `false`.
     */
    fun settingValue(type: String): Any = when (type) {
        "wifiEnabled" -> wifiEnabled()
        "bluetoothEnabled" -> bluetoothEnabled()
        "locationEnabled" -> locationEnabled()
        "deviceOrientation" -> deviceOrientation()
        "albumAuthorized" -> albumAuthorized()
        "bluetoothAuthorized" -> bluetoothAuthorized()
        "cameraAuthorized" -> hasPermission(Manifest.permission.CAMERA)
        "locationAuthorized" -> locationAuthorized()
        "locationReducedAccuracy" -> locationReducedAccuracy()
        "microphoneAuthorized" -> hasPermission(Manifest.permission.RECORD_AUDIO)
        "notificationAlertAuthorized",
        "notificationAuthorized",
        "notificationBadgeAuthorized",
        "notificationSoundAuthorized",
        -> notificationsEnabled()

        "phoneCalendarAuthorized" -> hasPermission(Manifest.permission.READ_CALENDAR)
        else -> false
    }

    // ---- vibration ----------------------------------------------------------

    private fun vibrate(api: String, short: Boolean): JSONObject {
        val vibrator = vibrator()
        if (vibrator == null || !vibrator.hasVibrator()) {
            return JSONObject().put("errMsg", "$api:fail vibrator unavailable")
        }
        return try {
            val duration = if (short) SHORT_VIBRATION_MS else LONG_VIBRATION_MS
            vibrator.vibrate(VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE))
            JSONObject().put("errMsg", "$api:ok")
        } catch (error: Exception) {
            JSONObject().put("errMsg", "$api:fail ${failureMessage(error)}")
        }
    }

    private fun vibrator(): Vibrator? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)
                ?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }

    // ---- clipboard ----------------------------------------------------------

    private fun setClipboardData(api: String, args: JSONObject): JSONObject {
        val manager = context.getSystemService(Context.CLIPBOARD_SERVICE)
            as? ClipboardManager
            ?: return JSONObject().put("errMsg", "$api:fail clipboard unavailable")
        val text = args.opt("data")?.toString().orEmpty()
        return try {
            manager.setPrimaryClip(ClipData.newPlainText("text", text))
            JSONObject().put("errMsg", "$api:ok")
        } catch (error: Exception) {
            JSONObject().put("errMsg", "$api:fail ${failureMessage(error)}")
        }
    }

    private fun getClipboardData(api: String): JSONObject {
        val manager = context.getSystemService(Context.CLIPBOARD_SERVICE)
            as? ClipboardManager
            ?: return JSONObject().put("errMsg", "$api:fail clipboard unavailable")
        val text = try {
            val clip = manager.primaryClip
            if (clip != null && clip.itemCount > 0) {
                clip.getItemAt(0).coerceToText(context)?.toString().orEmpty()
            } else {
                ""
            }
        } catch (_: Exception) {
            ""
        }
        return JSONObject().put("errMsg", "$api:ok").put("data", text)
    }

    // ---- screen -------------------------------------------------------------

    private fun setKeepScreenOn(api: String, args: JSONObject): JSONObject {
        val target = container
            ?: return JSONObject().put("errMsg", "$api:fail no container")
        val keepOn = args.optBoolean("keepScreenOn", false)
        runOnMain { target.keepScreenOn = keepOn }
        return JSONObject().put("errMsg", "$api:ok")
    }

    private fun getScreenBrightness(api: String): JSONObject {
        val value = windowBrightness ?: systemBrightness()
        return JSONObject().put("errMsg", "$api:ok").put("value", value)
    }

    private fun systemBrightness(): Double {
        val raw = try {
            Settings.System.getInt(
                context.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS,
            )
        } catch (_: Exception) {
            -1
        }
        // Android stores the panel value as 0..255; WeChat reports 0..1.
        return if (raw in 0..255) raw / 255.0 else 0.5
    }

    private fun setScreenBrightness(api: String, args: JSONObject): JSONObject {
        val value = args.optDouble("value", -1.0)
        if (value < 0.0 || value > 1.0) {
            return JSONObject().put("errMsg", "$api:fail parameter error")
        }
        // The app context is not attached to a window: the activity has to be
        // read from the page container, which is what owns the window whose
        // brightness we change.
        val activity = findActivity(container?.context ?: context)
            ?: return JSONObject().put("errMsg", "$api:fail no activity")
        windowBrightness = value
        val applied = runOnMainNow {
            try {
                val attributes = activity.window.attributes
                attributes.screenBrightness = value.toFloat()
                activity.window.attributes = attributes
                true
            } catch (_: Exception) {
                false
            }
        }
        return if (applied == true) {
            JSONObject().put("errMsg", "$api:ok")
        } else {
            JSONObject().put("errMsg", "$api:fail window unavailable")
        }
    }

    // ---- battery ------------------------------------------------------------

    private fun batteryInfo(api: String): JSONObject {
        var level = -1
        var charging = false
        try {
            val manager = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
            if (manager != null) {
                level = manager.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
                charging = manager.isCharging
            }
        } catch (_: Exception) {
            // Fall back to the sticky broadcast below.
        }
        if (level !in 0..100) {
            val intent = try {
                context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            } catch (_: Exception) {
                null
            }
            val rawLevel = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
            if (rawLevel >= 0 && scale > 0) {
                level = (rawLevel * 100) / scale
            }
            val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
            charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                status == BatteryManager.BATTERY_STATUS_FULL
        }
        return JSONObject()
            .put("errMsg", "$api:ok")
            .put("level", level.coerceIn(0, 100))
            .put("isCharging", charging)
    }

    // ---- network ------------------------------------------------------------

    private fun networkType(api: String): JSONObject = JSONObject()
        .put("errMsg", "$api:ok")
        .put("networkType", currentNetworkType())
        .put("signalStrength", 0)
        .put("hasSystemProxy", false)

    private fun notifyNetwork() {
        if (disposed.get()) return
        val type = currentNetworkType()
        publish(
            "onNetworkStatusChange",
            JSONObject()
                .put("isConnected", type != "none")
                .put("networkType", type),
        )
    }

    private fun currentNetworkType(): String {
        val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE)
            as? ConnectivityManager ?: return "unknown"
        val network = try {
            manager.activeNetwork
        } catch (_: Exception) {
            null
        } ?: return "none"
        val capabilities = try {
            manager.getNetworkCapabilities(network)
        } catch (_: Exception) {
            null
        } ?: return "none"
        return when {
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "wifi"
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> cellularType()
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN) -> "wifi"
            else -> "unknown"
        }
    }

    private fun cellularType(): String = try {
        val telephony = context.getSystemService(Context.TELEPHONY_SERVICE)
            as? TelephonyManager
        when (telephony?.dataNetworkType) {
            TelephonyManager.NETWORK_TYPE_GPRS,
            TelephonyManager.NETWORK_TYPE_EDGE,
            TelephonyManager.NETWORK_TYPE_CDMA,
            TelephonyManager.NETWORK_TYPE_1xRTT,
            TelephonyManager.NETWORK_TYPE_IDEN,
            -> "2g"

            TelephonyManager.NETWORK_TYPE_UMTS,
            TelephonyManager.NETWORK_TYPE_EVDO_0,
            TelephonyManager.NETWORK_TYPE_EVDO_A,
            TelephonyManager.NETWORK_TYPE_EVDO_B,
            TelephonyManager.NETWORK_TYPE_HSDPA,
            TelephonyManager.NETWORK_TYPE_HSUPA,
            TelephonyManager.NETWORK_TYPE_HSPA,
            TelephonyManager.NETWORK_TYPE_HSPAP,
            TelephonyManager.NETWORK_TYPE_EHRPD,
            -> "3g"

            TelephonyManager.NETWORK_TYPE_LTE -> "4g"
            TelephonyManager.NETWORK_TYPE_NR -> "5g"
            else -> "4g"
        }
    } catch (_: Exception) {
        "4g"
    }

    // ---- system setting probes ---------------------------------------------

    private fun wifiEnabled(): Boolean = try {
        val manager = context.applicationContext.getSystemService(Context.WIFI_SERVICE)
            as? android.net.wifi.WifiManager
        manager?.isWifiEnabled ?: false
    } catch (_: Exception) {
        false
    }

    private fun bluetoothEnabled(): Boolean = try {
        val manager = context.getSystemService(Context.BLUETOOTH_SERVICE)
            as? android.bluetooth.BluetoothManager
        manager?.adapter?.isEnabled ?: false
    } catch (_: Exception) {
        false
    }

    private fun locationEnabled(): Boolean {
        val manager = context.getSystemService(Context.LOCATION_SERVICE)
            as? LocationManager ?: return false
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                manager.isLocationEnabled
            } else {
                manager.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                    manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun deviceOrientation(): String {
        val orientation = context.resources.configuration.orientation
        return if (orientation == Configuration.ORIENTATION_LANDSCAPE) "landscape" else "portrait"
    }

    private fun albumAuthorized(): Boolean {
        val primary = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_IMAGES
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        if (hasPermission(primary)) return true
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
            hasPermission(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
    }

    private fun bluetoothAuthorized(): Boolean {
        val permission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Manifest.permission.BLUETOOTH_CONNECT
        } else {
            Manifest.permission.BLUETOOTH
        }
        return hasPermission(permission)
    }

    private fun locationAuthorized(): Boolean =
        hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
            hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)

    private fun locationReducedAccuracy(): Boolean =
        !hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) &&
            hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)

    private fun notificationsEnabled(): Boolean = try {
        NotificationManagerCompat.from(context).areNotificationsEnabled()
    } catch (_: Exception) {
        false
    }

    private fun hasPermission(permission: String): Boolean = try {
        ContextCompat.checkSelfPermission(context, permission) ==
            PackageManager.PERMISSION_GRANTED
    } catch (_: Exception) {
        false
    }

    // ---- helpers ------------------------------------------------------------

    private fun findActivity(context: Context): Activity? {
        var cursor: Context? = context
        while (cursor != null) {
            if (cursor is Activity) return cursor
            cursor = (cursor as? ContextWrapper)?.baseContext
        }
        return null
    }

    private fun failureMessage(error: Throwable): String {
        val message = error.message?.trim().orEmpty()
        return if (message.isEmpty()) {
            error.javaClass.simpleName
        } else {
            message.replace('\n', ' ').take(200)
        }
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            main.post(block)
        }
    }

    private fun <T> runOnMainNow(block: () -> T): T? {
        if (Looper.myLooper() == Looper.getMainLooper()) return block()
        var result: T? = null
        val latch = java.util.concurrent.CountDownLatch(1)
        main.post {
            result = block()
            latch.countDown()
        }
        try {
            latch.await(2, java.util.concurrent.TimeUnit.SECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
        return result
    }

    companion object {
        /** Every invoke name that is answered by [handle]. */
        val APIS = setOf(
            "vibrateShort",
            "vibrateLong",
            "setClipboardData",
            "getClipboardData",
            "setKeepScreenOn",
            "getScreenBrightness",
            "setScreenBrightness",
            "getBatteryInfo",
            "getBatteryInfoSync",
            "getNetworkType",
        )

        private const val SHORT_VIBRATION_MS = 20L
        private const val LONG_VIBRATION_MS = 400L
    }
}
