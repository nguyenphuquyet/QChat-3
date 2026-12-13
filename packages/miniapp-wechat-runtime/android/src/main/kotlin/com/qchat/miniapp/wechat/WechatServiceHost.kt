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
import org.json.JSONArray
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

        /**
         * Answer one `WeixinJSCore.invokeHandler` call.
         *
         * A non-null string is parsed by the base library and resolves the
         * caller's callback immediately. Null means the answer will arrive
         * later through [invokeCallback]; the library keeps the callback
         * pending because its own `v()` ignores `undefined`.
         */
        fun onInvoke(api: String, argsJson: String, callbackId: String): String?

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
    /**
     * Deliver one event to the service.
     *
     * `webviewIds` is the publish route's id list. The base library's message
     * transport keys each client's queue by those ids.
     */
    fun deliver(event: String, payload: Any?, webviewIds: List<Int>) {
        if (disposed) return
        deliverWithIds(event, payload, webviewIds.joinToString(",", "[", "]"))
    }

    private fun deliverWithIds(event: String, payload: Any?, idsLiteral: String) {
        val eventLiteral = WechatJson.quote(event)
        val payloadLiteral = WechatJson.quote(WechatJson.scriptJson(payload))
        val ids = WechatJson.quote(idsLiteral)
        val script = "(function(){var t=0;function a(){" +
            "try{if(window.__qchatServiceDeliver&&window.__qchatServiceDeliver(" +
            "$eventLiteral,$payloadLiteral,$ids))return;}catch(e){}" +
            "if(++t<80)setTimeout(a,50);}a();})()"
        runOnMain {
            webView?.evaluateJavascript(script, null)
        }
    }

    /**
     * Resolve a pending `invokeHandler` call.
     *
     * `invokeHandler` is synchronous, so an async API (the media pickers) only
     * returns the "pending" signal there and answers later here. The base
     * library keeps the user callback in `o` and its service transport exposes
     * `WeixinJSBridge.invokeCallbackHandler(id, result)`, which removes and
     * calls it. The script retries for ~2 s because the transport is built
     * asynchronously after the base library's first tick.
     */
    fun invokeCallback(callbackId: String, result: Any?) {
        if (disposed || callbackId.isEmpty()) return
        val script = "(function(){try{var b=window.WeixinJSBridge;" +
            "if(b&&typeof b.invokeCallbackHandler==='function'){" +
            "b.invokeCallbackHandler(${WechatJson.quote(callbackId)}," +
            "${WechatJson.scriptJson(result)});return true;}" +
            "return false;}catch(e){console.error(e);return false;}})()"
        invokeCallbackRetry(script, 0)
    }

    private fun invokeCallbackRetry(script: String, attempt: Int) {
        if (disposed) return
        runOnMain {
            if (disposed) return@runOnMain
            val view = webView ?: return@runOnMain
            view.evaluateJavascript(script) { value ->
                if (value != "true" && attempt < INVOKE_CALLBACK_RETRIES) {
                    main.postDelayed(
                        { invokeCallbackRetry(script, attempt + 1) },
                        INVOKE_CALLBACK_DELAY_MS,
                    )
                }
            }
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
            <script>
            // `read`/`readSync` hand the caller's ArrayBuffer to the native
            // layer through shared memory, so the base library's success
            // handler does not copy a `data` field (`readSync` even wraps the
            // caller's own buffer: `{bytesRead, arrayBuffer}`). The JSON bridge
            // cannot write into a JS ArrayBuffer, so this shim asks a private
            // native method for the bytes and copies them into the buffer the
            // caller already owns. It runs before the Mini Program's code.
            (function () {
              var installed = false;
              function decodeBase64(text) {
                try {
                  var binary = window.atob(text || '');
                  var bytes = new Uint8Array(binary.length);
                  for (var i = 0; i < binary.length; i++) {
                    bytes[i] = binary.charCodeAt(i);
                  }
                  return bytes;
                } catch (error) {
                  return new Uint8Array(0);
                }
              }
              function fill(args) {
                var target = args && args.arrayBuffer;
                if (!target || typeof target.byteLength !== 'number') return null;
                if (Object.prototype.toString.call(target) !== '[object ArrayBuffer]') return null;
                var core = window.WeixinJSCore;
                if (!core || typeof core.invokeHandler !== 'function') return null;
                var raw;
                try {
                  // `WeixinJSCore.invokeHandler` serialises `args` itself, so the
                  // object is passed as-is.
                  raw = core.invokeHandler(
                    'qchatFsRead',
                    {
                      fd: String(args.fd),
                      position: typeof args.position === 'number' ? args.position : null,
                      length: typeof args.length === 'number' ? args.length : 0,
                      offset: typeof args.offset === 'number' ? args.offset : 0
                    },
                    ''
                  );
                } catch (error) {
                  return null;
                }
                if (!raw || raw.errMsg !== 'qchatFsRead:ok') return null;
                var bytes = decodeBase64(raw.base64);
                var offset = Number(args.offset) || 0;
                var room = Math.max(0, target.byteLength - offset);
                var count = Math.min(Number(raw.bytesRead) || 0, bytes.length, room);
                if (count > 0) {
                  new Uint8Array(target, offset, count).set(bytes.subarray(0, count));
                }
                return { bytesRead: count, arrayBuffer: target };
              }
              function install() {
                if (installed) return true;
                var api = window.wx;
                if (!api || typeof api.getFileSystemManager !== 'function') return false;
                var manager;
                try {
                  manager = api.getFileSystemManager();
                } catch (error) {
                  return false;
                }
                if (!manager) return false;
                installed = true;
                var readSync = manager.readSync;
                manager.readSync = function (args) {
                  var done = fill(args);
                  if (done) return done;
                  return readSync.apply(this, arguments);
                };
                var read = manager.read;
                manager.read = function (args) {
                  var done = fill(args);
                  if (done) {
                    if (args && typeof args.success === 'function') args.success(done);
                    if (args && typeof args.complete === 'function') args.complete(done);
                    return;
                  }
                  return read.apply(this, arguments);
                };
                return true;
              }
              if (!install()) {
                var tries = 0;
                var timer = setInterval(function () {
                  if (install() || ++tries > 200) clearInterval(timer);
                }, 10);
              }
            })();
            </script>
            <script>${appComponentsSeedScript()}</script>
            <script src="$appServiceUrl"></script>
            </head>
            <body></body>
            </html>
        """.trimIndent()
    }

    /**
     * Seed every route's code JSON with `app.json`'s global `usingComponents`
     * before the Mini Program's own service runs.
     *
     * Both realms resolve a page/component's components from
     * `__wxAppCode__["<id>.json"].usingComponents`, and WeChat's compiler
     * spreads the app-level map into each file (`spreadUsingComponent` in
     * DevTools' `getPageJSON.js`). Packages built before `src/code-json.ts`
     * shipped carry the raw page JSON, so a Mini Program that declares its
     * components once in `app.json` — NOVAX declares `<nav-bar>` and
     * `<x-icon>` there — never instantiates them: the service reports no
     * components and the view renders unknown tags with no data and no WXSS.
     *
     * Timing is why this runs *before* `app-service.js` and not after it. The
     * base library reads a route's JSON while `app-service.js` is still
     * evaluating (`va()` in `WAService.js`), so a patch that runs afterwards is
     * too late: the service then reports only the entry page. That file starts
     * with `var __wxAppCode__ = __wxAppCode__ || {}`, so the object seeded here
     * is the one it fills, and each route's key is an accessor whose setter
     * merges the spread map into whatever the file writes. The file's own
     * `__wxAppCode__[key] = {}` therefore lands as a merged document instead of
     * an empty one.
     *
     * The merge is idempotent — a route's own entry wins — so a bundle built
     * with `src/code-json.ts`, which already carries the spread map, is
     * untouched.
     */
    private fun appComponentsSeedScript(): String {
        val using = bundle.usingComponents
        if (using == null || using.length() == 0) return ""
        val ids = JSONArray()
        for (route in bundle.pages) ids.put(route)
        for (component in bundle.components) ids.put(component)
        return """
            (function () {
              var app = ${WechatJson.scriptJson(using)};
              var ids = ${WechatJson.scriptJson(ids)};
              var code = window.__wxAppCode__;
              if (!code || typeof code !== 'object') {
                code = {};
                window.__wxAppCode__ = code;
              }
              // `usingComponents` paths in app.json resolve against the app root;
              // a page needs the same target spelled from its own folder.
              function relative(id, spec) {
                var dir = id.split('/');
                dir.pop();
                var parts = spec.split('/');
                var target = [];
                for (var i = 0; i < parts.length; i++) {
                  var part = parts[i];
                  if (part === '' || part === '.') continue;
                  if (part === '..') { target.pop(); continue; }
                  target.push(part);
                }
                var common = 0;
                while (common < dir.length && common < target.length && dir[common] === target[common]) {
                  common++;
                }
                var out = [];
                for (var i = common; i < dir.length; i++) out.push('..');
                for (var i = common; i < target.length; i++) out.push(target[i]);
                var rel = out.join('/');
                if (rel === '') return './';
                return rel.charAt(0) === '.' ? rel : './' + rel;
              }
              function spread(doc, id) {
                if (!doc || typeof doc !== 'object') doc = {};
                var using = doc.usingComponents;
                if (!using || typeof using !== 'object') {
                  using = {};
                  doc.usingComponents = using;
                }
                for (var name in app) {
                  if (!Object.prototype.hasOwnProperty.call(app, name)) continue;
                  if (Object.prototype.hasOwnProperty.call(using, name)) continue;
                  var spec = String(app[name]);
                  var absolute = spec.charAt(0) === '/' || spec.indexOf('plugin://') === 0;
                  using[name] = absolute ? spec : relative(id, spec);
                }
                return doc;
              }
              for (var i = 0; i < ids.length; i++) {
                (function (id) {
                  var key = id + '.json';
                  var doc = spread(code[key], id);
                  Object.defineProperty(code, key, {
                    configurable: true,
                    enumerable: true,
                    get: function () { return doc; },
                    set: function (next) { doc = spread(next, id); }
                  });
                })(ids[i]);
              }
            })();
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
        fun invokeHandler(api: String, argsJson: String, callbackId: String): String? =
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

        /** 40 x 50 ms: long enough for a slow first boot, short enough to give up. */
        const val INVOKE_CALLBACK_RETRIES = 39
        const val INVOKE_CALLBACK_DELAY_MS = 50L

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
