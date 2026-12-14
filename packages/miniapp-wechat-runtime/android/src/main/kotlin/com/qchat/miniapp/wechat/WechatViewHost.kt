package com.qchat.miniapp.wechat

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.view.animation.AccelerateInterpolator
import android.view.animation.DecelerateInterpolator
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayInputStream

/**
 * One visible page WebView (`webviewId >= 1`).
 *
 * The host supplies what WeChat's page-frame webview supplies:
 *
 * - `window.useGlobalJSBridge = true` and a `WeixinJSBridge` object;
 * - `__webviewId__`, `__pageFrameStartTime__`, `__wxAppCode__`, `__wxConfig`;
 * - the compiled WXML/WXSS before `WAWebview.js`;
 * - the page-init snippet (`<route>.wxss()` → `$gwx` → `generateFuncReady`).
 *
 * It never renders components itself: `WAWebview.js` builds the tree from the
 * service's `COMPONENT_DEF` / `vdSync` stream.
 *
 * The page runs the base library's **web** component set: `__wxConfig.platform`
 * is `"devtools"` while `system.platform` stays the real device platform. That
 * is what the official runtime's own web/IDE target uses, and it is the only
 * mode where every component is a real browser implementation instead of a
 * native `<embed>` placeholder:
 *
 * - `<input>` / `<textarea>` are real DOM controls, so the operating system's
 *   keyboard, IME, selection handles and autofill work;
 * - `<camera>` is a `<video>` fed by `getUserMedia` and `takePhoto` is a canvas
 *   capture;
 * - `<video>`, `<canvas>` and the rest stay in the document.
 *
 * Every view→service publish is stamped with this webview id, and all inbound
 * publishes are buffered until the base library's `jsbridge:SYNC` has been
 * answered with `jsbridge:ACK`. Deliveries that arrive before `onPageFinished`
 * wait here: evaluating them against the loading document would lose the first
 * `COMPONENT_DEF` / `appDataChange` and leave the page blank.
 */
