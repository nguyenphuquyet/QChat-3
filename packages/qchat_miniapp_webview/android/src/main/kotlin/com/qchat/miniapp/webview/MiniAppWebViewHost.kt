package com.qchat.miniapp.webview

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationManager
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.provider.Settings
import android.telephony.TelephonyManager
import android.view.View
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.platform.PlatformView
import org.json.JSONObject
import org.json.JSONTokener

/**
 * One Mini App View WebView.
 *
 * It owns the document, the origin-bound bridge and the lifecycle. The service
 * runtime (QuickJS) is not part of this class: it receives the same bridge
 * events through the Dart channel and sends render payloads back with [send].
 *
 * Nothing here has run on a real device yet. The CI build and the JVM tests are
 * `VERIFIED` for "builds" only; STATUS.md §5.4 stays the device checklist.
 */
internal class MiniAppWebViewHost(
    context: Context,
    messenger: BinaryMessenger,
    viewId: Int,
    args: Any?,
    private val hostAssets: HostAssets,
) : PlatformView {

    private val appContext = context.applicationContext
    private val channel = MethodChannel(messenger, CHANNEL_PREFIX + viewId)
    private val webView = WebView(context)
    private val pageView: View = webView

    private var binding: MiniAppOrigin.Binding? = null
    private var pageCss: String = ""
    private var started = false
    private var disposed = false
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var lastNetworkStatus: String? = null

    /**
     * Errors raised before the Dart side has installed its method-call handler
     * are queued, not dropped. Dart sends `ready` right after it attaches, and
     * the queue is flushed then; a validation failure in `init` therefore still
     * reaches the screen instead of becoming a silent blank view.
     */
    private var dartReady = false
    private val pendingErrors = mutableListOf<Pair<String, String>>()

    init {
        channel.setMethodCallHandler { call, reply -> handleCall(call, reply) }
        // `args` is a constructor parameter, not a property, so it is passed in:
        // a member function cannot see it.
        start(args)
    }

    override fun getView(): View = pageView

    private fun start(args: Any?) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            reportError(
                MiniAppErrorCodes.MINIAPP_WEBVIEW_UNSUPPORTED,
                "The system WebView does not support addWebMessageListener.",
            )
            return
        }

        when (val result = MiniAppViewRequest.parse(appContext, args)) {
            is MiniAppViewRequest.ParseResult.Invalid -> {
                reportError(result.code, result.message)
                return
            }
            is MiniAppViewRequest.ParseResult.Valid -> {
                binding = result.request.binding
                pageCss = result.request.pageCss
                configure(result.request)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Suppress("DEPRECATION")
    private fun configure(request: MiniAppViewRequest) {
        val binding = request.binding
        webView.setBackgroundColor(Color.TRANSPARENT)
        webView.overScrollMode = View.OVER_SCROLL_NEVER
        // The page is the chrome: WeChat never draws a scrollbar over it, and a
        // native one would sit on top of the app's own content while it scrolls.
        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = false
        settings.databaseEnabled = false
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.allowFileAccessFromFileURLs = false
        settings.allowUniversalAccessFromFileURLs = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(false)
        // A Mini App is a fixed canvas: the host chrome never scales with the
        // page. `setSupportZoom(false)` turns off the WebView's pinch handling,
        // and the host document repeats the rule in its viewport and
        // `touch-action` so a page cannot re-enable zoom through its own markup.
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.setGeolocationEnabled(false)
        settings.mediaPlaybackRequiresUserGesture = true
        settings.textZoom = 100

        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false)

        if (WebViewFeature.isFeatureSupported(WebViewFeature.SAFE_BROWSING_ENABLE)) {
            WebSettingsCompat.setSafeBrowsingEnabled(settings, true)
        }
        // ADR 004/006: the Mini App theme is qxColorScheme, never a WebView guess.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK)) {
            WebSettingsCompat.setForceDark(settings, WebSettingsCompat.FORCE_DARK_OFF)
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(settings, false)
        }

        val debuggable = (appContext.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        WebView.setWebContentsDebuggingEnabled(debuggable)

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(MiniAppOrigin.DOMAIN)
            .addPathHandler(
                MiniAppOrigin.HOST_ASSET_PREFIX,
                HostAssetPathHandler(hostAssets),
            )
            .addPathHandler(
                MiniAppOrigin.APP_PATH_PREFIX,
                MiniAppAssetPathHandler(
                    rootDir = request.rootDir,
                    versionPrefix = "${binding.appId}/${binding.version}/",
                    hostPage = { hostPage() },
                ),
            )
            .build()

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                // A Mini App reaches the camera through getUserMedia inside its
                // own document. The app manifest already declares CAMERA, so the
                // capture request is granted here; microphone capture is never
                // handed to page script. A denied grant surfaces to the page as
                // a getUserMedia rejection, never as a fake success.
                val granted = request.resources
                    .filter { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE }
                    .toTypedArray()
                if (granted.isEmpty()) request.deny() else request.grant(granted)
            }
        }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url
                if (isAppUrl(url, binding)) {
                    return assetLoader.shouldInterceptRequest(url) ?: MiniAppResponses.notFound()
                }
                if (url.scheme == "data" || url.scheme == "about" || url.scheme == "blob") {
                    return null
                }
                // No remote document, script, image or fetch may load. The CSP
                // already says so; this is the second, native gate.
                return MiniAppResponses.forbidden()
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean = !isAppUrl(request.url, binding)

            override fun onPageFinished(view: WebView, url: String) {
                if (disposed || started || url != binding.pageUrl) return
                started = true
                injectCssAndStart(binding)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                if (!request.isForMainFrame) return
                reportError(
                    MiniAppErrorCodes.RUNTIME_CRASH,
                    "The view document failed to load: ${error.description}.",
                )
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail,
            ): Boolean {
                reportError(
                    MiniAppErrorCodes.RUNTIME_CRASH,
                    "The WebView render process was lost.",
                )
                return true
            }
        }

        WebViewCompat.addWebMessageListener(
            webView,
            VIEW_BRIDGE_OBJECT,
            setOf(binding.origin),
            object : WebViewCompat.WebMessageListener {
                override fun onPostMessage(
                    view: WebView,
                    message: WebMessageCompat,
                    sourceOrigin: Uri,
                    isMainFrame: Boolean,
                    replyProxy: JavaScriptReplyProxy,
                ) {
                    onPageMessage(view, message, sourceOrigin, isMainFrame)
                }
            },
        )

        webView.loadUrl(binding.pageUrl)
    }

    private fun injectCssAndStart(binding: MiniAppOrigin.Binding) {
        val css = pageCss
        val style = "(function(){" +
            "var s=document.createElement('style');" +
            "s.id='qchat-page-style';" +
            "s.textContent=${JSONObject.quote(css)};" +
            "document.head.appendChild(s);" +
            "})()"
        webView.evaluateJavascript(style, null)

        val startJson = JSONObject()
            .put("appId", binding.appId)
            .put("sessionId", binding.sessionId)
            .put("pageId", binding.pageId)
            .toString()
        // A bare `window.__qchatView.start(...)` answers `null` both when the
        // host bundle did not load and when `start` throws, which is why the
        // first device build only said "did not answer start". The wrapper turns
        // both cases into a code and a message the screen can show.
        val script = "(function(){" +
            "var v=window.__qchatView;" +
            "if(!v||typeof v.start!=='function'){" +
            "return JSON.stringify({ok:false,error:{code:'RUNTIME_CRASH'," +
            "message:'The view bundle is not loaded.'}});}" +
            "try{return v.start(${JSONObject.quote(startJson)});}" +
            "catch(e){return JSON.stringify({ok:false,error:{code:'RUNTIME_CRASH'," +
            "message:'The view start threw: '+((e&&e.message)||String(e))}});}" +
            "})()"
        webView.evaluateJavascript(script) { raw ->
            if (disposed) return@evaluateJavascript
            val result = decodeJsString(raw)
            if (result == null) {
                reportError(MiniAppErrorCodes.RUNTIME_CRASH, "The view did not answer start.")
                return@evaluateJavascript
            }
            val parsed = try {
                JSONObject(result)
            } catch (_: Exception) {
                reportError(MiniAppErrorCodes.RUNTIME_CRASH, "The view answered start with invalid JSON.")
                return@evaluateJavascript
            }
            if (!parsed.optBoolean("ok", false)) {
                val error = parsed.optJSONObject("error")
                reportError(
                    error?.optString("code")?.takeIf { it.isNotEmpty() }
                        ?: MiniAppErrorCodes.RUNTIME_CRASH,
                    error?.optString("message")?.takeIf { it.isNotEmpty() }
                        ?: "The view refused to start.",
                )
            }
        }
    }

    private fun onPageMessage(
        view: WebView,
        message: WebMessageCompat,
        sourceOrigin: Uri,
        isMainFrame: Boolean,
    ) {
        if (disposed) return
        val binding = binding ?: return

        if (!isMainFrame || !MiniAppOrigin.isOrigin(sourceOrigin)) {
            reportError(
                MiniAppErrorCodes.BRIDGE_ORIGIN_REJECTED,
                "The message did not come from the app origin.",
            )
            return
        }
        val current = view.url ?: ""
        if (!current.startsWith(binding.baseUrl)) {
            reportError(
                MiniAppErrorCodes.BRIDGE_ORIGIN_REJECTED,
                "The document is not the installed Mini App page.",
            )
            return
        }

        val data = message.data
        if (data == null) {
            reportError(
                MiniAppErrorCodes.BRIDGE_INVALID_MESSAGE,
                "The bridge message must be a string.",
            )
            return
        }
        if (data.toByteArray(Charsets.UTF_8).size > MAX_BRIDGE_BYTES) {
            reportError(MiniAppErrorCodes.BRIDGE_TOO_LARGE, "The bridge message is too large.")
            return
        }

        val envelope = try {
            JSONObject(data)
        } catch (_: Exception) {
            reportError(MiniAppErrorCodes.BRIDGE_INVALID_MESSAGE, "The bridge message is not JSON.")
            return
        }
        if (envelope.optInt("v", -1) != BRIDGE_VERSION) {
            reportError(
                MiniAppErrorCodes.BRIDGE_INVALID_MESSAGE,
                "The bridge version is not supported.",
            )
            return
        }
        if (envelope.optString("kind") !in BRIDGE_KINDS) {
            reportError(MiniAppErrorCodes.BRIDGE_INVALID_MESSAGE, "The bridge kind is unknown.")
            return
        }
        if (
            envelope.optString("appId") != binding.appId ||
            envelope.optString("sessionId") != binding.sessionId ||
            envelope.optString("pageId") != binding.pageId
        ) {
            reportError(
                MiniAppErrorCodes.BRIDGE_PAGE_MISMATCH,
                "The message is bound to another app, session or page.",
            )
            return
        }

        channel.invokeMethod("onMessage", mapOf("message" to data))
    }

    private fun handleCall(call: MethodCall, reply: MethodChannel.Result) {
        when (call.method) {
            "ready" -> {
                flushErrors()
                startNetworkMonitor()
                reply.success(null)
            }
            "send" -> {
                val message = (call.arguments as? Map<*, *>)?.get("message") as? String
                if (disposed || !started) {
                    reply.error(MiniAppErrorCodes.BRIDGE_PAGE_CLOSED, "The page is closed.", null)
                    return
                }
                if (message == null || message.toByteArray(Charsets.UTF_8).size > MAX_BRIDGE_BYTES) {
                    reply.error(
                        MiniAppErrorCodes.BRIDGE_INVALID_MESSAGE,
                        "The message is missing or too large.",
                        null,
                    )
                    return
                }
                webView.evaluateJavascript(
                    "window.__qchatView.receive(${JSONObject.quote(message)})",
                    null,
                )
                reply.success(null)
            }
            "destroy" -> {
                if (!disposed) {
                    webView.evaluateJavascript("window.__qchatView.destroy()", null)
                    started = false
                }
                reply.success(null)
            }
            "userAgent" -> {
                // The renderer is this WebView, so its configured user agent is
                // the real answer to wx.getRendererUserAgent. A torn-down view,
                // or a platform that cannot report one, answers null so the
                // runtime fails with API_UNSUPPORTED instead of a made-up UA.
                val agent = if (disposed) {
                    null
                } else {
                    try {
                        webView.settings.userAgentString
                    } catch (_: Exception) {
                        null
                    }
                }
                reply.success(agent?.takeIf { it.isNotBlank() })
            }
            "openAppAuthorizeSetting" -> {
                // The QChat app's own authorization page is the Android app
                // details screen; there is no WeChat-specific page to mirror.
                val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                    .setData(Uri.fromParts("package", webView.context.packageName, null))
                reply.success(openSystemIntent(intent))
            }
            "openSystemBluetoothSetting" -> {
                reply.success(openSystemIntent(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)))
            }
            "makePhoneCall" -> {
                // ACTION_DIAL only prefills the dialer; it never places the call,
                // so no CALL_PHONE permission is needed and the user stays in
                // control, exactly like WeChat's dialer.
                val number = (call.arguments as? Map<*, *>)?.get("phoneNumber") as? String
                if (number.isNullOrBlank()) {
                    reply.success(false)
                } else {
                    reply.success(
                        openSystemIntent(Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(number))))
                    )
                }
            }
            "sendSms" -> {
                val args = call.arguments as? Map<*, *>
                val number = args?.get("phoneNumber") as? String
                val content = args?.get("content") as? String
                if (number.isNullOrBlank()) {
                    reply.success(false)
                } else {
                    val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(number)))
                    if (!content.isNullOrEmpty()) intent.putExtra("sms_body", content)
                    reply.success(openSystemIntent(intent))
                }
            }
            "batteryInfo" -> {
                reply.success(readBatteryInfo())
            }
            "networkType" -> {
                reply.success(readNetworkType())
            }
            "appAuthorizeSetting" -> {
                reply.success(readAppAuthorizeSetting())
            }
            "systemSetting" -> {
                reply.success(readSystemSetting())
            }
            "setKeepScreenOn" -> {
                val enabled = (call.arguments as? Map<*, *>)?.get("keepScreenOn") as? Boolean
                reply.success(if (enabled == null) false else setKeepScreenOn(enabled))
            }
            "getScreenBrightness" -> {
                reply.success(readScreenBrightness())
            }
            "setScreenBrightness" -> {
                val value = (call.arguments as? Map<*, *>)?.get("value") as? Number
                reply.success(if (value == null) false else writeScreenBrightness(value.toDouble()))
            }
            else -> reply.notImplemented()
        }
    }

    /// Starts a settings screen and reports whether Android accepted it.
    ///
    /// The WebView's context is not an Activity, so the intent needs
    /// FLAG_ACTIVITY_NEW_TASK; a device without the target screen (or a missing
    /// activity) answers false so the runtime fails instead of claiming success.
    private fun openSystemIntent(intent: Intent): Boolean {
        if (disposed) return false
        return try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            webView.context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    /// Reads the sticky battery broadcast Android keeps for the current level.
    ///
    /// A device that reports no scale or level returns null, so the runtime
    /// fails the call instead of inventing a number.
    private fun readBatteryInfo(): Map<String, Any>? {
        if (disposed) return null
        return try {
            val intent = webView.context.registerReceiver(
                null,
                IntentFilter(Intent.ACTION_BATTERY_CHANGED)
            ) ?: return null
            val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
            val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
            if (level < 0 || scale <= 0) return null
            val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
            mapOf(
                "level" to ((level * 100) / scale).coerceIn(0, 100),
                "isCharging" to (
                    status == BatteryManager.BATTERY_STATUS_CHARGING ||
                        status == BatteryManager.BATTERY_STATUS_FULL
                    )
            )
        } catch (_: Exception) {
            null
        }
    }

    /// Reads the app's runtime permission state for `wx.getAppAuthorizeSetting`.
    ///
    /// Android knows three states per permission: granted, asked-and-denied, and
    /// never-asked. `shouldShowRequestPermissionRationale` is the only signal
    /// that separates "denied" from "not determined", and after a permanent
    /// denial it reports false again, so such a permission is reported as
    /// `not determined` rather than invented as denied. A torn-down view returns
    /// null so the runtime fails the call instead of guessing.
    private fun readAppAuthorizeSetting(): Map<String, Any>? {
        if (disposed) return null
        val context = webView.context
        fun granted(permission: String): Boolean = try {
            context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
        } catch (_: Exception) {
            false
        }
        fun state(permission: String): String {
            if (granted(permission)) return "authorized"
            val rationale = try {
                activity()?.shouldShowRequestPermissionRationale(permission) == true
            } catch (_: Exception) {
                false
            }
            return if (rationale) "denied" else "not determined"
        }
        return try {
            val albumPermission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                Manifest.permission.READ_MEDIA_IMAGES
            } else {
                Manifest.permission.READ_EXTERNAL_STORAGE
            }
            val bluetoothPermission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Manifest.permission.BLUETOOTH_CONNECT
            } else {
                Manifest.permission.BLUETOOTH
            }
            val fine = granted(Manifest.permission.ACCESS_FINE_LOCATION)
            val coarse = fine || granted(Manifest.permission.ACCESS_COARSE_LOCATION)
            val notificationAuthorized = try {
                val manager = context.getSystemService(Context.NOTIFICATION_SERVICE)
                    as? NotificationManager
                if (manager != null && manager.areNotificationsEnabled()) {
                    "authorized"
                } else {
                    "denied"
                }
            } catch (_: Exception) {
                "not determined"
            }
            mapOf(
                "albumAuthorized" to state(albumPermission),
                "bluetoothAuthorized" to state(bluetoothPermission),
                "cameraAuthorized" to state(Manifest.permission.CAMERA),
                "locationAuthorized" to if (coarse) {
                    "authorized"
                } else {
                    state(Manifest.permission.ACCESS_COARSE_LOCATION)
                },
                "microphoneAuthorized" to state(Manifest.permission.RECORD_AUDIO),
                "notificationAuthorized" to notificationAuthorized,
                "locationReducedAccuracy" to (coarse && !fine),
                "locationAccuracy" to if (coarse && !fine) "reduced" else "full",
            )
        } catch (_: Exception) {
            null
        }
    }

    /// Reads the device switches for `wx.getSystemSetting`.
    ///
    /// A switch Android refuses to expose (a missing normal permission, or a
    /// runtime grant for Bluetooth on API 31+) is left out instead of guessed.
    /// The orientation comes from the current configuration, so it matches the
    /// window the Mini App is drawn in.
    @Suppress("DEPRECATION")
    private fun readSystemSetting(): Map<String, Any>? {
        if (disposed) return null
        val context = webView.context
        val setting = mutableMapOf<String, Any>()
        try {
            val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE)
                as? WifiManager
            if (wifi != null) setting["wifiEnabled"] = wifi.isWifiEnabled
        } catch (_: Exception) {
            // ACCESS_WIFI_STATE refused: report nothing about Wi-Fi.
        }
        try {
            val bluetooth = context.getSystemService(Context.BLUETOOTH_SERVICE)
                as? BluetoothManager
            val adapter = bluetooth?.adapter
            if (adapter != null) setting["bluetoothEnabled"] = adapter.isEnabled
        } catch (_: Exception) {
            // BLUETOOTH_CONNECT not granted: report nothing about Bluetooth.
        }
        try {
            val location = context.getSystemService(Context.LOCATION_SERVICE)
                as? LocationManager
            if (location != null) {
                val enabled = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    location.isLocationEnabled
                } else {
                    location.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                        location.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
                }
                setting["locationEnabled"] = enabled
            }
        } catch (_: Exception) {
            // The platform refused the location read: report nothing about it.
        }
        setting["deviceOrientation"] =
            if (context.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) {
                "landscape"
            } else {
                "portrait"
            }
        return if (setting.isEmpty()) null else setting
    }

    /// Reads the active connection type for `wx.getNetworkType`.
    ///
    /// Android exposes the transport (Wi-Fi, cellular, Ethernet) directly; the
    /// cellular generation comes from the telephony service. A device that
    /// denies the telephony read still answers `unknown`, never a made-up
    /// generation, and a torn-down view answers null.
    private fun readNetworkType(): String? {
        if (disposed) return null
        return try {
            val manager = webView.context.getSystemService(Context.CONNECTIVITY_SERVICE)
                as? ConnectivityManager ?: return null
            val network = manager.activeNetwork ?: return "none"
            val capabilities = manager.getNetworkCapabilities(network) ?: return "none"
            when {
                capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
                capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
                capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ->
                    cellularGeneration()
                else -> "unknown"
            }
        } catch (_: Exception) {
            null
        }
    }

    /// Maps the current cellular radio technology to WeChat's generation names.
    private fun cellularGeneration(): String {
        return try {
            val telephony = webView.context.getSystemService(Context.TELEPHONY_SERVICE)
                as? TelephonyManager ?: return "unknown"
            when (telephony.dataNetworkType) {
                TelephonyManager.NETWORK_TYPE_GPRS,
                TelephonyManager.NETWORK_TYPE_EDGE,
                TelephonyManager.NETWORK_TYPE_CDMA,
                TelephonyManager.NETWORK_TYPE_1xRTT,
                TelephonyManager.NETWORK_TYPE_IDEN,
                TelephonyManager.NETWORK_TYPE_GSM -> "2g"
                TelephonyManager.NETWORK_TYPE_UMTS,
                TelephonyManager.NETWORK_TYPE_EVDO_0,
                TelephonyManager.NETWORK_TYPE_EVDO_A,
                TelephonyManager.NETWORK_TYPE_HSDPA,
                TelephonyManager.NETWORK_TYPE_HSUPA,
                TelephonyManager.NETWORK_TYPE_HSPA,
                TelephonyManager.NETWORK_TYPE_EVDO_B,
                TelephonyManager.NETWORK_TYPE_EHRPD,
                TelephonyManager.NETWORK_TYPE_HSPAP -> "3g"
                TelephonyManager.NETWORK_TYPE_LTE -> "4g"
                TelephonyManager.NETWORK_TYPE_NR -> "5g"
                else -> "unknown"
            }
        } catch (_: Exception) {
            "unknown"
        }
    }

    /// Starts the connectivity monitor that feeds `wx.onNetworkStatusChange`.
    ///
    /// The callback is registered once the Dart handler is installed (`ready`),
    /// so a change raised while the view was being created is not delivered to a
    /// channel nobody is listening on yet. A duplicate snapshot is dropped.
    private fun startNetworkMonitor() {
        if (disposed || networkCallback != null) return
        val manager = webView.context.getSystemService(Context.CONNECTIVITY_SERVICE)
            as? ConnectivityManager ?: return
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                publishNetworkStatus()
            }

            override fun onLost(network: Network) {
                publishNetworkStatus()
            }

            override fun onCapabilitiesChanged(
                network: Network,
                capabilities: NetworkCapabilities,
            ) {
                publishNetworkStatus()
            }
        }
        try {
            manager.registerNetworkCallback(NetworkRequest.Builder().build(), callback)
            lastNetworkStatus = null
            networkCallback = callback
        } catch (_: Exception) {
            networkCallback = null
        }
    }

    private fun stopNetworkMonitor() {
        val callback = networkCallback ?: return
        networkCallback = null
        try {
            val manager = webView.context.getSystemService(Context.CONNECTIVITY_SERVICE)
                as? ConnectivityManager
            manager?.unregisterNetworkCallback(callback)
        } catch (_: Exception) {
            // The system may already have dropped the callback.
        }
    }

    private fun publishNetworkStatus() {
        if (disposed || !started) return
        val networkType = readNetworkType() ?: return
        val status = (networkType != "none").toString() + "|" + networkType
        if (status == lastNetworkStatus) return
        lastNetworkStatus = status
        channel.invokeMethod(
            "onNetworkStatusChange",
            mapOf(
                "isConnected" to (networkType != "none"),
                "networkType" to networkType,
            ),
        )
    }

    /// Keeps the display awake for the page that asked for it.
    private fun setKeepScreenOn(enabled: Boolean): Boolean {
        if (disposed) return false
        return try {
            webView.keepScreenOn = enabled
            true
        } catch (_: Exception) {
            false
        }
    }

    /// Reads the app window brightness, falling back to the system level.
    ///
    /// A window that has no override reports -1; the system setting is then
    /// converted from 0-255. A device that exposes neither returns null so the
    /// runtime fails the call instead of inventing a value.
    private fun readScreenBrightness(): Double? {
        if (disposed) return null
        return try {
            val windowBrightness = activity()?.window?.attributes?.screenBrightness ?: -1f
            val value = if (windowBrightness >= 0f) {
                windowBrightness.toDouble()
            } else {
                Settings.System.getInt(
                    webView.context.contentResolver,
                    Settings.System.SCREEN_BRIGHTNESS,
                    -1
                ) / 255.0
            }
            if (value < 0.0 || value > 1.0) null else value
        } catch (_: Exception) {
            null
        }
    }

    /// Sets the app window brightness without the WRITE_SETTINGS permission.
    ///
    /// WeChat changes its own window, not the system level, so the user's
    /// global brightness is left alone. A context without an Activity cannot
    /// own a window and answers false.
    private fun writeScreenBrightness(value: Double): Boolean {
        if (disposed) return false
        val window = activity()?.window ?: return false
        return try {
            val attributes = window.attributes
            attributes.screenBrightness = value.toFloat().coerceIn(0f, 1f)
            window.attributes = attributes
            true
        } catch (_: Exception) {
            false
        }
    }

    /// The Activity that owns the window, walking Flutter's context wrappers.
    private fun activity(): Activity? {
        var context = webView.context
        while (context is ContextWrapper) {
            if (context is Activity) return context
            context = context.baseContext
        }
        return null
    }

    private fun reportError(code: String, message: String) {
        if (disposed) return
        if (!dartReady) {
            pendingErrors.add(code to message)
            return
        }
        channel.invokeMethod("onError", mapOf("code" to code, "message" to message))
    }

    private fun flushErrors() {
        dartReady = true
        if (pendingErrors.isEmpty()) return
        val errors = pendingErrors.toList()
        pendingErrors.clear()
        for ((code, message) in errors) {
            channel.invokeMethod("onError", mapOf("code" to code, "message" to message))
        }
    }

    override fun dispose() {
        if (disposed) return
        disposed = true
        channel.setMethodCallHandler(null)
        stopNetworkMonitor()
        try {
            webView.stopLoading()
        } catch (_: Exception) {
            // The render process may already be gone; teardown still continues.
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            try {
                WebViewCompat.removeWebMessageListener(webView, VIEW_BRIDGE_OBJECT)
            } catch (_: Exception) {
                // Nothing is left to remove when the WebView is already dead.
            }
        }
        try {
            webView.loadUrl("about:blank")
            webView.webChromeClient = null
            webView.webViewClient = WebViewClient()
            webView.removeAllViews()
        } catch (_: Exception) {
            // Same as above: dispose must never throw into Flutter.
        }
        webView.destroy()
    }

    private fun isAppUrl(url: Uri, binding: MiniAppOrigin.Binding): Boolean {
        if (url.scheme != MiniAppOrigin.SCHEME || url.host != MiniAppOrigin.DOMAIN) return false
        val path = url.path ?: return false
        return path.startsWith(binding.basePath) || path.startsWith(MiniAppOrigin.HOST_ASSET_PREFIX)
    }

    private fun hostPage(): String = """
        <!doctype html>
        <html lang="en">
        <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
        <style>html,body{touch-action:pan-x pan-y;scrollbar-width:none}html::-webkit-scrollbar,body::-webkit-scrollbar{width:0;height:0;display:none}</style>
        <title>QChat Mini App</title>
        <script src="${MiniAppOrigin.HOST_ASSET_PREFIX}qchat-components.js"></script>
        <script src="${MiniAppOrigin.HOST_ASSET_PREFIX}qchat-view.js"></script>
        </head>
        <body><div id="qchat-root"></div></body>
        </html>
    """.trimIndent()

    private fun decodeJsString(raw: String?): String? {
        if (raw == null || raw == "null") return null
        return try {
            JSONTokener(raw).nextValue() as? String
        } catch (_: Exception) {
            null
        }
    }

    companion object {
        const val CHANNEL_PREFIX = "qchat/miniapp/"
        const val VIEW_BRIDGE_OBJECT = "qchatViewBridge"
        const val VIEW_TYPE = "qchat/miniapp/webview"
        const val BRIDGE_VERSION = 1
        const val MAX_BRIDGE_BYTES = 1024 * 1024
        private val BRIDGE_KINDS = setOf("request", "response", "event", "cancel")
    }
}
