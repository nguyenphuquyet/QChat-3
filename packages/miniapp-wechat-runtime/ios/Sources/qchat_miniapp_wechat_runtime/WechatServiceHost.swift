import Foundation
import JavaScriptCore

/// The iOS logic layer, a `JSContext` instead of Android's headless WebView.
///
/// It evaluates the unmodified vendored `WAService.js` followed by the bundle's
/// `app-service.js` and supplies exactly what WeChat's native logic thread
/// supplies:
///
/// - `__wxConfig`, including `clientDebug: true`, `wmpfDirectInvokeJs: true` and
///   `renderer: "webview"`;
/// - `WeixinJSCore.invokeHandler` / `publishHandler`;
/// - timers (`setTimeout`, `setInterval`, `clearTimeout`, `clearInterval`) and a
///   minimal host shim (`window`, `document`, `navigator`, `localStorage`,
///   `console`) because JavaScriptCore has no DOM.
///
/// The context is private to one serial queue. JavaScriptCore allows a context
/// to be used from any thread but not by two threads at once, so every
/// evaluation and every timer callback happens on `queue`.
final class WechatServiceHost {
    protocol Listener: AnyObject {
        func onReady()

        /// Answer one `WeixinJSCore.invokeHandler` call.
        ///
        /// A non-nil string is parsed by the base library and resolves the
        /// caller's callback immediately. `nil` means the answer will arrive
        /// later through `invokeCallback`; the library keeps the callback
        /// pending because its own `v()` ignores `undefined`.
        func onInvoke(api: String, argsJson: String, callbackId: String) -> String?

        func onPublish(event: String, payload: Any?, webviewIds: [Int])
        func onLog(line: String)
        func onError(code: String, message: String)
    }

    private struct TimerEntry {
        let callback: JSValue
        let delay: TimeInterval
        let repeats: Bool
    }

    private let bundle: WechatBundle
    private let assets: WechatRuntimeAssets
    private weak var listener: Listener?
    private let queue = DispatchQueue(label: "com.qchat.miniapp.wechat.service")

    private var context: JSContext?
    private var nativeBridge: ServiceNativeBridge?
    private var timers: [Int: TimerEntry] = [:]
    private var nextTimerId = 1
    private var booted = false
    private var disposed = false

    init(
        bundle: WechatBundle,
        assets: WechatRuntimeAssets,
        listener: Listener
    ) {
        self.bundle = bundle
        self.assets = assets
        self.listener = listener
    }

    func boot() {
        queue.async { [weak self] in
            self?.bootOnQueue()
        }
    }

    /// Deliver a service event. The script retries because the base library
    /// builds `WeixinJSBridge` asynchronously after its first tick.
    func deliver(event: String, payload: Any?, webviewIds: [Int]) {
        queue.async { [weak self] in
            self?.deliverOnQueue(event: event, payload: payload, webviewIds: webviewIds)
        }
    }

    func dispose() {
        queue.async { [weak self] in
            guard let self else { return }
            self.disposed = true
            self.timers.removeAll()
            self.context = nil
            self.nativeBridge = nil
        }
    }

    // MARK: - Boot

    private func bootOnQueue() {
        guard !disposed, !booted else { return }
        booted = true

        let verification = assets.verify()
        guard verification.ok else {
            report(code: verification.code, message: verification.message)
            return
        }
        guard let serviceSource = assets.string(for: WechatRuntimeAssets.serviceFile) else {
            report(code: "service-source-missing", message: "WAService.js is not readable")
            return
        }
        let appServiceFile = bundle.file(WechatBundle.appService)
        guard let appServiceSource = try? String(contentsOf: appServiceFile, encoding: .utf8) else {
            report(
                code: "service-bundle-missing",
                message: "app-service.js is not readable at \(appServiceFile.path)"
            )
            return
        }
        guard let context = JSContext() else {
            report(code: "service-context", message: "JavaScriptCore did not create a context")
            return
        }
        self.context = context

        context.exceptionHandler = { [weak self] _, exception in
            guard let self else { return }
            self.report(
                code: "service-script",
                message: exception?.toString() ?? "unknown JavaScript error"
            )
        }

        let config = bundle.wxConfig(platform: "ios")
        context.setObject(config, forKeyedSubscript: "__wxConfig" as NSString)

        let native = ServiceNativeBridge(host: self)
        nativeBridge = native
        context.setObject(native, forKeyedSubscript: "qchatWechatService" as NSString)

        installTimerShims(context)
        context.evaluateScript(Self.globalShim, withSourceURL: sourceURL("host-shim.js"))
        context.evaluateScript(Self.bootstrap, withSourceURL: sourceURL("weixin-jscore.js"))

        guard evaluate(serviceSource, url: sourceURL(WechatRuntimeAssets.serviceFile)) else {
            return
        }
        guard evaluate(appServiceSource, url: sourceURL("app-service.js")) else {
            return
        }

        DispatchQueue.main.async { [weak self] in
            self?.listener?.onReady()
        }
    }

