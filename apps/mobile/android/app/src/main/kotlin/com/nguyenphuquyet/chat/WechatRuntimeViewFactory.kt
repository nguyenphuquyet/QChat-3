package com.nguyenphuquyet.chat

import android.content.Context
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.FrameLayout
import com.qchat.miniapp.wechat.WechatRuntimeHost
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.StandardMessageCodec
import io.flutter.plugin.platform.PlatformView
import io.flutter.plugin.platform.PlatformViewFactory
import java.io.File

/**
 * The Android half of the Flutter bridge to the official WeChat runtime.
 *
 * Dart creates a `qchat/miniapp/wechat` view, then calls `start` once its method
 * handler is installed. The platform view owns a [FrameLayout] (whose default
 * layout params are MATCH_PARENT) that [WechatRuntimeHost] attaches its page
 * `WebView`s to. Lifecycle callbacks travel back through a per-view channel.
 */
class WechatRuntimeViewFactory(
    private val messenger: BinaryMessenger,
) : PlatformViewFactory(StandardMessageCodec.INSTANCE) {
    override fun create(
        context: Context,
        viewId: Int,
        args: Any?,
    ): PlatformView = WechatRuntimePlatformView(
        context = context,
        messenger = messenger,
        viewId = viewId,
        args = args as? Map<*, *> ?: emptyMap<String, Any?>(),
    )
}

private class WechatRuntimePlatformView(
    private val context: Context,
    messenger: BinaryMessenger,
    viewId: Int,
    private val args: Map<*, *>,
) : PlatformView {
    private val container = FrameLayout(context).apply {
        // A fresh page stays invisible until its document loads, so this
        // container is what the user sees while a tab or a detail page builds.
        // WeChat shows the Mini Program's own `window.backgroundColor` there,
        // never the platform white. Dart sends the normalised value from
        // `app-config.json`.
        setBackgroundColor(pageBackgroundColor(args["backgroundColor"] as? String))
    }
    private val channel = MethodChannel(messenger, "qchat/miniapp/wechat/$viewId")
    private val main = Handler(Looper.getMainLooper())
    private var host: WechatRuntimeHost? = null

    init {
        channel.setMethodCallHandler { call, result ->
            when (call.method) {
                "start" -> result.success(start())
                "dispose" -> {
                    stop()
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun start(): Boolean {
        if (host != null) return true
        val appId = args["appId"] as? String
        val version = args["version"] as? String
        val versionDir = args["versionDir"] as? String
        if (appId == null || version == null || versionDir == null) {
            emit("onError", mapOf(
                "code" to "LAUNCH_PACKAGE_UNREADABLE",
                "message" to "The platform view was created without an app.",
            ))
            return false
        }

        val created = WechatRuntimeHost(context, File(versionDir), appId, version)
        host = created
        val ok = created.start(container, object : WechatRuntimeHost.Listener {
            override fun onLog(line: String) = emit("onLog", line)

            override fun onError(code: String, message: String) =
                emit("onError", mapOf("code" to code, "message" to message))

            override fun onNavigation(route: String, webviewId: Int) =
                emit(
                    "onNavigation",
                    mapOf("route" to route, "webviewId" to webviewId),
                )

            override fun onPageReady(route: String, webviewId: Int) =
                emit(
                    "onReady",
                    mapOf("route" to route, "webviewId" to webviewId),
                )
        })
        // `start()` only boots the service; Dart hears `onReady` when the entry
        // page document has loaded. Reporting earlier turned every slow first
        // frame into a white screen indistinguishable from a failure.
        return ok
    }

    private fun stop() {
        host?.stop()
        host = null
    }

    private fun emit(method: String, arguments: Any?) {
        main.post { channel.invokeMethod(method, arguments) }
    }

    override fun getView(): View = container

    override fun dispose() {
        stop()
        channel.setMethodCallHandler(null)
    }
}

/**
 * A normalised `#RGB` / `#RRGGBB` literal to an opaque colour, white when the
 * value is absent or malformed. Mirrors the runtime's `WechatViewHost.pageColor`
 * so the platform container and the page agree on the Mini Program's own
 * background.
 */
private fun pageBackgroundColor(hex: String?): Int {
    if (hex == null) return Color.WHITE
    var digits = hex.trim()
    if (!digits.startsWith("#")) return Color.WHITE
    digits = digits.substring(1)
    if (digits.length == 3) {
        digits = digits.map { "$it$it" }.joinToString("")
    }
    if (digits.length != 6 || !digits.all { it.isDigit() || it.lowercaseChar() in 'a'..'f' }) {
        return Color.WHITE
    }
    return try {
        Color.parseColor("#$digits")
    } catch (_: IllegalArgumentException) {
        Color.WHITE
    }
}
