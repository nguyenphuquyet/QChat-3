package com.qchat.miniapp.wechat

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream

/**
 * The headless logic-layer WebView.
 *
 * It loads the vendored `WAService.js` followed by the bundle's `app-service.js`
 * and supplies exactly what the native logic thread supplies inside WeChat:
 *
 * - `__wxConfig`, including `clientDebug: true`, `wmpfDirectInvokeJs: true` and
 *   `renderer: "webview"`;
 * - `WeixinJSCore.invokeHandler` / `publishHandler`.
 *
 * `WeixinJSCore` is a small JavaScript wrapper over the `@JavascriptInterface`
 * object because an interface method can only return a string, while the base
 * library expects a value. The wrapper parses the result back into an object.
 *
 * The WebView is deliberately not attached to a window: it renders nothing and
 * only runs the service runtime.
 */
internal class WechatServiceHost(
    private val context: Context,
    private val bundle: WechatBundle,
    private val assets: WechatRuntimeAssets,
    private val listener: Listener,
) {
    interface Listener {
        fun onReady()
        fun onInvoke(api: String, argsJson: String, callbackId: String): String
        fun onPublish(event: String, payload: Any?, webviewIds: List<Int>)
        fun onLog(line: String)
        fun onError(code: String, message: String)
    }

    private val main = Handler(Looper.getMainLooper())
    private var webView: WebView? = null
    private var started = false
    private var readyNotified = false
    private var disposed = false

    fun boot() {
        if (disposed) return
        runOnMain {
            if (disposed || started) return@runOnMain
            started = true
            bootOnMain()
        }
    }

    @SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface")
    private fun bootOnMain() {
        val verification = assets.verify()
        if (!verification.ok) {
            listener.onError(verification.code, verification.message)
            return
        }

        val view = WebView(context)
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
        settings.mediaPlaybackRequiresUserGesture = true
        settings.textZoom = 100
        settings.loadsImagesAutomatically = false
        settings.safeBrowsingEnabled = true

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
                WechatRuntimeAssets.HOST_PREFIX,
                WechatHostPageHandler { name ->
                    if (name == SERVICE_PAGE) serviceHtml() else null
                },
            )
            .build()

        view.addJavascriptInterface(NativeServiceBridge(), SERVICE_BRIDGE)
        view.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                if (!disposed) {
                    listener.onLog(
                        "service: " + message.message() +
                            " (" + message.sourceId() + ":" + message.lineNumber() + ")",
                    )
                }
                return true
            }
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url
                if (url.scheme == WechatRuntimeAssets.SCHEME &&
                    url.host == WechatRuntimeAssets.DOMAIN
                ) {
                    return loader.shouldInterceptRequest(url) ?: notFound()
                }
                if (url.scheme == "data" || url.scheme == "about" || url.scheme == "blob") {
                    return null
                }
                return notFound()
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (disposed || readyNotified) return
                if (!url.endsWith(SERVICE_PAGE)) return
                readyNotified = true
                listener.onReady()
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: android.webkit.WebResourceError,
            ) {
                if (!disposed) {
                    listener.onError(
                        "service-load",
                        "The service WebView failed to load ${request.url}: ${error.description}",
                    )
                }
            }
        }

        webView = view
        view.loadUrl(WechatRuntimeAssets.hostUrl(SERVICE_PAGE))
    }

    /**
     * Deliver a service event. The script retries for ~4 s because the base
     * library builds `WeixinJSBridge` asynchronously after its first tick.
     */
    fun deliver(event: String, payload: Any?, webviewIds: List<Int>) {
        if (disposed) return
        val eventLiteral = WechatJson.quote(event)
        val payloadLiteral = WechatJson.quote(WechatJson.scriptJson(payload))
        val idsLiteral = WechatJson.quote(webviewIds.joinToString(",", "[", "]"))
        val script = "(function(){var t=0;function a(){" +
            "try{if(window.__qchatServiceDeliver&&window.__qchatServiceDeliver(" +
            "$eventLiteral,$payloadLiteral,$idsLiteral))return;}catch(e){}" +
            "if(++t<80)setTimeout(a,50);}a();})()"
        runOnMain {
            webView?.evaluateJavascript(script, null)
        }
    }

    fun dispose() {
        if (disposed) return
        disposed = true
        runOnMain {
            webView?.let { view ->
                try {
                    view.removeJavascriptInterface(SERVICE_BRIDGE)
                } catch (_: Exception) {
                    // The interface may not have been attached yet.
                }
                try {
                    view.stopLoading()
                } catch (_: Exception) {
                    // Ignore: a destroyed WebView is already gone.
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

    private fun serviceHtml(): String {
        val config = WechatJson.scriptJson(bundle.wxConfig(platform = "android"))
        val serviceUrl = WechatRuntimeAssets.runtimeUrl(WechatRuntimeFiles.SERVICE)
        val appServiceUrl = WechatRuntimeAssets.appUrl(
            bundle.appId,
            bundle.version,
            WechatBundle.APP_SERVICE,
        )
        return """
            <!doctype html>
            <html>
            <head>
            <meta charset="utf-8">
            <script>
            window.__wxConfig = $config;
            window.__wxConfig.onReady = function (callback) { setTimeout(callback, 0); };
            (function () {
              var native = window.qchatWechatService;
              function parse(raw) {
                if (raw === null || raw === undefined || raw === '') return undefined;
                try { return JSON.parse(raw); } catch (error) { return raw; }
              }
              window.WeixinJSCore = {
                invokeHandler: function (api, args, callbackId) {
                  var raw = native.invokeHandler(
                    String(api),
                    JSON.stringify(args === undefined ? null : args),
                    callbackId === undefined ? '' : String(callbackId)
                  );
                  return parse(raw);
                },
                publishHandler: function (event, payload, webviewIds) {
                  native.publishHandler(
                    String(event),
                    JSON.stringify(payload === undefined ? null : payload),
                    JSON.stringify(webviewIds === undefined ? [] : webviewIds)
                  );
                },
                setTimerHandler: function () {},
                clearTimerHandler: function () {}
              };
              window.__qchatServiceDeliver = function (event, payloadJson, idsJson) {
                try {
                  var data = payloadJson ? JSON.parse(payloadJson) : undefined;
                  var ids = idsJson ? JSON.parse(idsJson) : undefined;
                  var bridge = window.WeixinJSBridge ||
                    (typeof WeixinJSBridge !== 'undefined' ? WeixinJSBridge : null);
                  if (bridge && typeof bridge.subscribeHandler === 'function') {
                    bridge.subscribeHandler(event, data, ids);
                    return true;
                  }
                  return false;
                } catch (error) {
                  console.error('qchat service deliver', error);
                  return false;
                }
              };
            })();
            </script>
            <script src="$serviceUrl"></script>
            <script src="$appServiceUrl"></script>
            </head>
            <body></body>
            </html>
        """.trimIndent()
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            main.post(block)
        }
    }

    private inner class NativeServiceBridge {
        @JavascriptInterface
        fun invokeHandler(api: String, argsJson: String, callbackId: String): String =
            listener.onInvoke(api, argsJson, callbackId)

        @JavascriptInterface
        fun publishHandler(event: String, payloadJson: String, webviewIdsJson: String) {
            if (disposed) return
            listener.onPublish(
                event,
                WechatJson.parseValue(payloadJson),
                WechatJson.parseIds(WechatJson.parseValue(webviewIdsJson)),
            )
        }

        @JavascriptInterface
        fun log(message: String) {
            if (!disposed) listener.onLog("service console: $message")
        }
    }

    private companion object {
        const val SERVICE_PAGE = "service.html"
        const val SERVICE_BRIDGE = "qchatWechatService"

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