    @discardableResult
    private func evaluate(_ source: String, url: URL?) -> Bool {
        guard let context, !disposed else { return false }
        context.exception = nil
        context.evaluateScript(source, withSourceURL: url)
        return context.exception == nil
    }

    private func sourceURL(_ name: String) -> URL? {
        URL(string: "\(WechatRuntimeAssets.scheme)://\(WechatRuntimeAssets.runtimeHost)/\(name)")
    }

    // MARK: - Timers

    private func installTimerShims(_ context: JSContext) {
        let schedule: @convention(block) (JSValue, Double, Bool) -> NSNumber = {
            [weak self] callback, delay, repeats in
            guard let self else { return 0 }
            return NSNumber(
                value: self.scheduleTimer(callback: callback, delay: delay, repeats: repeats)
            )
        }
        context.setObject(schedule, forKeyedSubscript: "__qchatSetTimeout" as NSString)

        let cancel: @convention(block) (NSNumber) -> Void = { [weak self] value in
            self?.cancelTimer(value.intValue)
        }
        context.setObject(cancel, forKeyedSubscript: "__qchatClearTimeout" as NSString)

        let log: @convention(block) (String) -> Void = { [weak self] message in
            self?.report(log: message)
        }
        context.setObject(log, forKeyedSubscript: "__qchatLog" as NSString)
    }

    private func scheduleTimer(
        callback: JSValue,
        delay: Double,
        repeats: Bool
    ) -> Int {
        guard !disposed else { return 0 }
        let id = nextTimerId
        nextTimerId += 1
        timers[id] = TimerEntry(
            callback: callback,
            delay: max(0, delay) / 1000.0,
            repeats: repeats
        )
        armTimer(id)
        return id
    }

    private func armTimer(_ id: Int) {
        guard let entry = timers[id] else { return }
        queue.asyncAfter(deadline: .now() + entry.delay) { [weak self] in
            self?.fireTimer(id)
        }
    }

    private func fireTimer(_ id: Int) {
        guard !disposed, let entry = timers[id] else { return }
        if !entry.repeats {
            timers.removeValue(forKey: id)
        }
        entry.callback.call(withArguments: [])
        if entry.repeats, timers[id] != nil {
            armTimer(id)
        }
    }

    private func cancelTimer(_ id: Int) {
        timers.removeValue(forKey: id)
    }

    // MARK: - Relay

    private func deliverOnQueue(event: String, payload: Any?, webviewIds: [Int]) {
        guard !disposed, context != nil else { return }
        let eventLiteral = WechatJson.quote(event)
        let payloadLiteral = WechatJson.quote(WechatJson.scriptJson(payload))
        // `__qchatServiceDeliver` parses both values as JSON text, so the id
        // list is quoted as well: Android does
        // `WechatJson.quote(webviewIds.joinToString(",", "[", "]"))`.
        let idsLiteral = WechatJson.quote(
            "[" + webviewIds.map(String.init).joined(separator: ",") + "]"
        )
        let script = "(function(){try{return !!window.__qchatServiceDeliver(" +
            "\(eventLiteral),\(payloadLiteral),\(idsLiteral))" +
            ";}catch(e){return false;}})()"
        deliverRetry(script, attempt: 0)
    }

    private func deliverRetry(_ script: String, attempt: Int) {
        guard !disposed, let context else { return }
        context.exception = nil
        if context.evaluateScript(script)?.toBool() == true {
            return
        }
        guard attempt < 79 else { return }
        queue.asyncAfter(deadline: .now() + 0.05) { [weak self] in
            self?.deliverRetry(script, attempt: attempt + 1)
        }
    }

    /// Resolve a pending `invokeHandler` call.
    ///
    /// `invokeHandler` is synchronous, so an async API (the media pickers)
    /// returns the "pending" signal there and answers later here. The base
    /// library keeps the user callback in `o` and its service transport
    /// exposes `WeixinJSBridge.invokeCallbackHandler(id, result)`, which
    /// removes and calls it. The script retries briefly because the transport
    /// is built asynchronously after the base library's first tick.
    func invokeCallback(callbackId: String, result: Any?) {
        guard !callbackId.isEmpty else { return }
        let script = "(function(){try{var b=window.WeixinJSBridge;" +
            "if(b&&typeof b.invokeCallbackHandler==='function'){" +
            "b.invokeCallbackHandler(\(WechatJson.quote(callbackId))," +
            "\(WechatJson.scriptJson(result)));return true;}" +
            "return false;}catch(e){return false;}})()"
        queue.async { [weak self] in
            self?.invokeCallbackRetry(script, attempt: 0)
        }
    }

