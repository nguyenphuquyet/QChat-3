package com.qchat.miniapp.wechat

import android.annotation.SuppressLint
import android.app.Activity
import android.location.Address
import android.location.Geocoder
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The full-screen activity that hosts the `chooseLocation` picker.
 *
 * It loads the host-owned Tencent map page in a WebView of its own, so the map
 * never competes with the Mini Program's page for the same view. The page talks
 * back through the `qchatLocationPicker` JavaScript interface; reverse geocoding
 * and the search list run on a worker thread through the platform `Geocoder`,
 * and the locate button calls the bridge's real `getLocation`.
 *
 * The activity is declared in this library's manifest with an opaque light
 * theme and `adjustResize`, so the search field stays visible while the keyboard
 * is open.
 */
class WechatLocationPickerActivity : Activity() {
    companion object {
        const val EXTRA_REQUEST_ID = "qchat.locationPicker.requestId"

        /**
         * A page origin of its own, separate from the Mini Program's view. The
         * Tencent SDK only needs an https origin; it is never fetched.
         */
        private const val BASE_URL =
            "https://appassets.androidplatform.net/wechat-host/location-picker.html"
    }

    private var request: WechatLocationPicker.Request? = null
    private var callback: ((JSONObject) -> Unit)? = null
    private var webView: WebView? = null
    private val answered = AtomicBoolean(false)
    private val worker = Executors.newSingleThreadExecutor()
    private val geocoder: Geocoder by lazy { Geocoder(this, Locale.getDefault()) }

    @SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val id = intent.getStringExtra(EXTRA_REQUEST_ID) ?: return finishNow()
        val taken = WechatLocationPicker.take(id) ?: return finishNow()
        request = taken.first
        callback = taken.second
        // The manifest freezes the activity across rotation, so a non-null
        // state only means the process was recreated with a dead WebView.
        if (savedInstanceState != null) return cancelNow()