internal class WechatViewHost(
    private val context: Context,
    private val bundle: WechatBundle,
    private val assets: WechatRuntimeAssets,
    val webviewId: Int,
    private val route: String,
    private val firstPage: Boolean,
    private val listener: Listener,
    private val permissions: WechatPermissionHandler? = null,
) {
    interface Listener {
        fun onCreated(webviewId: Int, view: WebView)
        fun onReady(webviewId: Int)

        /**
         * The page rendered its first frame of real content (not just its
         * background). The bridge clears the host loading it raised for this
         * page when this arrives.
         */
        fun onPainted(webviewId: Int)
        fun onInvoke(webviewId: Int, api: String, argsJson: String, callbackId: String)
        fun onPublish(webviewId: Int, event: String, payload: Any?, webviewIds: List<Int>)

        fun onLog(line: String)
        fun onError(code: String, message: String)
    }

    private val main = Handler(Looper.getMainLooper())
    private var webView: WebView? = null
    private var container: ViewGroup? = null
    private var started = false
    private var pageReady = false
    private val pendingDeliveries = mutableListOf<Pair<String, Any?>>()
    private var readyNotified = false
    private var disposed = false
    private var paintProbeStarted = false
    private var painted = false

    fun boot() {
        if (disposed) return
        runOnMain {
            if (disposed || started) return@runOnMain
            started = true
            bootOnMain()
        }
    }

    fun attach(parent: ViewGroup) {
        container = parent
        runOnMain {
            val view = webView ?: return@runOnMain
            if (view.parent == null) parent.addView(view)
        }
    }

    fun detach() {
        runOnMain {
            val view = webView ?: return@runOnMain
            (view.parent as? ViewGroup)?.removeView(view)
        }
    }

    /**
     * Repaint the colour behind this page (`wx.setBackgroundColor`).
     *
     * WeChat paints the window background with it: the page's own content
     * covers it, but a bounce or a page transition reveals it, which is what
     * keeps a light/dark switch from flashing the previous theme.
     */
    fun setWindowBackground(color: Int) {
        runOnMain {
            val view = webView ?: return@runOnMain
            view.setBackgroundColor(color)
        }
    }

    /**
     * Keep this page's last frame on screen under the host loading while its
     * successor loads: it stays visible, stops taking touches, and sits above
     * the view that replaced it. The bridge parks or disposes it once the new
     * page paints.
     */
    fun hold(parent: ViewGroup) {
        runOnMain {
            val view = webView ?: return@runOnMain
            if (view.parent == null) parent.addView(view)
            view.animate().cancel()
            view.translationX = 0f
            view.setOnTouchListener { _, _ -> true }
            parent.bringChildToFront(view)
        }
    }

    /** Slide this page in from the right edge, the way a push does. */
    fun slideIn(durationMs: Long = 300L) {
        runOnMain {
            val view = webView ?: return@runOnMain
            view.animate().cancel()
            view.visibility = android.view.View.VISIBLE
            view.alpha = 1f
            view.translationX = pageWidth(view)
            view.animate()
                .translationX(0f)
                .setDuration(durationMs)
                .setInterpolator(DecelerateInterpolator(1.4f))
                .start()
        }
    }

    /**
     * Step this page to the left while the page above slides in. iOS pushes
     * both pages; this is the same parallax, so the pair reads as one motion.
     */
    fun parallax(durationMs: Long = 300L) {
        runOnMain {
            val view = webView ?: return@runOnMain
            view.animate().cancel()
            view.animate()
                .translationX(-pageWidth(view) * 0.3f)
                .setDuration(durationMs)
                .setInterpolator(DecelerateInterpolator(1.4f))
                .start()
        }
    }

    /**
     * Come back from the left while the page above slides out (a pop). The push
     * left this page at -30%; it returns to rest in step with the leaving page.
     */
    fun slideBack(durationMs: Long = 300L) {
        runOnMain {
            val view = webView ?: return@runOnMain
            view.animate().cancel()
            view.translationX = -pageWidth(view) * 0.3f
            view.animate()
                .translationX(0f)
                .setDuration(durationMs)
                .setInterpolator(DecelerateInterpolator(1.4f))
                .start()
        }
    }

    /**
     * Slide this page out to the right (a pop) and run [completion] once it is
     * gone. The page underneath returns from the left in step with it, so the
     * pair reads as the pushed page leaving.
     */
    fun slideOut(durationMs: Long = 300L, completion: () -> Unit) {
        runOnMain {
            val view = webView
            if (view == null) {
                completion()
                return@runOnMain
            }
            view.animate().cancel()
            view.translationX = 0f
            view.animate()
                .translationX(pageWidth(view))
                .setDuration(durationMs)
                .setInterpolator(AccelerateInterpolator(1.4f))
                .withEndAction { completion() }
                .start()
        }
    }

    /** Put this page above the others while it animates out. */
    fun raise(parent: ViewGroup) {
        runOnMain {
            val view = webView ?: return@runOnMain
            parent.bringChildToFront(view)
        }
    }

    /** Main thread only. Move the page with the finger, without animating. */
    fun dragTo(translationX: Float) {
        runOnMain {
            val view = webView ?: return@runOnMain
            view.animate().cancel()
            view.translationX = translationX
        }
    }

    /**
     * Main thread only. Finish a drag from wherever the finger left the page:
     * [completion] runs at the end, and a page with no WebView completes at
     * once.
     */
    fun settleTo(
        translationX: Float,
        durationMs: Long,
        completion: (() -> Unit)? = null,
    ) {
        runOnMain {
            val view = webView
            if (view == null) {
                completion?.invoke()
                return@runOnMain
            }
            view.animate().cancel()
            val animator = view.animate()
                .translationX(translationX)
                .setDuration(durationMs)
                .setInterpolator(DecelerateInterpolator(1.4f))
            if (completion != null) animator.withEndAction { completion() }
            animator.start()
        }
    }

    private fun pageWidth(view: WebView): Float =
        view.resources.displayMetrics.widthPixels.toFloat()

    /**
     * Bring a cached tab page back: restore its last frame, let it take touches
     * again, and put it above the other tab views. Its document, DOM and scroll
     * position were never torn down.
     */
    fun show(parent: ViewGroup?) {
        runOnMain {
            val view = webView ?: return@runOnMain
            view.animate().cancel()
            view.translationX = 0f
            view.visibility = android.view.View.VISIBLE
            view.alpha = 1f
            view.setOnTouchListener(null)
            if (parent != null && view.parent === parent) {
                parent.bringChildToFront(view)
            }
        }
    }

    /**
     * Park a cached tab page without destroying it. An invisible WebView keeps
     * its DOM and JS state for the next `switchTab`.
     */
    fun hide() {
        runOnMain {
            val view = webView ?: return@runOnMain
            view.setOnTouchListener { _, _ -> true }
            view.alpha = 0f
            view.visibility = android.view.View.INVISIBLE
        }
    }

    @SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface")
    private fun bootOnMain() {
        val view = WebView(context)
        // WeChat paints `window.backgroundColor` behind the page from the first
        // frame. A WebView defaults to white, which showed as a full-screen
        // white flash while a freshly created `switchTab`/`navigateTo` page
        // loaded (and on launch, before the entry page rendered).
        view.setBackgroundColor(pageColor(bundle.pageBackground))
        val settings = view.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = false
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.allowFileAccessFromFileURLs = false
        settings.allowUniversalAccessFromFileURLs = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(false)
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        // `<camera>` is a real `<video>` playing a `getUserMedia` stream, and
        // `<video>` itself must be able to start from `autoplay` or from a
        // scripted `play()`. The default user-gesture gate left the preview
        // black because the play happened after the tap had been consumed.
        settings.mediaPlaybackRequiresUserGesture = false
        settings.textZoom = 100
        settings.safeBrowsingEnabled = true
        view.isHorizontalScrollBarEnabled = false
        view.isVerticalScrollBarEnabled = false

        val rootAssets = WechatBundlePathHandler(
            rootDir = bundle.rootDir,
            versionPrefix = null,
        )
        val loader = WebViewAssetLoader.Builder()
            .setDomain(WechatRuntimeAssets.DOMAIN)
            .addPathHandler(
                WechatRuntimeAssets.RUNTIME_PREFIX,
                WechatRuntimePathHandler(assets),
            )
            .addPathHandler(
                WechatRuntimeAssets.APP_PREFIX,
                WechatBundlePathHandler(
                    rootDir = bundle.rootDir,
                    versionPrefix = "${bundle.appId}/${bundle.version}/",
                ),
            )
            .addPathHandler(
                WechatRuntimeAssets.TEMP_PREFIX,
                WechatSandboxPathHandler(WechatRuntimeAssets.tempDir(context)),
            )
            .addPathHandler(
                WechatRuntimeAssets.USER_PREFIX,
                WechatSandboxPathHandler(
                    WechatFileSystem.userDirectory(context, bundle.appId),
                ),
            )
            .addPathHandler(
                WechatRuntimeAssets.HOST_PREFIX,
                WechatHostPageHandler { name ->
                    if (name == VIEW_PAGE) viewHtml() else null
                },
            )
            .build()

        view.addJavascriptInterface(NativeViewBridge(), VIEW_BRIDGE)
        view.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                if (!disposed) {
                    listener.onLog(
                        "view[$webviewId]: " + message.message() +
                            " (" + message.sourceId() + ":" + message.lineNumber() + ")",
                    )
                }
                return true
            }

            /**
             * `getUserMedia` from the page's `<camera>` / camera context.
             *
             * The permission dialog is the embedder's: WeChat shows an
             * allow/deny sheet for the Mini Program before the system prompt.
             * Every requested resource is resolved before the request is
             * granted, because a partial grant would leave the camera stream
             * silent on the audio track.
             */
            override fun onPermissionRequest(request: PermissionRequest) {
                val picture = request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                val sound = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                if (!picture && !sound) {
                    request.deny()
                    return
                }
                val handler = permissions
                if (handler == null) {
                    listener.onLog(
                        "view[$webviewId]: no permission handler; camera denied",
                    )
                    request.deny()
                    return
                }
                val remaining = java.util.concurrent.atomic.AtomicInteger(
                    (if (picture) 1 else 0) + (if (sound) 1 else 0),
                )
                val granted = java.util.concurrent.atomic.AtomicBoolean(true)
                val settle: (Boolean) -> Unit = { allowed ->
                    if (!allowed) granted.set(false)
                    if (remaining.decrementAndGet() == 0) {
                        runOnMain {
                            if (disposed) return@runOnMain
                            if (granted.get()) request.grant(request.resources) else request.deny()
                        }
                    }
                }
                if (picture) handler.request(WechatPermissionHandler.CAMERA, settle)
                if (sound) handler.request(WechatPermissionHandler.MICROPHONE, settle)
            }
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url
                // The Mini Program's own files are not on the asset-loader
                // origin: `WAService.js` hands out `wxfile://usr/...`, and
                // `WAWebview.js` rewrites image sources to the historical
                // `http://wxfile.open.weixin.qq.com/usr/...` alias. Serve both
                // straight from the sandbox.
                if (url.scheme == "wxfile" ||
                    (url.scheme == "http" && url.host == "wxfile.open.weixin.qq.com")
                ) {
                    val file = WechatFileSystem.resolveForServing(
                        url.toString(),
                        context,
                        bundle.appId,
                    ) ?: return notFound()
                    return serveFileResponse(file) ?: notFound()
                }
                if (url.scheme == WechatRuntimeAssets.SCHEME &&
                    url.host == WechatRuntimeAssets.DOMAIN
                ) {
                    // A WXML `src="/images/tab-home.svg"` resolves against the
                    // host document, i.e. to the asset-loader origin root.
                    // Serve those from the bundle root before the prefixed
                    // handlers, matching the DevTools package root. The root
                    // handler answers null (never a 404) for a path it does not
                    // own, so the host page and `/wechat-runtime/…` still reach
                    // the handlers below.
                    url.path?.let { path ->
                        rootAssets.handle(path)?.let { return it }
                    }
                    return loader.shouldInterceptRequest(url) ?: notFound()
                }
                if (url.scheme == "data" || url.scheme == "about" || url.scheme == "blob") {
                    return null
                }
                return notFound()
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (disposed || readyNotified) return
                if (!url.endsWith(VIEW_PAGE)) return
                readyNotified = true

                // The document and its bootstrap scripts are now live: flush
                // everything the service published while the page was loading,
                // in arrival order. Sending earlier ran `evaluateJavascript`
                // against the previous document and silently dropped the
                // COMPONENT_DEF / appDataChange that paint the first frame.
                pageReady = true
                val pending = pendingDeliveries.toList()
                pendingDeliveries.clear()
                for ((event, payload) in pending) {
                    deliverNow(event, payload)
                }

                listener.onReady(webviewId)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: android.webkit.WebResourceError,
            ) {
                if (!disposed) {
                    listener.onError(
                        "view-load",
                        "View $webviewId failed to load ${request.url}: ${error.description}",
                    )
                }
            }
        }

        webView = view
        container?.let { parent ->
            if (view.parent == null) parent.addView(view)
        }
        listener.onCreated(webviewId, view)
        view.loadUrl(WechatRuntimeAssets.hostUrl(VIEW_PAGE))
    }

    /** Deliver a service publish to this page. */
    fun deliver(event: String, payload: Any?) {
        if (disposed) return
        runOnMain {
            if (disposed) return@runOnMain
            if (!pageReady) {
                pendingDeliveries.add(event to payload)
                return@runOnMain
            }
            deliverNow(event, payload)
        }
    }

    private fun deliverNow(event: String, payload: Any?) {
        val script = "(function(){try{var f=window.__qchatDeliver;" +
            "if(typeof f==='function')f(${WechatJson.quote(event)}," +
            "${WechatJson.quote(WechatJson.scriptJson(payload))});}catch(e){console.error(e);}})()"
        webView?.evaluateJavascript(script, null)
        if (isPaintTrigger(event)) startPaintProbe()
    }

    /**
     * Watch for the first frame that actually contains page content.
     *
     * `onPageFinished` fires before `WAWebview.js` has built the page tree, and
     * an empty document still "paints" its background. The probe waits until
     * `document.body` has children (the runtime's `<wx-*>` tree) and then two
     * animation frames, which is when the frame is on screen. Retired views are
     * only dismissed after this, so the outgoing tab stays visible instead of a
     * blank layer.
     */
    private fun startPaintProbe() {
        if (paintProbeStarted || painted || disposed) return
        val view = webView ?: return
        paintProbeStarted = true
        val script = "(function(){var tries=0;function report(){try{" +
            "window.qchatWechatView.painted();}catch(e){}}" +
            "function check(){var body=document.body;" +
            "if(body&&body.children&&body.children.length>0){" +
            "if(window.requestAnimationFrame){requestAnimationFrame(function(){" +
            "requestAnimationFrame(report);});}else{setTimeout(report,16);}return;}" +
            "if(++tries<40){setTimeout(check,50);}}check();})()"
        view.evaluateJavascript(script, null)
    }

    /** Resolve a view→native `WeixinJSBridge.invoke` callback. */
    fun invokeCallback(callbackId: String, result: Any?) {
        if (disposed || callbackId.isEmpty()) return
        val script = "(function(){try{window.WeixinJSBridge.invokeCallbackHandler(" +
            "${WechatJson.quote(callbackId)},${WechatJson.scriptJson(result)});}catch(e){console.error(e);}})()"
        runOnMain {
            webView?.evaluateJavascript(script, null)
        }
    }

    /**
     * Draw one of the host's page overlays (`wx.showToast`, `wx.showLoading`,
     * `wx.showModal`, or their hide calls) inside this page.
     *
     * WeChat renders these natively above the page. A WebView host has no such
     * layer, so `__qchatUI` owns a fixed element in the page document and these
     * calls only drive it. `wx.showModal` passes the base library's callback id
     * through: the overlay answers with `__qchatDialog`, and
     * [WechatRuntimeBridge] resolves that callback with `confirm` / `cancel`.
     */
    fun ui(method: String, options: JSONObject) {
        if (disposed) return
        val script = "(function(){try{var ui=window.__qchatUI;" +
            "if(ui&&typeof ui.$method==='function')ui.$method(${WechatJson.scriptJson(options)});" +
            "}catch(e){console.error(e);}})()"
        runOnMain {
            if (disposed) return@runOnMain
            webView?.evaluateJavascript(script, null)
        }
    }

    fun dispose() {
        if (disposed) return
        disposed = true
        runOnMain {
            pendingDeliveries.clear()
            webView?.let { view ->
                try {
                    view.removeJavascriptInterface(VIEW_BRIDGE)
                } catch (_: Exception) {
                    // Not attached yet.
                }
                try {
                    view.stopLoading()
                } catch (_: Exception) {
                    // Ignore.
                }
                try {
                    (view.parent as? ViewGroup)?.removeView(view)
                } catch (_: Exception) {
                    // Ignore.
                }
                try {
                    view.webChromeClient = null
                    view.webViewClient = WebViewClient()
                } catch (_: Exception) {
                    // Ignore.
                }
                try {
                    view.destroy()
                } catch (_: Exception) {
                    // Ignore.
                }
            }
            webView = null
        }
    }

    private fun viewHtml(): String {
        // The page runs the base library's web target. `system.platform` stays
        // the real device platform so `getSystemInfo`-style values read by the
        // page runtime are not "devtools"; only the component selection (input,
        // textarea, camera, video) follows the web target.
        val config = bundle.wxConfig(
            platform = VIEW_PLATFORM,
            systemPlatform = SYSTEM_PLATFORM,
        )
        config.put("isFirstPage", firstPage)
        val metrics = context.resources.displayMetrics
        val density = if (metrics.density > 0f) metrics.density else 1f
        config.getJSONObject("system")
            .put("pixelRatio", metrics.density.toInt().coerceAtLeast(1))
            .put("windowWidth", metrics.widthPixels / density)
            .put("windowHeight", metrics.heightPixels / density)

        val wxmlKey = "./$route.wxml"
        val wxssKey = "$route.wxss"
        val hasPageWxss = bundle.hasWxss(route)
        val hasAppWxss = bundle.hasAppWxss()
        val appCodeIds = bundle.pages + bundle.components

        val webviewUrl = WechatRuntimeAssets.runtimeUrl(WechatRuntimeFiles.WEBVIEW)
        val wxmlUrl = WechatRuntimeAssets.appUrl(bundle.appId, bundle.version, WechatBundle.WXML)
        val commUrl = WechatRuntimeAssets.appUrl(bundle.appId, bundle.version, WechatBundle.WXSS_COMM)
        val appWxssUrl = WechatRuntimeAssets.appUrl(bundle.appId, bundle.version, WechatBundle.APP_WXSS)

        val scripts = StringBuilder()
        scripts.append("<script src=\"$wxmlUrl\"></script>")
        if (hasPageWxss || hasAppWxss) {
            scripts.append("<script src=\"$commUrl\"></script>")
            if (hasAppWxss) scripts.append("<script src=\"$appWxssUrl\"></script>")
        }
        // Component stylesheets are looked up lazily as
        // `__wxAppCode__["<is>.wxss"]`, so each compiled file has to be loaded
        // up front or custom components render unstyled.
        for (id in appCodeIds) {
            if (!bundle.hasWxss(id)) continue
            val url = WechatRuntimeAssets.appUrl(bundle.appId, bundle.version, "$id.wxss.js")
            scripts.append("<script src=\"$url\"></script>")
        }
        scripts.append("<script>").append(registrationScript(bundle)).append("</script>")
        scripts.append("<script src=\"$webviewUrl\"></script>")
        scripts.append("<script>").append(pageInit(wxssKey, wxmlKey, hasPageWxss)).append("</script>")

        return """
            <!doctype html>
            <html>
            <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
            <style>html,body{margin:0;padding:0;background:${bundle.pageBackground};touch-action:pan-x pan-y;scrollbar-width:none}html::-webkit-scrollbar,body::-webkit-scrollbar{width:0;height:0;display:none}
            /* The base library sizes a scroll-view by probing it: `_checkIsAutoHeight` writes a random
               `#wrap` height, reads `#content.offsetHeight`, then locks the wrapper to that value. With
               `enable-flex` the shadow tree inherits `display:flex` and `align-items:stretch`, so the
               content stretches to the probe and the probe reads its own random value back. A horizontal
               strip then locks to a random height (observed 490-8700px) and every card stretches with it.
               Opting the content out of the stretch keeps the wrapper measuring the cards themselves. */
            wx-scroll-view[scroll-x] > div > div > div{align-self:flex-start!important}
            /* `wx.showToast`, `wx.showLoading` and `wx.showModal` are native
               sheets in WeChat. This host has no native layer above the page, so
               it draws them inside the page: one fixed layer with QChat colours
               and no platform chrome. */
            #qchat-ui{position:fixed;left:0;top:0;width:100%;height:100%;display:none;z-index:2147483000;isolation:isolate;pointer-events:none;-webkit-user-select:none;user-select:none}
            #qchat-ui.on{display:block}
            #qchat-ui .toast,#qchat-ui .loading{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-width:70%;padding:10px 16px;border-radius:10px;background:rgba(17,20,26,0.86);color:#fff;font-size:14px;line-height:20px;text-align:center;word-break:break-word;white-space:pre-line}
            #qchat-ui .loading{padding:16px 18px;font-size:13px}
            #qchat-ui .loading i{display:block;box-sizing:border-box;width:26px;height:26px;margin:0 auto 8px;border:2px solid rgba(255,255,255,0.28);border-top-color:#fff;border-radius:50%;animation:qchat-ui-spin 800ms linear infinite}
            #qchat-ui .mask{position:absolute;left:0;top:0;width:100%;height:100%;z-index:1;background:rgba(0,0,0,0.4);pointer-events:auto}
            #qchat-ui .modal{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:76%;max-width:320px;border-radius:14px;background:#fff;color:#11141a;opacity:1;overflow:hidden;z-index:2;pointer-events:auto;box-shadow:0 12px 32px rgba(0,0,0,0.18)}
            #qchat-ui .modal .t{padding:22px 20px 0;font-size:16px;font-weight:600;line-height:22px;text-align:center}
            #qchat-ui .modal .c{padding:10px 20px 22px;font-size:14px;line-height:20px;text-align:center;color:#5a6472;word-break:break-word;white-space:pre-line}
            #qchat-ui .modal .b{display:flex;border-top:1px solid #eceef1}
            #qchat-ui .modal .b button{flex:1;height:48px;border:0;padding:0;background:none;font-family:inherit;font-size:16px;color:#5a6472}
            #qchat-ui .modal .b button+button{border-left:1px solid #eceef1}
            #qchat-ui .modal .b button.ok{color:#2b6cf6;font-weight:600}
            #qchat-ui[data-theme="dark"] .modal{background:#23262f;color:#f2f4f8}
            #qchat-ui[data-theme="dark"] .modal .c{color:#9aa4b2}
            #qchat-ui[data-theme="dark"] .modal .b{border-top-color:#2e323c}
            #qchat-ui[data-theme="dark"] .modal .b button{color:#9aa4b2}
            #qchat-ui[data-theme="dark"] .modal .b button+button{border-left-color:#2e323c}
            #qchat-ui[data-theme="dark"] .modal .b button.ok{color:#5b8cff}
            @keyframes qchat-ui-spin{to{transform:rotate(360deg)}}
            </style>
            <script>
            window.useGlobalJSBridge = true;
            // The web target's `<camera>` calls the callback-style
            // `navigator.getUserMedia`, which Chromium only exposes as
            // `navigator.mediaDevices.getUserMedia`. The official IDE installs
            // the same alias in its page preload; without it the camera
            // component reports "开发者工具暂不支持 Camera 组件".
            (function () {
              if (typeof navigator.getUserMedia === 'function') return;
              var media = navigator.mediaDevices;
              if (media && typeof media.getUserMedia === 'function') {
                navigator.getUserMedia = function (constraints, success, failure) {
                  media.getUserMedia(constraints).then(success, failure);
                };
                return;
              }
              var legacy = navigator.webkitGetUserMedia ||
                navigator.mozGetUserMedia ||
                navigator.msGetUserMedia;
              if (legacy) {
                navigator.getUserMedia = function (constraints, success, failure) {
                  legacy.call(navigator, constraints, success, failure);
                };
              }
            })();
            window.__webviewId__ = $webviewId;
            window.__pageFrameStartTime__ = Date.now();
            window.__wxAppCode__ = window.__wxAppCode__ || {};
            window.__wxConfig = ${WechatJson.scriptJson(config)};
            window.__wxConfig.onReady = function (callback) { setTimeout(callback, 0); };
            (function () {
              var native = window.qchatWechatView;
              var subs = {};
              var ons = {};
              var callbacks = {};
              var sequence = 0;
              var accepting = false;
              var buffered = [];
              function add(map, name, callback) {
                if (!map[name]) map[name] = [];
                map[name].push(callback);
              }
              function notify(map, name, data) {
                var list = map[name];
                if (!list) return;
                for (var i = 0; i < list.length; i++) {
                  try { list[i](data); } catch (error) { console.error('qchat view handler', name, error); }
                }
              }
              function deliverEvent(eventName, data) {
                if (eventName === 'jsbridge:ACK') {
                  notify(subs, 'jsbridge:ACK', data);
                  notify(ons, 'jsbridge:ACK', data);
                  accepting = true;
                  var pending = buffered.splice(0);
                  for (var i = 0; i < pending.length; i++) {
                    deliverEvent(pending[i][0], pending[i][1]);
                  }
                  return;
                }
                var name = eventName.indexOf('custom_event_') === 0 ? eventName.slice(13) : eventName;
                notify(subs, name, data);
                notify(ons, name, data);
              }
              var bridge = {
                __isStub: false,
                invoke: function (api, args, callback) {
                  var id = '';
                  if (typeof callback === 'function') {
                    id = 'cb' + (++sequence);
                    callbacks[id] = callback;
                  }
                  native.invoke(
                    String(api),
                    JSON.stringify(args === undefined ? null : args),
                    id
                  );
                },
                publish: function (eventName, envelope, webviewIds) {
                  native.publish(
                    String(eventName),
                    JSON.stringify(envelope === undefined ? null : envelope),
                    JSON.stringify(webviewIds || [])
                  );
                },
                subscribe: function (name, callback) { add(subs, name, callback); },
                addEventListener: function (name, callback) { add(subs, name, callback); },
                removeEventListener: function () {},
                on: function (api, callback) { add(ons, api, callback); },
                subscribeHandler: function (eventName, data) { deliverEvent(eventName, data); },
                invokeCallbackHandler: function (id, result) {
                  var callback = callbacks[id];
                  if (!callback) return;
                  delete callbacks[id];
                  try { callback(result); } catch (error) { console.error(error); }
                }
              };
              window.WeixinJSBridge = bridge;
              window.__qchatDeliver = function (eventName, payloadJson) {
                var data = payloadJson ? JSON.parse(payloadJson) : undefined;
                if (accepting || eventName === 'jsbridge:ACK') {
                  deliverEvent(eventName, data);
                } else {
                  buffered.push([eventName, data]);
                }
              };
            })();
            </script>
            <script>
            // The host's `wx.showToast` / `wx.showLoading` / `wx.showModal`
            // surface. WeChat draws these natively; here they are part of the
            // page document so they sit above the rendered tree without a second
            // platform window. A dialog answers through `__qchatDialog`, which
            // the host turns back into the `wx.showModal` callback.
            (function () {
              var layer = null;
              var timer = 0;
              var pending = '';
              function reset() {
                if (timer) { clearTimeout(timer); timer = 0; }
                pending = '';
                if (layer) { layer.className = ''; layer.innerHTML = ''; }
              }
              function root() {
                if (layer && layer.parentNode) return layer;
                if (!document.body) return null;
                layer = document.createElement('div');
                layer.id = 'qchat-ui';
                document.body.appendChild(layer);
                return layer;
              }
              function text(kind, value) {
                var node = document.createElement('div');
                node.className = kind;
                node.textContent = value === undefined || value === null ? '' : String(value);
                return node;
              }
              // The base library fills the dialog's optional fields with its own
              // defaults before the host sees them: the labels "取消" / "确定"
              // and the palette colours #000000 / #576B95 (plus their dark
              // variants). Those are the library's words, not the app's, so
              // they are answered with QChat's labels and CSS colours. An app
              // that passes its own text or colour still wins.
              function own(value, defaults) {
                if (value === undefined || value === null || value === '') return false;
                var probe = String(value).toLowerCase();
                for (var i = 0; i < defaults.length; i++) {
                  if (probe === defaults[i]) return false;
                }
                return true;
              }
              function show(options) {
                var host = root();
                if (!host) return null;
                reset();
                host.className = 'on';
                host.setAttribute('data-theme', options && options.dark ? 'dark' : 'light');
                if (options && options.mask) host.appendChild(text('mask', ''));
                return host;
              }
              window.__qchatUI = {
                toast: function (options) {
                  options = options || {};
                  var host = show(options);
                  if (!host) return;
                  host.appendChild(text('toast', options.title));
                  var duration = typeof options.duration === 'number' ? options.duration : 1500;
                  if (duration > 0) timer = setTimeout(reset, duration);
                },
                hideToast: function () { reset(); },
                loading: function (options) {
                  options = options || {};
                  var host = show(options);
                  if (!host) return;
                  var box = document.createElement('div');
                  box.className = 'loading';
                  box.appendChild(document.createElement('i'));
                  box.appendChild(text('s', options.title));
                  host.appendChild(box);
                },
                hideLoading: function () { reset(); },
                modal: function (options) {
                  options = options || {};
                  // A dialog is modal in WeChat: the page behind it is dimmed
                  // and cannot be tapped. The mask is unconditional for that
                  // reason, even though a toast and a loading tile stay
                  // non-blocking.
                  var host = show({ dark: options.dark, mask: true });
                  if (!host) return;
                  pending = options.callback ? String(options.callback) : '';
                  var card = document.createElement('div');
                  card.className = 'modal';
                  if (options.title) card.appendChild(text('t', options.title));
                  if (options.content) card.appendChild(text('c', options.content));
                  var row = document.createElement('div');
                  row.className = 'b';
                  function finish(ok) {
                    var id = pending;
                    reset();
                    if (!id) return;
                    try {
                      // The same bridge the page already uses, so this works
                      // on both native hosts without a second entry point.
                      window.WeixinJSBridge.invoke('__qchatDialog', {
                        callback: id,
                        confirm: ok,
                        cancel: !ok
                      });
                    } catch (error) { console.error('qchat dialog', error); }
                  }
                  if (options.showCancel !== false) {
                    var cancel = document.createElement('button');
                    cancel.textContent = own(options.cancelText, ['取消', 'cancel', 'huỷ'])
                      ? String(options.cancelText) : 'Huỷ';
                    if (own(options.cancelColor, ['#000000', '#aaaaaa'])) {
                      cancel.style.color = String(options.cancelColor);
                    }
                    cancel.onclick = function () { finish(false); };
                    row.appendChild(cancel);
                  }
                  var confirm = document.createElement('button');
                  confirm.className = 'ok';
                  confirm.textContent = own(options.confirmText, ['确定', 'ok', 'done', 'đồng ý'])
                    ? String(options.confirmText) : 'Đồng ý';
                  if (own(options.confirmColor, ['#576b95', '#7d90a9'])) {
                    confirm.style.color = String(options.confirmColor);
                  }
                  confirm.onclick = function () { finish(true); };
                  row.appendChild(confirm);
                  card.appendChild(row);
                  host.appendChild(card);
                }
              };
            })();
            </script>
            $scripts
            </head>
            <body></body>
            </html>
        """.trimIndent()
    }

    private fun pageInit(wxssKey: String, wxmlKey: String, hasPageWxss: Boolean): String {
        val wxss = if (hasPageWxss) {
            "try{var wxss=window.__wxAppCode__&&window.__wxAppCode__[" +
                WechatJson.quote(wxssKey) + "];if(typeof wxss==='function')wxss();}" +
                "catch(e){console.error('qchat page wxss',e);}"
        } else {
            ""
        }
        return "(function(){$wxss" +
            "var generateFunc;try{generateFunc=window.\$gwx(${WechatJson.quote(wxmlKey)});}" +
            "catch(e){console.error('qchat page gwx',e);return;}" +
            "if(typeof window.__wxAppCodeReadyCallback__==='function'){" +
            "window.__wxAppCodeReadyCallback__(generateFunc);}else{" +
            "document.dispatchEvent(new CustomEvent('generateFuncReady',{detail:{generateFunc:generateFunc,pageId:0}}));}" +
            "})();"
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            main.post(block)
        }
    }

    private inner class NativeViewBridge {
        @JavascriptInterface
        fun invoke(api: String, argsJson: String, callbackId: String) {
            if (!disposed) listener.onInvoke(webviewId, api, argsJson, callbackId)
        }

        @JavascriptInterface
        fun publish(event: String, payloadJson: String, webviewIdsJson: String) {
            if (disposed) return
            listener.onPublish(
                webviewId,
                event,
                WechatJson.parseValue(payloadJson),
                WechatJson.parseIds(WechatJson.parseValue(webviewIdsJson)),
            )
        }

        @JavascriptInterface
        fun log(message: String) {
            if (!disposed) listener.onLog("view[$webviewId] console: $message")
        }

        /**
         * The page posted its first frame that contains real content. Runs on
         * the JavaScript bridge thread; the bridge marshals it to the main
         * thread before touching views.
         */
        @JavascriptInterface
        fun painted() {
            if (!disposed) listener.onPainted(webviewId)
        }
    }

    internal companion object {
        const val VIEW_PAGE = "view.html"
        const val VIEW_BRIDGE = "qchatWechatView"

        /**
         * The platform the base library reports inside the page. The view
         * runtime reads it once, at module load, through `wx.getPlatform()`,
         * and every component registry, `<input>`/`<textarea>`, `<camera>`,
         * `<video>`/`<canvas>` and the navigation chrome picks its
         * implementation from it. `devtools` is the browser component set.
         */
        const val VIEW_PLATFORM = "devtools"

        /** What the page sees as the device it is running on. */
        const val SYSTEM_PLATFORM = "android"

        /**
         * Events that carry page data: the view cannot paint real content
         * before one of them arrives, so they are the moment to look for the
         * first frame.
         */
        fun isPaintTrigger(event: String): Boolean {
            val name = event.removePrefix("custom_event_")
            return name == "vdSyncBatch" || name == "appDataChange" || name == "vdSync"
        }

        /** A normalised `#RGB` / `#RRGGBB` literal to an ARGB colour. */
        fun pageColor(hex: String): Int {
            val digits = if (hex.startsWith("#")) hex.substring(1) else hex
            val expanded = if (digits.length == 3) {
                digits.map { "$it$it" }.joinToString("")
            } else {
                digits
            }
            if (expanded.length != 6) return android.graphics.Color.WHITE
            return try {
                android.graphics.Color.parseColor("#$expanded")
            } catch (_: IllegalArgumentException) {
                android.graphics.Color.WHITE
            }
        }

        /**
         * The `__wxAppCode__` bootstrap the DevTools page frame performs before
         * handing control to `WAWebview.js`.
         *
         * `__wxAppCode__["<route>.json"].usingComponents` is what tells the
         * view runtime to instantiate `<nav-bar>` and friends, so the real JSON
         * has to be published; a synthesised empty map silently drops every
         * custom component. The compiler emits one combined `app.wxml.js` and
         * never a per-route `<route>.wxml` file, so file existence cannot
         * decide whether a route has a render function. `$gwx` is the
         * authority: it returns a function for every route compiled into the
         * bundle, and `undefined` for anything else.
         */
        fun registrationScript(bundle: WechatBundle): String {
            val script = StringBuilder()
            script.append("(function(){try{window.__wxAppCode__=window.__wxAppCode__||{};")
            for (id in bundle.pages + bundle.components) {
                val key = "$id.wxml"
                script.append("var g=window.\$gwx(${WechatJson.quote("./$key")});")
                script.append(
                    "if(typeof g==='function'){window.__wxAppCode__[${WechatJson.quote(key)}]=g;}",
                )
                val json = bundle.appCodeJson(id)?.let { WechatJson.scriptJson(it) }
                    ?: "{usingComponents:{},componentGenerics:{}}"
                script.append("window.__wxAppCode__[${WechatJson.quote("$id.json")}]=$json;")
            }
            script.append("}catch(e){console.error('qchat view wxml',e);}})();")
            return script.toString()
        }

        fun notFound(): WebResourceResponse = WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            mapOf("Cache-Control" to "no-store"),
            ByteArrayInputStream(ByteArray(0)),
        )
    }
}