    private func invokeCallbackRetry(_ script: String, attempt: Int) {
        guard !disposed, let context else { return }
        context.exception = nil
        if context.evaluateScript(script)?.toBool() == true {
            return
        }
        guard attempt < 39 else { return }
        queue.asyncAfter(deadline: .now() + 0.05) { [weak self] in
            self?.invokeCallbackRetry(script, attempt: attempt + 1)
        }
    }

    fileprivate func handleInvoke(
        api: String,
        argsJson: String,
        callbackId: String
    ) -> String? {
        listener?.onInvoke(
            api: api,
            argsJson: argsJson,
            callbackId: callbackId
        )
    }

    fileprivate func handlePublish(_ event: String, payloadJson: String, idsJson: String) {
        listener?.onPublish(
            event: event,
            payload: WechatJson.parseValue(payloadJson),
            webviewIds: WechatJson.parseIds(WechatJson.parseValue(idsJson))
        )
    }

    fileprivate func handleLog(_ message: String) {
        report(log: message)
    }

    private func report(code: String, message: String) {
        DispatchQueue.main.async { [weak self] in
            self?.listener?.onError(code: code, message: message)
        }
    }

    private func report(log message: String) {
        DispatchQueue.main.async { [weak self] in
            self?.listener?.onLog(line: message)
        }
    }

    // MARK: - JavaScript glue