        val view = WebView(this)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.allowFileAccess = false
        view.settings.allowContentAccess = false
        view.settings.javaScriptCanOpenWindowsAutomatically = false
        view.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String) {
                sendInit(view)
            }
        }
        view.addJavascriptInterface(Bridge(), "qchatLocationPicker")
        webView = view
        setContentView(view)
        val html = WechatLocationPicker.html(
            WechatLocationPicker.labels(Locale.getDefault()),
        )
        view.loadDataWithBaseURL(BASE_URL, html, "text/html", "utf-8", null)
    }

    override fun onDestroy() {
        worker.shutdownNow()
        // If the activity dies before the user answers, resolve the pending call
        // instead of leaving the Mini Program's callback open forever.
        if (answered.compareAndSet(false, true)) {
            callback?.invoke(WechatLocationPicker.cancel(request?.api ?: "chooseLocation"))
        }
        callback = null
        request = null
        webView?.let { view ->
            view.removeJavascriptInterface("qchatLocationPicker")
            view.destroy()
        }
        webView = null
        super.onDestroy()
    }

    @Deprecated("The picker is a full-screen activity; back always cancels.")
    override fun onBackPressed() {
        cancelNow()
    }

    // ---- page messages -------------------------------------------------------

    private inner class Bridge {
        @JavascriptInterface
        fun post(raw: String) {
            val message = WechatJson.parseObject(raw) ?: return
            runOnUiThread { handle(message) }
        }
    }

    private fun handle(message: JSONObject) {
        if (answered.get() || isFinishing || isDestroyed) return
        when (message.optString("type")) {
            "ready" -> webView?.let(::sendInit)
            "geocode" -> geocode(message)
            "search" -> search(message)
            "locate" -> locate()
            "confirm" -> confirm(message)
            "cancel" -> cancelNow()
        }
    }

    private fun sendInit(view: WebView) {
        val data = JSONObject()
        request?.latitude?.let { data.put("latitude", it) }
        request?.longitude?.let { data.put("longitude", it) }
        if (request?.autoLocate == true) data.put("locate", true)
        evaluate(
            view,
            "window.__qchatPicker && window.__qchatPicker.init(" +
                WechatJson.scriptJson(data) + ");",
        )
    }

    // ---- reverse geocode -----------------------------------------------------

    private fun geocode(message: JSONObject) {
        val id = message.optInt("id")
        val latitude = message.optDouble("latitude")
        val longitude = message.optDouble("longitude")
        if (!latitude.isFinite() || !longitude.isFinite()) return
        submit {
            val place = reverse(latitude, longitude)
            runOnUiThread {
                if (answered.get() || isFinishing || isDestroyed) return@runOnUiThread
                val payload = JSONObject()
                    .put("latitude", latitude)
                    .put("longitude", longitude)
                    .put("name", place?.first ?: "")
                    .put("address", place?.second ?: "")
                evaluate(
                    webView,
                    "window.__qchatPicker && window.__qchatPicker.geocodeResult(" +
                        id + "," + WechatJson.scriptJson(payload) + ");",
                )
            }
        }
    }

    private fun reverse(latitude: Double, longitude: Double): Pair<String, String>? {
        val addresses = try {
            @Suppress("DEPRECATION")
            geocoder.getFromLocation(latitude, longitude, 1)
        } catch (_: Exception) {
            null
        }
        val address = addresses?.firstOrNull() ?: return null
        return name(address) to lines(address)
    }

    // ---- search --------------------------------------------------------------

    private fun search(message: JSONObject) {
        val id = message.optInt("id")
        val keyword = message.optString("keyword").trim()
        if (keyword.isEmpty()) return
        val latitude = message.optDouble("latitude")
        val longitude = message.optDouble("longitude")
        submit {
            val list = JSONArray()
            val addresses = try {
                if (latitude.isFinite() && longitude.isFinite()) {
                    // Bias the list around the current map centre so a local
                    // name finds the nearby place, like WeChat's picker.
                    @Suppress("DEPRECATION")
                    geocoder.getFromLocationName(
                        keyword,
                        10,
                        latitude - 0.5,
                        longitude - 0.5,
                        latitude + 0.5,
                        longitude + 0.5,
                    )
                } else {
                    @Suppress("DEPRECATION")
                    geocoder.getFromLocationName(keyword, 10)
                }
            } catch (_: Exception) {
                null
            }
            addresses?.forEach { address ->
                list.put(
                    JSONObject()
                        .put("name", name(address))
                        .put("address", lines(address))
                        .put("latitude", address.latitude)
                        .put("longitude", address.longitude),
                )
            }
            runOnUiThread {
                if (answered.get() || isFinishing || isDestroyed) return@runOnUiThread
                evaluate(
                    webView,
                    "window.__qchatPicker && window.__qchatPicker.searchResult(" +
                        id + "," + list + ");",
                )
            }
        }
    }

    // ---- locate / confirm / cancel -------------------------------------------

    private fun locate() {
        val picker = request ?: return
        picker.locate { result ->
            runOnUiThread {
                if (answered.get() || isFinishing || isDestroyed) return@runOnUiThread
                val payload = JSONObject()
                val latitude = result.optDouble("latitude")
                val longitude = result.optDouble("longitude")
                if (latitude.isFinite() && longitude.isFinite()) {
                    payload.put("latitude", latitude).put("longitude", longitude)
                }
                // A refusal, a timeout or location services being off all read
                // as the page's own "could not get location" toast: WeChat does
                // not put the raw `errMsg` on screen either.
                evaluate(
                    webView,
                    "window.__qchatPicker && window.__qchatPicker.locateResult(" +
                        WechatJson.scriptJson(payload) + ");",
                )
            }
        }
    }

    private fun confirm(message: JSONObject) {
        val latitude = message.optDouble("latitude")
        val longitude = message.optDouble("longitude")
        if (!latitude.isFinite() || !longitude.isFinite()) return
        val name = message.optString("name").ifEmpty { "Map location" }
        val address = message.optString("address")
        finishWith(WechatLocationPicker.success(latitude, longitude, name, address))
    }

    private fun cancelNow() {
        finishWith(WechatLocationPicker.cancel(request?.api ?: "chooseLocation"))
    }

    private fun finishNow() {
        if (!isFinishing) finish()
    }

    private fun finishWith(result: JSONObject) {
        if (!answered.compareAndSet(false, true)) return
        val deliver = callback
        callback = null
        request = null
        deliver?.invoke(result)
        if (!isFinishing) finish()
    }

    private fun evaluate(view: WebView?, script: String) {
        if (view == null || isFinishing || isDestroyed) return
        view.evaluateJavascript(script, null)
    }

    /**
     * Queue Geocoder work. The executor is shut down in `onDestroy`; a message
     * that was already crossing the JavaScript bridge can still arrive right
     * after it, and a rejected task must not crash the activity.
     */
    private fun submit(task: () -> Unit) {
        try {
            worker.execute { task() }
        } catch (_: java.util.concurrent.RejectedExecutionException) {
            // The picker is going away; its pending call is already answered.
        }
    }

    // ---- address helpers -----------------------------------------------------

    private fun name(address: Address): String {
        val feature = if (android.os.Build.VERSION.SDK_INT >= 29) {
            address.featureName
        } else {
            null
        }
        return listOfNotNull(
            feature?.takeIf { it.isNotBlank() },
            address.thoroughfare?.takeIf { it.isNotBlank() },
            address.locality?.takeIf { it.isNotBlank() },
            address.subAdminArea?.takeIf { it.isNotBlank() },
        ).firstOrNull() ?: address.getAddressLine(0).orEmpty()
    }

    private fun lines(address: Address): String {
        val count = address.maxAddressLineIndex
        if (count >= 0) {
            return (0..count)
                .mapNotNull { address.getAddressLine(it)?.takeIf(String::isNotBlank) }
                .joinToString(", ")
        }
        return address.getAddressLine(0).orEmpty()
    }
}
