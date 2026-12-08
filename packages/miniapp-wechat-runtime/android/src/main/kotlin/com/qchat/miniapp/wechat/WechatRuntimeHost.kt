package com.qchat.miniapp.wechat

import android.content.Context
import android.view.ViewGroup
import java.io.File

/**
 * Public entry point for the official WeChat runtime tier on Android.
 *
 * ```kotlin
 * val host = WechatRuntimeHost(
 *     context = activity,
 *     bundleRoot = versionDir,       // filesDir/miniapps/apps/<id>/versions/<v>
 *     appId = "com.example.hello",
 *     version = "1.0.0",
 * )
 * host.start(pageContainer, listener)
 * ```
 *
 * [detects] is the runtime-type switch the launcher uses: a bundle whose
 * `manifest.json` says `qchat-miniapp-bundle` goes to this host, while
 * `qchat-view-bundle` packages stay on the existing QuickJS/WebView host.
 *
 * This class is deliberately not a Flutter `PlatformView` yet. The Flutter
 * launcher still opens the old runtime; wiring the view container and the
 * navigation title to Dart is the next slice, once this host has device
 * evidence.
 */
class WechatRuntimeHost(
    context: Context,
    private val bundleRoot: File,
    private val appId: String,
    private val version: String,
    private val permissions: WechatPermissionHandler? = null,
) {
    interface Listener {
        fun onLog(line: String)
        fun onError(code: String, message: String)
        fun onNavigation(route: String, webviewId: Int)

        /**
         * The page document finished loading. The entry page's first call is
         * the signal a launcher should use instead of "start() returned true".
         */
        fun onPageReady(route: String, webviewId: Int)

        /**
         * A fresh document started loading. The host should draw its own
         * loading until [onPagePainted] arrives.
         */
        fun onPageLoading(route: String, webviewId: Int)

        /** The loading page painted its first frame of real content. */
        fun onPagePainted(route: String, webviewId: Int)
    }

    private val appContext = context.applicationContext
    private var bridge: WechatRuntimeBridge? = null

    /**
     * Read and verify the bundle, verify the vendored Base Library, then boot the
     * service and the entry page. Returns false and reports a code when the
     * package or the runtime is not usable.
     */
    fun start(container: ViewGroup?, listener: Listener): Boolean {
        if (bridge != null) return true

        val bundle = try {
            WechatBundle.read(bundleRoot, appId, version)
        } catch (error: WechatBundleException) {
            listener.onError(error.code, error.message)
            return false
        } catch (error: Exception) {
            listener.onError("bundle-invalid", error.message ?: "invalid bundle")
            return false
        }

        val assets = WechatRuntimeAssets(appContext)
        val verification = assets.verify()
        if (!verification.ok) {
            listener.onError(verification.code, verification.message)
            return false
        }

        val runtimeListener = object : WechatRuntimeBridge.Listener {
            override fun onLog(line: String) = listener.onLog(line)

            override fun onError(code: String, message: String) =
                listener.onError(code, message)

            override fun onNavigation(route: String, webviewId: Int) =
                listener.onNavigation(route, webviewId)

            override fun onPageReady(route: String, webviewId: Int) =
                listener.onPageReady(route, webviewId)

            override fun onPageLoading(route: String, webviewId: Int) =
                listener.onPageLoading(route, webviewId)

            override fun onPagePainted(route: String, webviewId: Int) =
                listener.onPagePainted(route, webviewId)
        }
        val created = WechatRuntimeBridge(
            context = appContext,
            bundle = bundle,
            assets = assets,
            listener = runtimeListener,
            container = container,
            permissions = permissions,
        )
        bridge = created
        created.start()
        return true
    }

    fun stop() {
        bridge?.dispose()
        bridge = null
    }

    /** The host-owned stack, e.g. for `onAppRouteDone` diagnostics. */
    fun pageStack(): List<Pair<String, Int>> = bridge?.getPageStack() ?: emptyList()

    companion object {
        /**
         * Runtime-type probe used by the launcher before choosing a host.
         * Never throws; an unreadable manifest is "not this runtime".
         */
        @JvmStatic
        fun detects(rootDir: File): Boolean = WechatBundle.detects(rootDir)
    }
}