    private static let globalShim = #"""
    (function () {
      var g = this;
      g.window = g;
      g.self = g;
      g.global = g;

      function storage() {
        var data = {};
        return {
          getItem: function (key) {
            return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
          },
          setItem: function (key, value) { data[key] = String(value); },
          removeItem: function (key) { delete data[key]; },
          clear: function () { data = {}; },
          key: function (index) { return Object.keys(data)[index] || null; },
          get length() { return Object.keys(data).length; }
        };
      }

      function element(tag) {
        return {
          tagName: String(tag || 'div').toUpperCase(),
          style: {},
          dataset: {},
          childNodes: [],
          appendChild: function (child) { this.childNodes.push(child); return child; },
          insertBefore: function (child) { this.childNodes.push(child); return child; },
          removeChild: function (child) { return child; },
          setAttribute: function () {},
          removeAttribute: function () {},
          getAttribute: function () { return null; },
          addEventListener: function () {},
          removeEventListener: function () {},
          focus: function () {},
          blur: function () {},
          click: function () {},
          getBoundingClientRect: function () {
            return { top: 0, left: 0, right: 390, bottom: 844, width: 390, height: 844 };
          }
        };
      }

      g.navigator = {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.0',
        platform: 'iPhone',
        language: 'zh-CN',
        languages: ['zh-CN'],
        onLine: true
      };
      g.location = {
        href: 'https://servicewechat.com/',
        protocol: 'https:',
        host: 'servicewechat.com',
        hostname: 'servicewechat.com',
        port: '',
        pathname: '/',
        search: '',
        hash: '',
        origin: 'https://servicewechat.com'
      };
      g.screen = { width: 390, height: 844, availWidth: 390, availHeight: 844 };
      g.devicePixelRatio = 3;
      g.localStorage = storage();
      g.sessionStorage = storage();

      g.document = {
        readyState: 'complete',
        createElement: function (tag) { return element(tag); },
        createElementNS: function (namespace, tag) { return element(tag); },
        getElementsByTagName: function () { return []; },
        getElementById: function () { return null; },
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; },
        addEventListener: function () {},
        removeEventListener: function () {},
        documentElement: element('html'),
        head: element('head'),
        body: element('body')
      };
      g.Image = function () { return element('img'); };
      g.XMLHttpRequest = function () {
        this.readyState = 0;
        this.status = 0;
        this.responseText = '';
        this.open = function () {};
        this.send = function () {};
        this.setRequestHeader = function () {};
        this.abort = function () {};
        this.addEventListener = function () {};
      };
      g.WebSocket = function () {
        this.send = function () {};
        this.close = function () {};
        this.addEventListener = function () {};
      };
      g.performance = { now: function () { return Date.now(); } };
      g.requestAnimationFrame = function (fn) {
        return setTimeout(function () { fn(Date.now()); }, 16);
      };
      g.cancelAnimationFrame = function (id) { clearTimeout(id); };
      g.addEventListener = function () {};
      g.removeEventListener = function () {};
      g.postMessage = function () {};

      var base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
      g.btoa = function (input) {
        var text = String(input);
        var output = '';
        var i = 0;
        while (i < text.length) {
          var chr1 = text.charCodeAt(i++);
          var chr2 = text.charCodeAt(i++);
          var chr3 = text.charCodeAt(i++);
          var enc1 = chr1 >> 2;
          var enc2 = ((chr1 & 3) << 4) | (chr2 >> 4);
          var enc3 = ((chr2 & 15) << 2) | (chr3 >> 6);
          var enc4 = chr3 & 63;
          if (isNaN(chr2)) { enc3 = enc4 = 64; }
          else if (isNaN(chr3)) { enc4 = 64; }
          output += base64.charAt(enc1) + base64.charAt(enc2) +
            base64.charAt(enc3) + base64.charAt(enc4);
        }
        return output;
      };
      g.atob = function (input) {
        var text = String(input).replace(/[^A-Za-z0-9+/=]/g, '');
        var output = '';
        var i = 0;
        while (i < text.length) {
          var enc1 = base64.indexOf(text.charAt(i++));
          var enc2 = base64.indexOf(text.charAt(i++));
          var enc3 = base64.indexOf(text.charAt(i++));
          var enc4 = base64.indexOf(text.charAt(i++));
          var chr1 = (enc1 << 2) | (enc2 >> 4);
          var chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
          var chr3 = ((enc3 & 3) << 6) | enc4;
          output += String.fromCharCode(chr1);
          if (enc3 !== 64) { output += String.fromCharCode(chr2); }
          if (enc4 !== 64) { output += String.fromCharCode(chr3); }
        }
        return output;
      };

      function logArguments(args) {
        try {
          var parts = [];
          for (var i = 0; i < args.length; i++) {
            parts.push(String(args[i]));
          }
          if (typeof __qchatLog === 'function') {
            __qchatLog(parts.join(' '));
          }
        } catch (error) {}
      }
      g.console = {
        log: function () { logArguments(arguments); },
        info: function () { logArguments(arguments); },
        warn: function () { logArguments(arguments); },
        error: function () { logArguments(arguments); },
        debug: function () { logArguments(arguments); }
      };
    }).call(this);
    """#

    private static let bootstrap = #"""
    (function () {
      var g = this;
      var native = g.qchatWechatService;

      function parse(raw) {
        if (raw === null || raw === undefined || raw === '') { return undefined; }
        try { return JSON.parse(raw); } catch (error) { return raw; }
      }

      g.setTimeout = function (fn, ms) {
        return __qchatSetTimeout(fn, Number(ms) || 0, false);
      };
      g.setInterval = function (fn, ms) {
        return __qchatSetTimeout(fn, Number(ms) || 0, true);
      };
      g.clearTimeout = function (id) { __qchatClearTimeout(Number(id) || 0); };
      g.clearInterval = g.clearTimeout;
      g.setImmediate = function (fn) { return __qchatSetTimeout(fn, 0, false); };
      g.clearImmediate = g.clearTimeout;

      g.WeixinJSCore = {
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

      g.__qchatServiceDeliver = function (event, payloadJson, idsJson) {
        try {
          var data = payloadJson ? JSON.parse(payloadJson) : undefined;
          var ids = idsJson ? JSON.parse(idsJson) : undefined;
          var bridge = g.WeixinJSBridge ||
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

      g.__wxConfig = g.__wxConfig || __wxConfig;
      g.__wxConfig.onReady = function (callback) { setTimeout(callback, 0); };
    }).call(this);
    """#
}

@objc protocol WechatServiceNativeExport: JSExport {
    func invokeHandler(_ api: String, _ argsJson: String, _ callbackId: String) -> String?
    func publishHandler(_ event: String, _ payloadJson: String, _ webviewIdsJson: String)
    func log(_ message: String)
}

private final class ServiceNativeBridge: NSObject, WechatServiceNativeExport {
    weak var host: WechatServiceHost?

    init(host: WechatServiceHost) {
        self.host = host
    }

    func invokeHandler(_ api: String, _ argsJson: String, _ callbackId: String) -> String? {
        host?.handleInvoke(api: api, argsJson: argsJson, callbackId: callbackId)
    }

    func publishHandler(_ event: String, _ payloadJson: String, _ webviewIdsJson: String) {
        host?.handlePublish(event, payloadJson: payloadJson, idsJson: webviewIdsJson)
    }

    func log(_ message: String) {
        host?.handleLog(message)
    }
}
