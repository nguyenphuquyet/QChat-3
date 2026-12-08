package com.qchat.miniapp.wechat

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLDecoder

/**
 * The native relay between the headless service WebView and the visible page
 * WebViews.
 *
 * It owns the same three pieces the WeChat native layer owns:
 *
 * 1. the handshake (`custom_event_jsbridge:SYNC` → `custom_event_jsbridge:ACK`
 *    for the service, `jsbridge:SYNC` → `jsbridge:ACK` for each view);
 * 2. publish routing (`COMPONENT_DEF`, `vdSync`, `vdSyncBatch`, `appDataChange`,
 *    …), stamping view→service events with the source webview id;
 * 3. the native API dispatcher (`getABTestConfig`, `getSystemInfo`,
 *    `getNetworkType`, storage) and the host-owned page stack
 *    (`navigateTo` / `navigateBack` / `redirectTo` / `reLaunch` / `switchTab`),
 *    including `onAppRoute` / `onAppRouteDone`.
 *
 * The dispatcher mirrors `dispatchApi` in `src/service-host.ts`, so a bundle that
 * runs in the Node host produces the same framework payloads on device.
 */
internal class WechatRuntimeBridge(
    private val context: Context,
    private val bundle: WechatBundle,
    private val assets: WechatRuntimeAssets,
    private val listener: Listener,
    private val container: ViewGroup?,
) {
    interface Listener {
        fun onLog(line: String)
        fun onError(code: String, message: String)
        fun onNavigation(route: String, webviewId: Int)

        /** The page document is loaded and its bootstrap scripts have run. */
        fun onPageReady(route: String, webviewId: Int)

        /**
         * A fresh document started loading. The host shows its own loading
         * until [onPagePainted] arrives, so a `switchTab`/`redirectTo`/
         * `reLaunch` first visit never reveals a blank page.
         */
        fun onPageLoading(route: String, webviewId: Int)

        /** The loading page painted its first frame of real content. */
        fun onPagePainted(route: String, webviewId: Int)
    }

    private data class PageEntry(
        val route: String,
        val webviewId: Int,
        val query: JSONObject,
    )

    private val main = Handler(Looper.getMainLooper())
    private val storage = WechatStorage(context, bundle.appId)
    // The service and view JavaScript interfaces call in on different threads;
    // a concurrent map keeps relay reads safe while the main thread opens/closes
    // pages. Iteration is weakly consistent, which is what the relay wants.
    private val views = java.util.concurrent.ConcurrentHashMap<Int, WechatViewHost>()
    private val stack = ArrayList<PageEntry>()

    /**
     * Tab pages stay alive after `switchTab`, exactly like WeChat: their
     * WebView, DOM, scroll position and page instance survive, and switching
     * back is a z-order change plus `onShow`, not a reload. Guarded by the
     * [stack] monitor.
     */
    private val tabRouteIds = HashMap<String, Int>()

    /**
     * The page currently loading a fresh document, or 0 when none is. The host
     * draws its own loading over the container until the page paints, so the
     * gap between a tab being replaced and its successor's first frame is never
     * an unexplained blank layer. Main thread only.
     */
    private var loadingId = 0
    private var loadingToken = 0

    /**
     * The pages a transition replaced, kept on screen under the host loading.
     * WeChat leaves the page the user was on visible while the next one boots,
     * with the loading tile over it, so the frame under the tile is real
     * content and not an empty layer. They are parked or disposed once the
     * incoming page paints. Main thread only.
     */
    private val retiring = ArrayList<Retiring>()
    private var nextWebviewId = 2
    private var service: WechatServiceHost? = null
    private var launched = false
    private var disposed = false

    fun start() {
        if (disposed) return
        (container as? WechatPageContainer)?.edgeBackListener = edgeBack
        val background = WechatViewHost.pageColor(bundle.pageBackground)
        runOnMain {
            // Keep the gap between a tab being replaced and its successor's
            // first frame the Mini Program's own colour, never platform white.
            container?.setBackgroundColor(background)
        }
        val host = WechatServiceHost(context, bundle, assets, serviceListener)
        service = host
        host.boot()
    }

    fun getPageStack(): List<Pair<String, Int>> = synchronized(stack) {
        stack.map { it.route to it.webviewId }
    }

    fun dispose() {
        if (disposed) return
        disposed = true
        WechatMediaPicker.cancelAll()
        synchronized(stack) {
            stack.clear()
            tabRouteIds.clear()
        }
        runOnMain {
            for (item in retiring) item.view.dispose()
            retiring.clear()
            for (view in views.values) view.dispose()
            views.clear()
            loadingId = 0
            loadingToken += 1
            (container as? WechatPageContainer)?.edgeBackListener = null
            dragTop = null
            dragBelow = null
        }
        service?.dispose()
        service = null
    }

    // ---- interactive edge back ----------------------------------------------

    /**
     * The two pages the current drag moves, and the finger's travel. Main
     * thread only; cleared when the finger lifts or the host is disposed.
     */
    private var dragTop: WechatViewHost? = null
    private var dragBelow: WechatViewHost? = null
    private var dragWidth = 0f
    private var dragDx = 0f

    private val edgeBack = object : WechatPageContainer.EdgeBackListener {
        override fun canGoBack(): Boolean =
            !disposed && synchronized(stack) { stack.size > 1 }

        override fun onEdgeDragStart() {
            val parent = container ?: return
            val width = parent.width.toFloat()
            if (disposed || width <= 0f) return
            val pages = synchronized(stack) {
                if (stack.size < 2) null else stack[stack.size - 2] to stack.last()
            } ?: return
            val below = viewFor(pages.first.webviewId) ?: return
            val top = viewFor(pages.second.webviewId) ?: return
            dragTop = top
            dragBelow = below
            dragWidth = width
            dragDx = 0f
            // The page under the push may be parked (a cached tab); bringing it
            // back is exactly what the drag reveals.
            below.show(parent)
            top.raise(parent)
            below.dragTo(-width * EDGE_PARALLAX)
            top.dragTo(0f)
        }

        override fun onEdgeDrag(dx: Float) {
            val top = dragTop ?: return
            val below = dragBelow ?: return
            val width = dragWidth
            if (width <= 0f) return
            val x = dx.coerceIn(0f, width)
            dragDx = x
            top.dragTo(x)
            below.dragTo(-width * EDGE_PARALLAX + width * EDGE_PARALLAX * (x / width))
        }

        override fun onEdgeDragRelease(dx: Float, velocityX: Float) {
            val width = dragWidth
            if (width <= 0f) return
            val x = dx.coerceIn(0f, width)
            val commit = x > width * EDGE_COMMIT_FRACTION ||
                velocityX > width * EDGE_FLING_FRACTION
            if (commit) commitEdgeBack() else cancelEdgeBack()
        }

        override fun onEdgeDragCancel() {
            cancelEdgeBack()
        }
    }

    /** Finish the drag as a pop: the top leaves, the target returns to rest. */
    private fun commitEdgeBack() {
        val below = dragBelow
        val width = dragWidth
        val parent = container
        val dx = dragDx
        dragTop = null
        dragBelow = null
        if (below == null || width <= 0f || parent == null) return
        val index = synchronized(stack) {
            if (stack.size < 2) -1 else stack.size - 2
        }
        if (index < 0) return
        val target = synchronized(stack) { stack[index] }
        val popped = takeViewsAbove(index)
        val duration = settleDuration((width - dx) / width)
        openPage(target, "navigateBack")
        // `show` resets the target; put it back where the finger left it, then
        // let both pages finish together.
        viewFor(target.webviewId)?.let { view ->
            view.dragTo(
                -width * EDGE_PARALLAX + width * EDGE_PARALLAX * (dx / width),
            )
            view.settleTo(0f, duration)
        }
        for (view in popped) {
            view.raise(parent)
            view.settleTo(width, duration) { view.dispose() }
        }
    }

    /** The drag did not pass the threshold: both pages go back to rest. */
    private fun cancelEdgeBack() {
        val top = dragTop
        val below = dragBelow
        val width = dragWidth
        dragTop = null
        dragBelow = null
        if (top == null || below == null || width <= 0f) return
        val duration = settleDuration(dragDx / width)
        top.settleTo(0f, duration)
        below.settleTo(-width * EDGE_PARALLAX, duration)
    }

    private fun settleDuration(fraction: Float): Long =
        (SLIDE_MS * fraction.coerceIn(0f, 1f)).toLong().coerceAtLeast(80L)

    // ---- service side -------------------------------------------------------

    private val serviceListener = object : WechatServiceHost.Listener {
        override fun onReady() {
            if (disposed) return
            // The native logic thread opens the transport; the service answers
            // with `custom_event_jsbridge:ACK` through publishHandler.
            service?.deliver(
                "custom_event_jsbridge:SYNC",
                JSONObject().put("id", 1).put("enableNTrans", false),
                listOf(1),
            )
        }

        override fun onInvoke(api: String, argsJson: String, callbackId: String): String? =
            dispatch(api, argsJson, null, callbackId)?.toString()

        override fun onPublish(event: String, payload: Any?, webviewIds: List<Int>) {
            handleServicePublish(event, payload, webviewIds)
        }

        override fun onLog(line: String) = listener.onLog(line)

        override fun onError(code: String, message: String) =
            listener.onError(code, message)
    }

    private fun handleServicePublish(event: String, payload: Any?, webviewIds: List<Int>) {
        if (disposed) return
        val name = event.removePrefix("custom_event_")
        if (name == "jsbridge:ACK") {
            runOnMain { launchEntryPage() }
            return
        }
        val targets = if (webviewIds.isEmpty()) views.keys.toList() else webviewIds
        for (id in targets) {
            views[id]?.deliver(event, payload)
        }
    }

    private fun launchEntryPage() {
        if (disposed || launched) return
        launched = true
        val entry = PageEntry(bundle.entryPage, 1, JSONObject())
        synchronized(stack) {
            stack.add(entry)
            if (bundle.isTabPage(entry.route)) tabRouteIds[entry.route] = entry.webviewId
        }
        openPage(entry, "appLaunch")
    }

    // ---- view side ----------------------------------------------------------

    private val viewListener = object : WechatViewHost.Listener {
        override fun onCreated(webviewId: Int, view: android.webkit.WebView) {
            // The view attaches itself in boot(); this hook exists so a future
            // platform view can hand the WebView to Flutter.
        }

        override fun onReady(webviewId: Int) {
            listener.onLog("view $webviewId ready")
            val route = synchronized(stack) {
                stack.firstOrNull { it.webviewId == webviewId }?.route
            } ?: return
            listener.onPageReady(route, webviewId)
        }

        override fun onPainted(webviewId: Int) {
            runOnMain {
                val top = synchronized(stack) { stack.lastOrNull()?.webviewId }
                // Only the page on top of the stack may clear the loading it
                // raised; a superseded page's late frame must not hide it.
                if (top == webviewId) endLoading(webviewId)
            }
        }

        override fun onInvoke(
            webviewId: Int,
            api: String,
            argsJson: String,
            callbackId: String,
        ) {
            val view = views[webviewId]
            val result = dispatch(api, argsJson, view, callbackId)
            if (result != null) view?.invokeCallback(callbackId, result)
        }

        override fun onKeyboardEvent(
            webviewId: Int,
            event: String,
            payload: JSONObject,
        ) {
            if (disposed) return
            service?.deliverScalar(event, payload, webviewId)
        }

        override fun onPublish(
            webviewId: Int,
            event: String,
            payload: Any?,
            webviewIds: List<Int>,
        ) {
            if (disposed) return
            if (event == "jsbridge:SYNC" || event == "custom_event_jsbridge:SYNC") {
                // Register this webview with the service message channel.
                // WAService keys every outbound publish by client id and
                // flushes a client's queue only from its `jsbridge:SYNC`
                // subscription (`addClient`). The entry page works because
                // `onReady()` sends that SYNC, but a view created after launch
                // (`navigateTo`, `switchTab`, `redirectTo`, `reLaunch`) used to
                // be answered locally and never registered: every
                // `appDataChange`/`vdSyncBatch` for it stayed queued and the
                // page stayed blank.
                service?.deliver(
                    "custom_event_jsbridge:SYNC",
                    syncPayload(payload, webviewId),
                    listOf(webviewId),
                )
                // Let WAWebview finish its post-boot registerEvent pass before the
                // ACK, exactly like the verified page-frame shell.
                main.postDelayed({
                    if (!disposed) {
                        views[webviewId]?.deliver(
                            "jsbridge:ACK",
                            JSONObject().put("enableNTrans", false),
                        )
                    }
                }, ACK_DELAY_MS)
                return
            }
            val name = if (event.startsWith("custom_event_")) {
                event
            } else {
                "custom_event_$event"
            }
            val ids = if (webviewIds.isEmpty()) listOf(webviewId) else webviewIds
            service?.deliver(name, payload, ids)
        }

        override fun onLog(line: String) = listener.onLog(line)

        override fun onError(code: String, message: String) =
            listener.onError(code, message)
    }

    private fun openPage(entry: PageEntry, openType: String) {
        if (disposed) return
        if (!views.containsKey(entry.webviewId)) {
            val view = WechatViewHost(
                context = context,
                bundle = bundle,
                assets = assets,
                webviewId = entry.webviewId,
                route = entry.route,
                firstPage = entry.webviewId == 1,
                listener = viewListener,
            )
            views[entry.webviewId] = view
            // The entry page is covered by the host's starting card until it
            // reports ready, so only the pages opened after launch raise the
            // host loading.
            if (openType != OPEN_TYPE_LAUNCH && openType != OPEN_TYPE_NAVIGATE) {
                beginLoading(entry)
            }
            view.boot()
            container?.let { view.attach(it) }
            // Whatever the transition replaced keeps its frame above the new
            // view until that one paints, so the loading tile sits over real
            // content instead of an empty layer.
            raiseRetiring()
            if (openType == OPEN_TYPE_NAVIGATE) {
                // A pushed page slides in from the right, the way Cupertino
                // does: the host loading is for replacement pages (a tab's
                // first visit, `redirectTo`, `reLaunch`), not for a push.
                view.slideIn(SLIDE_MS)
                viewBelow(entry.webviewId)?.parallax(SLIDE_MS)
            }
        } else {
            // Returning to a page that is still alive (`navigateBack`): the
            // document is already there, it only has to be visible again.
            viewFor(entry.webviewId)?.show(container)
            cancelLoading(entry.route, entry.webviewId)
        }
        deliverRoute(entry, openType)
        listener.onNavigation(entry.route, entry.webviewId)
    }

    private fun deliverRoute(entry: PageEntry, openType: String) {
        val payload = JSONObject()
            .put("path", entry.route)
            .put("webviewId", entry.webviewId)
            .put("viewId", "p${entry.webviewId}")
            .put("query", entry.query)
            .put("openType", openType)
            .put("renderer", "webview")
            .put("resizing", false)
            .put(
                "page",
                JSONObject().put("window", bundle.window),
            )
        val done = JSONObject(payload.toString())
            .put("frameset", JSONObject().put("webviewId", entry.webviewId))
        service?.deliver("onAppRoute", payload, listOf(entry.webviewId))
        service?.deliver("onAppRouteDone", done, listOf(entry.webviewId))
    }

    /**
     * Pop the pages above [index] out of the stack and hand their views back,
     * so the caller can slide them off before disposing them.
     */
    private fun takeViewsAbove(index: Int): List<WechatViewHost> {
        val removed = synchronized(stack) {
            if (index + 1 >= stack.size) {
                emptyList()
            } else {
                val tail = stack.subList(index + 1, stack.size).toList()
                stack.subList(index + 1, stack.size).clear()
                tail
            }
        }
        val popped = ArrayList<WechatViewHost>()
        for (entry in removed) {
            views.remove(entry.webviewId)?.let { popped.add(it) }
        }
        return popped
    }

    /** Main thread only. The page directly under [webviewId] in the stack. */
    private fun viewBelow(webviewId: Int): WechatViewHost? {
        val below = synchronized(stack) {
            val index = stack.indexOfFirst { it.webviewId == webviewId }
            if (index > 0) stack[index - 1].webviewId else -1
        }
        return if (below < 0) null else views[below]
    }

    // ---- native API dispatcher ---------------------------------------------

    /**
     * Answer one bridge call.
     *
     * A null result means "pending": the base library keeps the caller's
     * callback, and the answer arrives later through
     * [WechatServiceHost.invokeCallback] (service side) or
     * [WechatViewHost.invokeCallback] (view side). The media pickers are the
     * only APIs that answer asynchronously; everything else answers here.
     */
    private fun dispatch(
        api: String,
        argsJson: String,
        view: WechatViewHost?,
        callbackId: String,
    ): JSONObject? {
        val args = WechatJson.parseObject(argsJson) ?: JSONObject()
        val key = args.optString("key")

        // `<input>` / `<textarea>` are edited in the native overlay, not the
        // page DOM. A view-side call targets that page; a service-side call
        // (identity input, `setKeyboardValue`) targets the page on top.
        val inputView = view ?: topView()
        inputView?.handleInput(api, args)?.let { return it }
        if (api == "getSelectedTextRange" && inputView == null) {
            return JSONObject().put("errMsg", "getSelectedTextRange:fail no focused input")
        }

        return when (api) {
            "getSystemInfo", "getSystemInfoSync", "getSystemInfoAsync" -> systemInfo(api)

            "getWindowInfo" -> windowInfo()

            "getMenuButtonBoundingClientRect" -> menuButtonRect()

            "getNetworkType" -> JSONObject()
                .put("errMsg", "getNetworkType:ok")
                .put("networkType", "wifi")
                .put("data", JSONObject().put("networkType", "wifi"))

            "getABTestConfig" -> JSONObject()
                .put("errMsg", "getABTestConfig:ok")
                .put("testConfig", "0")
                .put("data", JSONObject().put("testConfig", "0"))

            "setStorage", "setStorageAsync", "setStorageSync" -> storage.set(
                api,
                key,
                args.opt("data"),
                args.optString("dataType").ifEmpty { null },
            )

            "getStorage", "getStorageAsync", "getStorageSync" -> storage.get(api, key)

            "getStorageInfo", "getStorageInfoSync" -> storage.info()

            "removeStorage", "removeStorageSync" -> storage.remove(api, key)

            "clearStorage", "clearStorageSync" -> storage.clear(api)

            "getAppConfig" -> JSONObject()
                .put("errMsg", "getAppConfig:ok")
                .put("data", "[]")

            "operateWXData" -> JSONObject()
                .put("errMsg", "operateWXData:ok")
                .put(
                    "data",
                    JSONObject().put("data", "{}").put("err_no", 0),
                )

            "stat", "statSync" -> JSONObject()
                .put("errMsg", "$api:ok")
                .put(
                    "stats",
                    JSONObject()
                        .put("mode", 0)
                        .put("size", 0)
                        .put("lastAccessedTime", 0)
                        .put("lastModifiedTime", 0)
                        .put("isDirectory", false)
                        .put("isFile", true),
                )

            "access", "accessSync" -> JSONObject().put("errMsg", "$api:ok")

            "getPermissionBytes" -> JSONObject()
                .put("errMsg", "getPermissionBytes:ok")
                .put("data", JSONArray())

            // The media APIs answer asynchronously: the base library keeps the
            // callback, the system picker runs in a host-owned activity, and
            // the result resolves the callback through `invokeCallback`.
            "chooseImage", "chooseMedia", "chooseVideo", "chooseMessageFile" -> {
                val request = WechatMediaPicker.fromArgs(api, args)
                if (request == null) {
                    JSONObject().put("errMsg", "$api:fail parameter error")
                } else {
                    WechatMediaPicker.request(context, request) { result ->
                        if (view != null) {
                            view.invokeCallback(callbackId, result)
                        } else {
                            service?.invokeCallback(callbackId, result)
                        }
                    }
                    null
                }
            }

            "navigateTo" -> navigateTo(args.optString("url"))

            "navigateBack" -> navigateBack(args.opt("delta"))

            "redirectTo" -> routeReplace(args.optString("url"), "redirectTo")

            "reLaunch" -> routeReplace(args.optString("url"), "reLaunch")

            "switchTab" -> routeReplace(args.optString("url"), "switchTab")

            else -> JSONObject().put("errMsg", "$api:ok")
        }
    }

    private fun systemInfo(api: String): JSONObject {
        val metrics = context.resources.displayMetrics
        val density = if (metrics.density > 0f) metrics.density else 1f
        val width = metrics.widthPixels / density
        val height = metrics.heightPixels / density
        val statusBar = statusBarHeight()
        val system = "Android " + Build.VERSION.RELEASE
        return JSONObject()
            .put("errMsg", "$api:ok")
            .put("brand", Build.BRAND)
            .put("model", Build.MODEL)
            .put("pixelRatio", density)
            .put("screenWidth", width)
            .put("screenHeight", height)
            .put("windowWidth", width)
            .put("windowHeight", height)
            .put("statusBarHeight", statusBar)
            .put("language", "zh_CN")
            .put("version", "8.0.0")
            .put("system", system)
            .put("platform", "android")
            .put("fontSizeSetting", 16)
            .put("SDKVersion", WechatRuntimeManifest.VERSION)
            .put("benchmarkLevel", 1)
            .put("deviceOrientation", "portrait")
            .put(
                "safeArea",
                JSONObject()
                    .put("top", statusBar)
                    .put("left", 0)
                    .put("right", width)
                    .put("bottom", height)
                    .put("width", width)
                    .put("height", height - statusBar),
            )
    }

    /**
     * `wx.getWindowInfo()`. A Mini Program reads `statusBarHeight` here to place
     * its custom navigation bar below the status bar; reporting 0 puts the bar
     * under the clock on every device.
     */
    private fun windowInfo(): JSONObject {
        val metrics = context.resources.displayMetrics
        val density = if (metrics.density > 0f) metrics.density else 1f
        val width = metrics.widthPixels / density
        val height = metrics.heightPixels / density
        val statusBar = statusBarHeight()
        return JSONObject()
            .put("errMsg", "getWindowInfo:ok")
            .put("pixelRatio", density)
            .put("screenWidth", width)
            .put("screenHeight", height)
            .put("windowWidth", width)
            .put("windowHeight", height)
            .put("statusBarHeight", statusBar)
            .put("screenTop", statusBar)
            .put(
                "safeArea",
                JSONObject()
                    .put("top", statusBar)
                    .put("left", 0)
                    .put("right", width)
                    .put("bottom", height)
                    .put("width", width)
                    .put("height", height - statusBar),
            )
    }

    /** `wx.getMenuButtonBoundingClientRect()`: the QChat capsule, 94x32. */
    private fun menuButtonRect(): JSONObject {
        val metrics = context.resources.displayMetrics
        val density = if (metrics.density > 0f) metrics.density else 1f
        val width = metrics.widthPixels / density
        val statusBar = statusBarHeight()
        val capsuleWidth = 94.0
        val capsuleHeight = 32.0
        val top = statusBar + 6
        val right = width - 7
        return JSONObject()
            .put("errMsg", "getMenuButtonBoundingClientRect:ok")
            .put("width", capsuleWidth)
            .put("height", capsuleHeight)
            .put("top", top)
            .put("right", right)
            .put("bottom", top + capsuleHeight)
            .put("left", right - capsuleWidth)
    }

    private fun statusBarHeight(): Double {
        val resources = context.resources
        val id = resources.getIdentifier("status_bar_height", "dimen", "android")
        val pixels = if (id > 0) resources.getDimensionPixelSize(id) else 0
        val density = resources.displayMetrics.density.takeIf { it > 0f } ?: 1f
        return pixels / density.toDouble()
    }

    // ---- host-owned navigation ---------------------------------------------

    @Synchronized
    private fun navigateTo(url: String): JSONObject {
        val parsed = parseRouteUrl(url)
        if (parsed == null || !bundle.pages.contains(parsed.first)) {
            return JSONObject().put(
                "errMsg",
                "navigateTo:fail page \"${parsed?.first ?: url}\" is not found",
            )
        }
        val (route, query) = parsed
        val id = nextWebviewId++
        val entry = PageEntry(route, id, query)
        synchronized(stack) { stack.add(entry) }
        main.post { openPage(entry, "navigateTo") }
        return JSONObject().put("errMsg", "navigateTo:ok")
    }

    @Synchronized
    private fun navigateBack(rawDelta: Any?): JSONObject {
        val delta = when (rawDelta) {
            is Number -> rawDelta.toInt().coerceAtLeast(1)
            is String -> rawDelta.toIntOrNull()?.coerceAtLeast(1) ?: 1
            else -> 1
        }
        val target = synchronized(stack) {
            if (stack.size <= 1) return JSONObject().put(
                "errMsg",
                "navigateBack:fail cannot navigate back at first page.",
            )
            val index = (stack.size - 1 - delta).coerceAtLeast(0)
            stack[index]
        }
        val targetIndex = synchronized(stack) { stack.indexOf(target) }
        if (targetIndex < 0) {
            return JSONObject().put(
                "errMsg",
                "navigateBack:fail cannot navigate back at first page.",
            )
        }
        val popped = takeViewsAbove(targetIndex)
        main.post {
            if (disposed) {
                for (view in popped) view.dispose()
                return@post
            }
            openPage(target, "navigateBack")
            // The target comes back from the left while the popped page
            // leaves to the right.
            viewFor(target.webviewId)?.slideBack(SLIDE_MS)
            val parent = container
            for (view in popped) {
                if (parent == null) {
                    view.dispose()
                } else {
                    // The popped page slides off to the right, revealing
                    // the page underneath the way a pop does.
                    view.raise(parent)
                    view.slideOut(SLIDE_MS) { view.dispose() }
                }
            }
        }
        return JSONObject().put("errMsg", "navigateBack:ok")
    }

    @Synchronized
    private fun routeReplace(
        url: String,
        type: String,
    ): JSONObject {
        val parsed = parseRouteUrl(url)
        if (parsed == null || !bundle.pages.contains(parsed.first)) {
            return JSONObject().put(
                "errMsg",
                "$type:fail page \"${parsed?.first ?: url}\" is not found",
            )
        }
        val (route, query) = parsed
        if (type == "switchTab") return switchTab(route, query)

        val outgoing = ArrayList<WechatViewHost>()
        val outgoingIds = ArrayList<Int>()
        val entry = synchronized(stack) {
            // `redirectTo` / `reLaunch` replace the document, so the pages they
            // close are gone for good and drop out of the tab cache.
            for ((id, view) in views) {
                outgoingIds.add(id)
                outgoing.add(view)
            }
            views.clear()
            stack.clear()
            tabRouteIds.clear()
            val created = PageEntry(route, nextWebviewId++, query)
            stack.add(created)
            created
        }
        main.post {
            if (!disposed) {
                retireOutgoing(outgoing, outgoingIds)
                openPage(entry, type)
            }
        }
        return JSONObject().put("errMsg", "$type:ok")
    }

    /**
     * `switchTab`: bring a cached tab back, or load it for the first time.
     *
     * WeChat keeps every tab page alive. Reusing its webviewId means the
     * service finds the existing page instance and runs `onHide`/`onShow`
     * instead of `onLoad`, so the tab keeps its scroll position and data and
     * appears instantly. Only the first visit to a tab loads a document; the
     * host draws its loading over that one until the page paints.
     */
    private fun switchTab(route: String, query: JSONObject): JSONObject {
        val outgoing = ArrayList<WechatViewHost>()
        val outgoingIds = ArrayList<Int>()
        var entry: PageEntry? = null
        var reuse = false
        synchronized(stack) {
            if (disposed) {
                return JSONObject().put("errMsg", "switchTab:fail host is disposed")
            }
            for (page in stack) {
                val view = views[page.webviewId] ?: continue
                outgoing.add(view)
                outgoingIds.add(page.webviewId)
            }
            stack.clear()
            val cached = tabRouteIds[route]
            if (cached != null && views[cached] != null) {
                entry = PageEntry(route, cached, query)
                reuse = true
            } else {
                val id = nextWebviewId++
                tabRouteIds[route] = id
                entry = PageEntry(route, id, query)
            }
            stack.add(entry!!)
        }
        val target = entry ?: return JSONObject().put("errMsg", "switchTab:fail")
        main.post {
            if (!disposed) {
                if (reuse) {
                    showTab(target, outgoing, outgoingIds)
                } else {
                    retireOutgoing(outgoing, outgoingIds)
                    openPage(target, "switchTab")
                }
            }
        }
        return JSONObject().put("errMsg", "switchTab:ok")
    }

    /**
     * Main thread only. Re-show a cached tab page. There is nothing to load: the
     * document is already rendered, and the service only has to run `onShow`.
     */
    private fun showTab(
        entry: PageEntry,
        others: List<WechatViewHost>,
        otherIds: List<Int>,
    ) {
        if (!isTop(entry.webviewId)) return
        // A cached tab is already rendered, so a transition still loading is
        // over: settle its frame and clear its loading before showing this one.
        cancelLoading(entry.route, entry.webviewId)
        // `switchTab` closes every non-tab page above the entry.
        for (index in others.indices) {
            if (!isCached(otherIds[index])) {
                dropView(otherIds[index], others[index])
            }
        }
        val cached = synchronized(stack) { HashMap(tabRouteIds) }
        for (id in cached.values) {
            if (id != entry.webviewId) viewFor(id)?.hide()
        }
        viewFor(entry.webviewId)?.show(container)
        deliverRoute(entry, "switchTab")
        listener.onNavigation(entry.route, entry.webviewId)
    }

    /**
     * Main thread only. Retire the pages a transition replaces. They keep their
     * last frame on screen (touches blocked) until the incoming page paints, so
     * the host loading floats over the page the user was on. Then a cached tab
     * is parked, with its DOM and state intact, and everything else is
     * disposed.
     */
    private fun retireOutgoing(outgoing: List<WechatViewHost>, ids: List<Int>) {
        finishRetiring()
        val parent = container
        if (parent == null) {
            for (index in outgoing.indices) dropView(ids[index], outgoing[index])
            return
        }
        for (index in outgoing.indices) {
            val view = outgoing[index]
            view.hold(parent)
            retiring.add(Retiring(view, ids[index]))
        }
    }

    /** Main thread only. Keep the retired frames above the view that replaced them. */
    private fun raiseRetiring() {
        val parent = container ?: return
        for (item in retiring) item.view.hold(parent)
    }

    /**
     * Main thread only. The loading is over: park every retired tab page and
     * dispose the pages the transition closed.
     */
    private fun finishRetiring() {
        if (retiring.isEmpty()) return
        val items = retiring.toList()
        retiring.clear()
        for (item in items) {
            if (isCached(item.webviewId) && viewFor(item.webviewId) === item.view) {
                item.view.hide()
            } else {
                dropView(item.webviewId, item.view)
            }
        }
    }

    /**
     * Main thread only. Tell the host to draw its loading over the container
     * until this page paints. The fallback covers a page that never reports a
     * frame (a broken bundle, a lost route), so the loading cannot stick.
     */
    private fun beginLoading(entry: PageEntry) {
        val token = ++loadingToken
        loadingId = entry.webviewId
        listener.onPageLoading(entry.route, entry.webviewId)
        main.postDelayed({
            if (!disposed && loadingToken == token && loadingId == entry.webviewId) {
                endLoading(entry.webviewId)
            }
        }, LOADING_FALLBACK_MS)
    }

    /** Main thread only. The page painted (or gave up): clear the loading. */
    private fun endLoading(webviewId: Int) {
        if (loadingId != webviewId) return
        loadingId = 0
        finishRetiring()
        val route = synchronized(stack) {
            stack.firstOrNull { it.webviewId == webviewId }?.route
        } ?: ""
        listener.onPagePainted(route, webviewId)
    }

    /**
     * Main thread only. The page now on screen is already rendered (a cached
     * tab, or a view coming back from the stack), so a load that was still in
     * flight is no longer covering anything.
     */
    private fun cancelLoading(route: String, webviewId: Int) {
        if (loadingId == 0) return
        loadingId = 0
        loadingToken += 1
        finishRetiring()
        listener.onPagePainted(route, webviewId)
    }

    private fun viewFor(webviewId: Int): WechatViewHost? = views[webviewId]

    /** The page on top of the stack, i.e. the one the keyboard belongs to. */
    private fun topView(): WechatViewHost? {
        val id = synchronized(stack) { stack.lastOrNull()?.webviewId ?: 0 }
        return if (id == 0) null else views[id]
    }

    private fun isCached(webviewId: Int): Boolean =
        synchronized(stack) { tabRouteIds.values.contains(webviewId) }

    private fun isTop(webviewId: Int): Boolean =
        synchronized(stack) { stack.lastOrNull()?.webviewId == webviewId }

    /** Main thread only. Forget a view and tear it down. */
    private fun dropView(webviewId: Int, view: WechatViewHost) {
        if (views[webviewId] === view) views.remove(webviewId)
        view.dispose()
    }

    /** A page kept on screen under the host loading until its successor paints. */
    private data class Retiring(
        val view: WechatViewHost,
        val webviewId: Int,
    )

    private fun parseRouteUrl(raw: String): Pair<String, JSONObject>? {
        var url = raw.trim()
        if (url.isEmpty()) return null
        if (url.startsWith("/")) url = url.substring(1)
        val queryIndex = url.indexOf('?')
        var route = if (queryIndex >= 0) url.substring(0, queryIndex) else url
        route = route.trim()
            .removePrefix("./")
            .removeSuffix(".html")
        if (route.isEmpty()) return null
        val query = JSONObject()
        if (queryIndex >= 0) {
            for (pair in url.substring(queryIndex + 1).split("&")) {
                if (pair.isEmpty()) continue
                val equals = pair.indexOf('=')
                val key = if (equals >= 0) pair.substring(0, equals) else pair
                val value = if (equals >= 0) pair.substring(equals + 1) else ""
                query.put(decode(key), decode(value))
            }
        }
        return route to query
    }

    private fun decode(value: String): String = try {
        URLDecoder.decode(value, Charsets.UTF_8.name())
    } catch (_: Exception) {
        value
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            main.post(block)
        }
    }

    internal companion object {
        const val ACK_DELAY_MS = 10L

        /** The `openType` of the entry page, which the starting card covers. */
        const val OPEN_TYPE_LAUNCH = "appLaunch"

        /** `navigateTo` pushes a page: it slides in, it does not show loading. */
        const val OPEN_TYPE_NAVIGATE = "navigateTo"

        /** How long the Cupertino-style push/pop slide runs. */
        const val SLIDE_MS = 300L

        /** How far the page under a push steps left, matching the push motion. */
        const val EDGE_PARALLAX = 0.3f

        /** A drag past this fraction of the width completes the pop. */
        const val EDGE_COMMIT_FRACTION = 0.35f

        /** Or a fling faster than this many widths per second. */
        const val EDGE_FLING_FRACTION = 1.5f

        /**
         * How long the host loading may cover a page that never reports
         * `painted`.
         */
        const val LOADING_FALLBACK_MS = 2_500L

        /**
         * The service-side `jsbridge:SYNC` for a view that published its own.
         *
         * `WAWebview.js` sends `{enableNTrans, id, extra}`, and with native
         * transport off `id` is `undefined`. WAService treats the second
         * argument of `subscribeHandler` as the client id when the payload has
         * none, but both native hosts pass an id list there, so the host stamps
         * the source webview id into the payload exactly like the entry
         * handshake in `onReady` does.
         */
        internal fun syncPayload(payload: Any?, webviewId: Int): JSONObject {
            val sync = if (payload is JSONObject) JSONObject(payload.toString()) else JSONObject()
            if (!sync.has("id") || sync.isNull("id")) sync.put("id", webviewId)
            return sync
        }
    }
}
