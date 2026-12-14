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
    private val permissions: WechatPermissionHandler? = null,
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

    /**
     * The real sandbox behind `wx.getFileSystemManager()`. The base library
     * keeps the API shape and parameter validation; each operation reaches this
     * dispatcher as an individual invoke (`readFileSync`, `mkdirSync`, ...).
     */
    private val files = WechatFileSystem(context, bundle.appId)
    // The service and view JavaScript interfaces call in on different threads;
    // a concurrent map keeps relay reads safe while the main thread opens/closes
    // pages. Iteration is weakly consistent, which is what the relay wants.
    private val views = java.util.concurrent.ConcurrentHashMap<Int, WechatViewHost>()
    private val stack = ArrayList<PageEntry>()

    /**
     * `wx.request` / `wx.uploadFile` / `wx.downloadFile` never touch a DOM:
     * the service realm invokes `create...Task` and waits for a
     * `on...TaskStateChange` publish. The network layer owns those tasks and
     * delivers their state back to the service WebView.
     */
    private val network = WechatNetwork(context) { event, payload ->
        service?.deliver(event, payload, emptyList())
    }

    /**
     * The device APIs the client itself answers: vibration, clipboard, the
     * screen, the battery and the live network state. They share the service
     * publish channel so `onNetworkStatusChange` reaches `wx.onNetworkStatusChange`.
     */
    private val device = WechatDevice(context, container) { event, payload ->
        service?.deliver(event, payload, emptyList())
    }

    /**
     * `wx.getLocation`, `wx.getFuzzyLocation`, the continuous
     * `wx.startLocationUpdate` / `wx.stopLocationUpdate` and `wx.openLocation`.
     * The one-shot fixes and the update stream publish `onLocationChange` /
     * `onLocationChangeError` through the same service channel.
     */
    private val location = WechatLocation(context, permissions) { event, payload ->
        service?.deliver(event, payload, emptyList())
    }

    /**
     * `wx.createInnerAudioContext`, the background player, the recorder and the
     * legacy voice APIs. The players and the recorder are real platform media
     * objects; their state changes are published as `onAudioStateChange`,
     * `onBackgroundAudioStateChange`, `onRecorderStateChange` and
     * `onVoicePlayEnd`.
     */
    private val audio = WechatAudio(context, bundle.appId, permissions) { event, payload ->
        service?.deliver(event, payload, emptyList())
    }

    /**
     * Camera operations waiting for the page's WebRTC component to answer.
     *
     * `createCameraContext().takePhoto()` reaches native as an `operateCamera`
     * invoke. The page owns the stream (a `<video>` fed by `getUserMedia`), so
     * the bridge forwards the operation to that page and keeps the caller's
     * `invokeHandler` callback id here until the page publishes
     * `onOperateCameraCallback`.
     *
     * The real-device runtime does not allocate a `cid`: only the DevTools
     * branch (`W.gm`) does. The operation and its answer both carry the
     * component's `cameraId`, so operations are queued per camera and answered
     * in order.
     */
    private data class PendingCameraOperation(
        val callbackId: String,
        val type: String,
    )

    private val cameraOperations =
        java.util.concurrent.ConcurrentHashMap<
            String,
            java.util.concurrent.ConcurrentLinkedQueue<PendingCameraOperation>
        >()

    /** The page that currently owns each inserted `<camera>`. */
    private val cameraPages = java.util.concurrent.ConcurrentHashMap<String, Int>()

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
    /**
     * Whether the page background the Mini Program last set is dark, so the
     * host's own toasts and dialogs can follow the app's theme instead of
     * assuming a light page. Updated by `wx.setBackgroundColor`, which NOVAX
     * calls on every `onShow` with the colour of the current theme.
     */
    private var overlayDark = false
    // Written on the main thread; read by network worker threads publishing a
    // task's state, so it must be volatile.
    @Volatile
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
        device.start()
    }

    fun getPageStack(): List<Pair<String, Int>> = synchronized(stack) {
        stack.map { it.route to it.webviewId }
    }

    fun dispose() {
        if (disposed) return
        disposed = true
        WechatMediaPicker.cancelAll()
        WechatLocationPicker.cancelAll()
        synchronized(stack) {
            stack.clear()
            tabRouteIds.clear()
        }
        runOnMain {
            for (item in retiring) item.view.dispose()
            retiring.clear()
            for (view in views.values) view.dispose()
            views.clear()
            cameraPages.clear()
            cameraOperations.clear()
            loadingId = 0
            loadingToken += 1
            (container as? WechatPageContainer)?.edgeBackListener = null
            dragTop = null
            dragBelow = null
        }
        service?.dispose()
        service = null
        network.dispose()
        files.dispose()
        device.dispose()
        location.dispose()
        audio.dispose()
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
            if (event == "cameraInserted") {
                val cameraId = (payload as? JSONObject)
                    ?.opt("cameraId")?.toString().orEmpty()
                if (cameraId.isNotEmpty()) cameraPages[cameraId] = webviewId
            } else if (event == "cameraRemoved") {
                val cameraId = (payload as? JSONObject)
                    ?.opt("cameraId")?.toString().orEmpty()
                if (cameraId.isNotEmpty()) cameraPages.remove(cameraId)
            }
            if (name == "custom_event_onOperateCameraCallback") {
                answerCameraOperation(payload)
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
                permissions = permissions,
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

        // `<input>` / `<textarea>` are real DOM controls in the page: the web
        // component set handles them entirely inside the WebView, so no native
        // input API reaches this dispatcher.

        return when (api) {
            "getSystemInfo", "getSystemInfoSync", "getSystemInfoAsync" -> systemInfo(api, args)

            "getWindowInfo" -> windowInfo()

            "getMenuButtonBoundingClientRect" -> menuButtonRect()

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

            // `wx.getFileSystemManager()` and the `wx.saveFile` family. The base
            // library performs the parameter checks and permission rules, so
            // every call that arrives here is a real sandbox operation.
            in WechatFileSystem.APIS -> files.handle(api, args)

            // Vibration, clipboard, screen, battery and the live network state.
            in WechatDevice.APIS -> device.handle(api, args)

            // Real location: a fresh fix, a fuzzy city pair, the continuous
            // update stream and the system map. These APIs ask the embedder for
            // `scope.userLocation` first and answer asynchronously afterwards.
            in WechatLocation.APIS -> location.handle(api, args) { result ->
                if (view != null) {
                    view.invokeCallback(callbackId, result)
                } else {
                    service?.invokeCallback(callbackId, result)
                }
            }

            // Real audio: inner audio contexts, the background player, the
            // recorder and the legacy voice APIs. The recorder asks for the
            // microphone through the embedder before it opens the device.
            in WechatAudio.APIS -> audio.handle(api, args) { result ->
                if (view != null) {
                    view.invokeCallback(callbackId, result)
                } else {
                    service?.invokeCallback(callbackId, result)
                }
            }

            // `wx.chooseLocation` opens the shared Tencent map picker in a
            // host-owned activity. It answers asynchronously, like the media
            // pickers; the locate button calls the same real `getLocation`.
            // `choosePoi` stays `fail not supported` (it has no map).
            "chooseLocation" -> {
                val launch: () -> Unit = {
                    if (!disposed) {
                        val request = WechatLocationPicker.fromArgs(
                            api,
                            args,
                            locate = { answer ->
                                // The locate button must not open QChat's allow
                                // sheet behind the full-screen map, where nobody
                                // can see it. The sheet already ran before the
                                // picker opened; if the permission is still
                                // missing, say so honestly.
                                if (WechatLocationPicker.canLocate(context)) {
                                    location.handle(
                                        "getLocation",
                                        JSONObject().put("type", "gcj02"),
                                    ) { result -> answer(result) }
                                } else {
                                    answer(
                                        JSONObject().put(
                                            "errMsg",
                                            "getLocation:fail auth deny",
                                        ),
                                    )
                                }
                            },
                            autoLocate = WechatLocationPicker.canLocate(context),
                        )
                        WechatLocationPicker.request(context, request) { result ->
                            if (view != null) {
                                view.invokeCallback(callbackId, result)
                            } else {
                                service?.invokeCallback(callbackId, result)
                            }
                        }
                    }
                }
                // Ask while the host's own dialog is on top, not behind the map.
                val handler = permissions
                if (handler == null || WechatLocationPicker.canLocate(context)) {
                    launch()
                } else {
                    handler.request(WechatPermissionHandler.LOCATION) { _ -> launch() }
                }
                null
            }

            // `<camera>` runs on `getUserMedia` inside the page. The camera
            // context's operations are forwarded to that page and answered
            // from its `onOperateCameraCallback` publish, so `takePhoto` and
            // the recorder produce real files instead of an immediate `ok`.
            "operateCamera" -> operateCamera(args, callbackId)

            "base64ToTempFilePath" -> base64ToTempFilePath(args)

            // WeChat's permission sheet for a Mini Program scope. The camera
            // and microphone scopes go through the embedder's dialog; the
            // WebView asks for the operating-system permission when the page
            // actually opens the device.
            "authorize" -> authorize(args, callbackId)

            "getSetting" -> JSONObject()
                .put("errMsg", "getSetting:ok")
                .put("authSetting", JSONObject())

            "getPermissionBytes" -> JSONObject()
                .put("errMsg", "getPermissionBytes:ok")
                .put("data", JSONArray())

            // The window background behind the page: what a bounce reveals and
            // what a light/dark switch repaints (NOVAX calls it on every
            // `onShow`). Both the container and every live page take it, so a
            // page that is still on screen during a transition matches too.
            "setBackgroundColor" -> setWindowBackground(args)

            // `wx.showToast` / `wx.showLoading` / `wx.showModal` are native
            // sheets in WeChat. This host has no native layer above the page,
            // so `__qchatUI` draws them inside the page. Answering `ok` without
            // drawing anything made every result NOVAX reports - an order placed,
            // an order rejected for an insufficient balance - look like a dead
            // button.
            "showToast", "hideToast", "showLoading", "hideLoading" ->
                overlay(api, args, view)

            "showModal" -> {
                val target = view ?: topView()
                if (target == null) {
                    JSONObject().put("errMsg", "showModal:fail no page")
                } else {
                    // `null` keeps the base library's callback: the overlay
                    // answers it through `__qchatDialog` once the user chooses.
                    target.ui("modal", overlayOptions(args, callbackId))
                    null
                }
            }

            // The overlay's answer to `wx.showModal`, sent with the callback id
            // `showModal` handed it. This is what resolves the caller's
            // `success` callback with `confirm` / `cancel`.
            "__qchatDialog" -> {
                val callback = args.optString("callback")
                val result = JSONObject()
                    .put("errMsg", "showModal:ok")
                    .put("confirm", args.optBoolean("confirm"))
                    .put("cancel", args.optBoolean("cancel"))
                // The dialogue was opened by `wx.showModal` in the service
                // realm, so the id it carries belongs to the service's callback
                // table - not to the view that drew the overlay.
                if (callback.isNotEmpty()) service?.invokeCallback(callback, result)
                JSONObject().put("errMsg", "__qchatDialog:ok")
            }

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

            // Real network tasks. The create call answers with the task id the
            // base library stores, and the completion/progress state arrives
            // later as an `on...TaskStateChange` service event.
            "createRequestTask", "createRequestTaskAsync",
            "createCellularNetworkRequestTaskAsync" ->
                network.create(WechatNetwork.Kind.REQUEST, api, args)

            "createDownloadTask", "createDownloadTaskAsync" ->
                network.create(WechatNetwork.Kind.DOWNLOAD, api, args)

            "createUploadTask", "createUploadTaskAsync" ->
                network.create(WechatNetwork.Kind.UPLOAD, api, args)

            "operateRequestTask", "operateDownloadTask", "operateUploadTask" ->
                network.operate(api, args)

            // Nothing else is implemented natively. Answering `ok` here used to
            // make an unimplemented API look successful (`wx.connectSocket`,
            // `wx.openDocument`, `wx.unzip`, ...), so the Mini Program believed
            // it had opened a socket or unzipped a file when nothing happened.
            // WeChat's own failure shape is `fail <reason>`; the Base Library
            // turns it into the `fail` callback.
            else -> JSONObject().put("errMsg", "$api:fail not supported")
        }
    }

    /**
     * `wx.setBackgroundColor`: validate the literals the way WeChat does and
     * repaint the container and every live page.
     */
    private fun setWindowBackground(args: JSONObject): JSONObject {
        val color = windowColor(args.optString("backgroundColor"))
            ?: return JSONObject().put("errMsg", "setBackgroundColor:fail invalid color")
        val top = args.optString("backgroundColorTop")
        val bottom = args.optString("backgroundColorBottom")
        if (
            (top.isNotEmpty() && windowColor(top) == null) ||
            (bottom.isNotEmpty() && windowColor(bottom) == null)
        ) {
            return JSONObject().put("errMsg", "setBackgroundColor:fail invalid color")
        }
        runOnMain {
            container?.setBackgroundColor(color)
            for (view in views.values) view.setWindowBackground(color)
        }
        // The host's own toasts and dialogs follow the app's theme.
        overlayDark = luminance(color) < 0.5
        return JSONObject().put("errMsg", "setBackgroundColor:ok")
    }

    /** Relative luminance of an ARGB colour, 0 (black) to 1 (white). */
    private fun luminance(color: Int): Double {
        fun channel(value: Int): Double {
            val channel = value / 255.0
            return if (channel <= 0.03928) channel / 12.92 else Math.pow((channel + 0.055) / 1.055, 2.4)
        }
        val red = channel(android.graphics.Color.red(color))
        val green = channel(android.graphics.Color.green(color))
        val blue = channel(android.graphics.Color.blue(color))
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue
    }

    // ---- host overlays (toast, loading, modal) ------------------------------

    /**
     * `wx.showToast` / `wx.showLoading` and their hide calls: draw on the page
     * that asked, or on the page on top when the service asked, and answer `ok`.
     */
    private fun overlay(api: String, args: JSONObject, view: WechatViewHost?): JSONObject {
        val method = when (api) {
            "showToast" -> "toast"
            "hideToast" -> "hideToast"
            "showLoading" -> "loading"
            else -> "hideLoading"
        }
        (view ?: topView())?.ui(method, overlayOptions(args, null))
        return JSONObject().put("errMsg", "$api:ok")
    }

    /**
     * The subset of a `wx.showToast` / `wx.showModal` argument object the
     * overlay understands, plus the callback id a dialog answers with.
     */
    private fun overlayOptions(args: JSONObject, callbackId: String?): JSONObject {
        val options = JSONObject()
        for (key in listOf(
            "title",
            "content",
            "cancelText",
            "confirmText",
            "cancelColor",
            "confirmColor",
        )) {
            val value = args.opt(key)
            if (value != null && value != JSONObject.NULL) options.put(key, value)
        }
        if (args.has("duration")) options.put("duration", args.opt("duration"))
        if (args.has("mask")) options.put("mask", args.optBoolean("mask"))
        if (args.has("showCancel")) options.put("showCancel", args.optBoolean("showCancel"))
        if (callbackId != null) options.put("callback", callbackId)
        options.put("dark", overlayDark)
        return options
    }

    /** `#RGB` / `#RRGGBB` to ARGB, or null when the literal is not a colour. */
    private fun windowColor(hex: String): Int? {
        val digits = hex.trim().removePrefix("#")
        if (!Regex("^([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$").matches(digits)) return null
        return WechatViewHost.pageColor(hex.trim())
    }

    // ---- camera -------------------------------------------------------------

    /**
     * Forward a `wx.createCameraContext()` operation to the page that owns the
     * stream.
     *
     * The page's `<camera>` component is the one holding the `getUserMedia`
     * track, so `takePhoto`/`startRecord`/`stopRecord` are executed there and
     * answered through `onOperateCameraCallback`. Returning null keeps the
     * caller's `invokeHandler` callback pending until that publish arrives.
     */
    private fun operateCamera(args: JSONObject, callbackId: String): JSONObject? {
        val type = args.optString("type")
        val cameraId = args.opt("cameraId")?.toString().orEmpty()
        if (cameraId.isEmpty()) {
            return JSONObject().put("errMsg", "operateCamera:fail no camera")
        }
        // Prefer the page that published `cameraInserted` for this id; a page
        // covered by a `navigateTo` still owns its camera context. Fall back to
        // the visible page for an operation that raced the insert event.
        val target = cameraPages[cameraId]?.let { views[it] } ?: topView()
            ?: return JSONObject().put("errMsg", "operateCamera:fail no camera")
        when (type) {
            "takePhoto", "startRecord", "stopRecord" -> {
                cameraOperations
                    .computeIfAbsent(cameraId) {
                        java.util.concurrent.ConcurrentLinkedQueue<PendingCameraOperation>()
                    }
                    .add(PendingCameraOperation(callbackId = callbackId, type = type))
                target.deliver("operateCamera", args)
                return null
            }
            "listenFrameChange", "closeFrameChange" ->
                // The web target streams frames inside the page and cannot put
                // an ImageBitmap across the JSON bridge. Say so instead of
                // answering `ok` while never calling the listener.
                return JSONObject().put("errMsg", "operateCamera:fail not supported")

            else -> {
                target.deliver("operateCamera", args)
                return JSONObject().put("errMsg", "operateCamera:ok")
            }
        }
    }

    /**
     * Resolve a forwarded camera operation from the page's publish.
     *
     * The runtime's completion funnel (`Z` in `WAService.js`) is called with the
     * invoke name — `operateCamera` — and only routes the answer to `success`
     * when `errMsg` starts with `operateCamera:ok`. The operation's own name
     * (`takePhoto:ok`, ...) is the DevTools path, which does not go through that
     * funnel, so it must not be used here.
     */
    private fun answerCameraOperation(payload: Any?) {
        val data = payload as? JSONObject ?: return
        val cameraId = data.opt("cameraId")?.toString().orEmpty()
        val queue = cameraOperations[cameraId] ?: return
        val operation = queue.poll() ?: return
        if (queue.isEmpty()) cameraOperations.remove(cameraId, queue)
        val result = JSONObject()
        when (operation.type) {
            "startRecord" -> result.put("errMsg", "operateCamera:ok")

            "takePhoto" -> {
                val image = decodeBase64(data.optString("imageData"))
                val path = image?.let { writeTempFile(it, "jpg") }
                if (image == null || path == null) {
                    result.put("errMsg", "operateCamera:fail encode failed")
                } else {
                    result.put("errMsg", "operateCamera:ok")
                    result.put("tempImagePath", path)
                    imageSize(image)?.let { (width, height) ->
                        result.put("width", width).put("height", height)
                    }
                }
            }

            "stopRecord" -> {
                val video = decodeBase64(data.optString("videoData"))
                val videoPath = video?.let { writeTempFile(it, videoExtension(it)) }
                val thumb = decodeBase64(data.optString("imageData"))
                    ?.let { writeTempFile(it, "jpg") }
                if (videoPath == null) {
                    result.put("errMsg", "operateCamera:fail encode failed")
                } else {
                    result.put("errMsg", "operateCamera:ok")
                    result.put("tempVideoPath", videoPath)
                    if (thumb != null) result.put("tempThumbPath", thumb)
                }
            }

            else -> result.put("errMsg", "operateCamera:ok")
        }
        service?.invokeCallback(operation.callbackId, result)
    }

    /**
     * `base64ToTempFilePath`: what the runtime calls after a web camera capture
     * to turn the data URL body into a real temp file. It is also a public API
     * on the web target, so both paths share this implementation.
     */
    private fun base64ToTempFilePath(args: JSONObject): JSONObject {
        val bytes = decodeBase64(args.optString("base64Data"))
        val fileType = args.optString("fileType").ifEmpty { "jpg" }
        val path = bytes?.let { writeTempFile(it, fileExtension(fileType)) }
        return if (path == null) {
            JSONObject().put("errMsg", "base64ToTempFilePath:fail invalid base64")
        } else {
            JSONObject()
                .put("errMsg", "base64ToTempFilePath:ok")
                .put("tempFilePath", path)
        }
    }

    /**
     * `wx.authorize` for the scopes this host can actually grant: camera,
     * microphone and location. Every other scope is answered `ok` — the base
     * library keeps them for APIs the host does not implement, and refusing
     * here would break unrelated flows.
     */
    private fun authorize(args: JSONObject, callbackId: String): JSONObject? {
        val permission = when (args.optString("scope")) {
            "scope.camera" -> WechatPermissionHandler.CAMERA
            "scope.record" -> WechatPermissionHandler.MICROPHONE
            "scope.userLocation" -> WechatPermissionHandler.LOCATION
            else -> null
        } ?: return JSONObject().put("errMsg", "authorize:ok")
        val handler = permissions
            ?: return JSONObject().put("errMsg", "authorize:fail no permission handler")
        handler.request(permission) { granted ->
            service?.invokeCallback(
                callbackId,
                if (granted) {
                    JSONObject().put("errMsg", "authorize:ok")
                } else {
                    JSONObject().put("errMsg", "authorize:fail auth deny")
                },
            )
        }
        return null
    }

    private fun decodeBase64(data: String): ByteArray? {
        if (data.isEmpty()) return null
        // The web camera posts a full data URL for some captures and the bare
        // body for others; both reach the same temp file.
        val body = if (data.startsWith("data:")) {
            val comma = data.indexOf(',')
            if (comma < 0) return null else data.substring(comma + 1)
        } else {
            data
        }
        if (body.isEmpty()) return null
        return try {
            android.util.Base64.decode(body, android.util.Base64.DEFAULT)
                .takeIf { it.isNotEmpty() }
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    /** Write bytes under the temp prefix and return the page-origin URL. */
    private fun writeTempFile(bytes: ByteArray, extension: String): String {
        val name = "camera-${java.util.UUID.randomUUID()}.$extension"
        val dir = WechatRuntimeAssets.tempDir(context)
        java.io.File(dir, name).writeBytes(bytes)
        return WechatRuntimeAssets.tempUrl(name)
    }

    private fun imageSize(bytes: ByteArray): Pair<Int, Int>? {
        val options = android.graphics.BitmapFactory.Options().apply {
            inJustDecodeBounds = true
        }
        android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        return if (options.outWidth > 0) options.outWidth to options.outHeight else null
    }

    /**
     * `stopRecord` hands back the recorder's mime result, not its name: WebM on
     * Chromium, MP4 on WebKit. The temp file's extension drives the MIME type
     * the page's asset loader serves, so sniff the EBML magic instead of
     * assuming one container.
     */
    private fun videoExtension(bytes: ByteArray): String =
        if (bytes.size >= 4 &&
            bytes[0] == 0x1A.toByte() &&
            bytes[1] == 0x45.toByte() &&
            bytes[2] == 0xDF.toByte() &&
            bytes[3] == 0xA3.toByte()
        ) {
            "webm"
        } else {
            "mp4"
        }

    private fun fileExtension(fileType: String): String = when (fileType) {
        "jpg", "jpeg" -> "jpg"
        "png" -> "png"
        "webm" -> "webm"
        "mp4" -> "mp4"
        "wav" -> "wav"
        "mp3" -> "mp3"
        "json" -> "json"
        "txt" -> "txt"
        else -> fileType.lowercase().filter { it.isLetterOrDigit() }.ifEmpty { "bin" }
    }

    /**
     * `getSystemInfo` / `getSystemInfoSync` / `getSystemInfoAsync`.
     *
     * The Base Library's `wx.getDeviceInfo`, `wx.getWindowInfo`,
     * `wx.getAppBaseInfo`, `wx.getSystemSetting` and `wx.getAppAuthorizeSetting`
     * all funnel through this call. The first three pass a `type` that names a
     * whole group and read the flat reply; the last two pass a single property
     * name (`wifiEnabled`, `cameraAuthorized`, ...) and read `reply[type]`, so
     * that shape has to be answered separately.
     */
    private fun systemInfo(api: String, args: JSONObject): JSONObject {
        val metrics = context.resources.displayMetrics
        val density = if (metrics.density > 0f) metrics.density else 1f
        val width = metrics.widthPixels / density
        val height = metrics.heightPixels / density
        val statusBar = statusBarHeight()
        val system = "Android " + Build.VERSION.RELEASE
        val info = JSONObject()
            .put("errMsg", "$api:ok")
            .put("brand", Build.BRAND)
            .put("model", Build.MODEL)
            .put("pixelRatio", density)
            .put("screenWidth", width)
            .put("screenHeight", height)
            .put("windowWidth", width)
            .put("windowHeight", height)
            .put("statusBarHeight", statusBar)
            .put("screenTop", statusBar)
            .put("language", "zh_CN")
            .put("version", "8.0.0")
            .put("system", system)
            .put("platform", "android")
            .put("fontSizeSetting", 16)
            .put("SDKVersion", WechatRuntimeManifest.VERSION)
            .put("benchmarkLevel", 1)
            .put("theme", theme())
            .put("abi", Build.SUPPORTED_ABIS.firstOrNull().orEmpty())
            .put("deviceAbi", Build.SUPPORTED_ABIS.joinToString(","))
            .put("cpuType", Build.SUPPORTED_ABIS.firstOrNull().orEmpty())
            .put("memorySize", memorySizeMb())
            .put("deviceOrientation", device.settingValue("deviceOrientation"))
            .put("wifiEnabled", device.settingValue("wifiEnabled"))
            .put("bluetoothEnabled", device.settingValue("bluetoothEnabled"))
            .put("locationEnabled", device.settingValue("locationEnabled"))
            .put("albumAuthorized", device.settingValue("albumAuthorized"))
            .put("bluetoothAuthorized", device.settingValue("bluetoothAuthorized"))
            .put("cameraAuthorized", device.settingValue("cameraAuthorized"))
            .put("locationAuthorized", device.settingValue("locationAuthorized"))
            .put("locationReducedAccuracy", device.settingValue("locationReducedAccuracy"))
            .put("microphoneAuthorized", device.settingValue("microphoneAuthorized"))
            .put("notificationAlertAuthorized", device.settingValue("notificationAlertAuthorized"))
            .put("notificationAuthorized", device.settingValue("notificationAuthorized"))
            .put("notificationBadgeAuthorized", device.settingValue("notificationBadgeAuthorized"))
            .put("notificationSoundAuthorized", device.settingValue("notificationSoundAuthorized"))
            .put("phoneCalendarAuthorized", device.settingValue("phoneCalendarAuthorized"))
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
        val type = args.optString("type")
        val grouped = type.isEmpty() ||
            type == "deviceInfo" ||
            type == "windowInfo" ||
            type == "appBaseInfo"
        if (!grouped) {
            // A single `getSystemSetting` / `getAppAuthorizeSetting` probe.
            return JSONObject().put("errMsg", "$api:ok").put(type, device.settingValue(type))
        }
        return info
    }

    private fun theme(): String {
        val mode = context.resources.configuration.uiMode and
            android.content.res.Configuration.UI_MODE_NIGHT_MASK
        return if (mode == android.content.res.Configuration.UI_MODE_NIGHT_YES) {
            "dark"
        } else {
            "light"
        }
    }

    private fun memorySizeMb(): Long = try {
        val info = android.app.ActivityManager.MemoryInfo()
        val manager = context.getSystemService(Context.ACTIVITY_SERVICE)
            as? android.app.ActivityManager
        manager?.getMemoryInfo(info)
        info.totalMem / (1024 * 1024)
    } catch (_: Exception) {
        0L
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
        cameraPages.entries.removeIf { it.value == webviewId }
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
