import Foundation
import UIKit
import WebKit

/// One visible page `WKWebView` (`webviewId >= 1`).
///
/// The host supplies what WeChat's page-frame webview supplies:
///
/// - `window.useGlobalJSBridge = true` and a `WeixinJSBridge` object that posts
///   through `WKScriptMessageHandler`;
/// - `__webviewId__`, `__pageFrameStartTime__`, `__wxAppCode__`, `__wxConfig`;
/// - the compiled WXML/WXSS before `WAWebview.js`;
/// - the page-init snippet (`<route>.wxss()` -> `$gwx` -> `generateFuncReady`).
///
/// Every view->service publish is stamped with this webview id, and all inbound
/// publishes are buffered until the base library's `jsbridge:SYNC` has been
/// answered with `jsbridge:ACK`. Deliveries that arrive before `didFinish` wait
/// here: evaluating them against the loading document would lose the first
/// `COMPONENT_DEF` / `appDataChange` and leave the page blank.
final class WechatViewHost: NSObject {
    protocol Listener: AnyObject {
        func onCreated(webviewId: Int, view: WKWebView)
        func onReady(webviewId: Int)
        /// The page rendered its first frame of real content (not just its
        /// background). The bridge clears the host loading it raised for this
        /// page when this arrives.
        func onPainted(webviewId: Int)
        func onInvoke(webviewId: Int, api: String, argsJson: String, callbackId: String)
        func onPublish(webviewId: Int, event: String, payload: Any?, webviewIds: [Int])
        func onLog(line: String)
        func onError(code: String, message: String)
    }

    let webviewId: Int

    private let bundle: WechatBundle
    private let assets: WechatRuntimeAssets
    private let route: String
    private let firstPage: Bool
    private weak var listener: Listener?
    /// The embedder's allow/deny sheet and operating-system authorization. The
    /// page's `<camera>` opens the device through WebKit, so the view's
    /// `WKUIDelegate` asks this before the stream starts.
    private let permissions: WechatPermissionHandler?

    private var webView: WKWebView?
    private var schemeHandler: WechatRuntimeSchemeHandler?
    private var container: UIView?
    private var started = false
    private var pageReady = false
    private var pendingDeliveries: [(event: String, payload: Any?)] = []
    private var readyNotified = false
    private var disposed = false
    private var paintProbeStarted = false
    private var painted = false
    private var metrics: (scale: CGFloat, width: CGFloat, height: CGFloat) = (3, 390, 844)

    init(
        bundle: WechatBundle,
        assets: WechatRuntimeAssets,
        webviewId: Int,
        route: String,
        firstPage: Bool,
        listener: Listener,
        permissions: WechatPermissionHandler? = nil
    ) {
        self.bundle = bundle
        self.assets = assets
        self.webviewId = webviewId
        self.route = route
        self.firstPage = firstPage
        self.listener = listener
        self.permissions = permissions
        super.init()
    }

    func boot() {
        runOnMain { [weak self] in
            guard let self, !self.disposed, !self.started else { return }
            self.started = true
            self.bootOnMain()
        }
    }

    func attach(to parent: UIView) {
        container = parent
        runOnMain { [weak self] in
            guard let self, let view = self.webView, view.superview == nil else { return }
            view.translatesAutoresizingMaskIntoConstraints = false
            parent.addSubview(view)
            NSLayoutConstraint.activate([
                view.leadingAnchor.constraint(equalTo: parent.leadingAnchor),
                view.trailingAnchor.constraint(equalTo: parent.trailingAnchor),
                view.topAnchor.constraint(equalTo: parent.topAnchor),
                view.bottomAnchor.constraint(equalTo: parent.bottomAnchor)
            ])
        }
    }

    func detach() {
        runOnMain { [weak self] in
            self?.webView?.removeFromSuperview()
        }
    }

    /// Repaint the colour behind this page (`wx.setBackgroundColor`).
    ///
    /// WeChat paints the window background with it: the page's own content
    /// covers it, but a bounce or a page transition reveals it, which is what
    /// keeps a light/dark switch from flashing the previous theme.
    func setWindowBackground(_ color: UIColor) {
        runOnMain { [weak self] in
            guard let self, !self.disposed else { return }
            self.webView?.backgroundColor = color
            self.webView?.scrollView.backgroundColor = color
        }
    }

    /// Keep this page's last frame on screen under the host loading while its
    /// successor loads: it stays visible, stops taking touches, and sits above
    /// the view that replaced it. The bridge parks or disposes it once the new
    /// page paints.
    func hold(in parent: UIView) {
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else { return }
            view.isUserInteractionEnabled = false
            view.layer.removeAllAnimations()
            view.transform = .identity
            parent.bringSubviewToFront(view)
        }
    }

    /// Put this page above the others while it animates out.
    func raise(in parent: UIView) {
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else { return }
            parent.bringSubviewToFront(view)
        }
    }

    /// Main thread only. Move the page with the finger, without animating.
    func dragTo(_ translationX: CGFloat) {
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else { return }
            view.layer.removeAllAnimations()
            view.transform = CGAffineTransform(translationX: translationX, y: 0)
        }
    }

    /// Main thread only. Finish a drag from wherever the finger left the page.
    func settleTo(
        _ translationX: CGFloat,
        duration: TimeInterval,
        completion: (() -> Void)? = nil
    ) {
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else {
                completion?()
                return
            }
            UIView.animate(
                withDuration: duration,
                delay: 0,
                options: [.curveEaseOut]
            ) {
                view.transform = CGAffineTransform(
                    translationX: translationX,
                    y: 0
                )
            } completion: { _ in
                completion?()
            }
        }
    }

    /// Slide this page in from the right edge, the way a push does.
    func slideIn(duration: TimeInterval = 0.3) {
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else { return }
            view.isHidden = false
            view.alpha = 1
            view.layer.removeAllAnimations()
            view.transform = CGAffineTransform(
                translationX: self.pageWidth(view),
                y: 0
            )
            UIView.animate(
                withDuration: duration,
                delay: 0,
                options: [.curveEaseOut]
            ) {
                view.transform = .identity
            }
        }
    }

    /// Step this page to the left while the page above slides in. iOS pushes
    /// both pages; this is the same parallax, so the pair reads as one motion.
    func parallax(duration: TimeInterval = 0.3) {
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else { return }
            UIView.animate(
                withDuration: duration,
                delay: 0,
                options: [.curveEaseOut]
            ) {
                view.transform = CGAffineTransform(
                    translationX: -self.pageWidth(view) * 0.3,
                    y: 0
                )
            }
        }
    }

    /// Come back from the left while the page above slides out (a pop). The
    /// push left this page at -30%; it returns to rest in step with the page
    /// that is leaving.
    func slideBack(duration: TimeInterval = 0.3) {
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else { return }
            view.layer.removeAllAnimations()
            view.transform = CGAffineTransform(
                translationX: -self.pageWidth(view) * 0.3,
                y: 0
            )
            UIView.animate(
                withDuration: duration,
                delay: 0,
                options: [.curveEaseOut]
            ) {
                view.transform = .identity
            }
        }
    }

    /// Slide this page out to the right (a pop) and run `completion` once it is
    /// gone. The page underneath returns from the left in step with it.
    func slideOut(duration: TimeInterval = 0.3, completion: @escaping () -> Void) {
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else {
                completion()
                return
            }
            view.layer.removeAllAnimations()
            view.transform = .identity
            UIView.animate(
                withDuration: duration,
                delay: 0,
                options: [.curveEaseIn]
            ) {
                view.transform = CGAffineTransform(
                    translationX: self.pageWidth(view),
                    y: 0
                )
            } completion: { _ in
                completion()
            }
        }
    }

    private func pageWidth(_ view: UIView) -> CGFloat {
        let width = [
            container?.bounds.width ?? 0,
            view.bounds.width,
            UIScreen.main.bounds.width,
        ].max() ?? 1
        return max(width, 1)
    }

    /// Bring a cached tab page back: restore its last frame, let it take touches
    /// again, and put it above the other tab views. Its document, DOM and scroll
    /// position were never torn down.
    func show(in parent: UIView?) {
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else { return }
            view.layer.removeAllAnimations()
            view.transform = .identity
            view.isHidden = false
            view.alpha = 1
            view.isUserInteractionEnabled = true
            parent?.bringSubviewToFront(view)
        }
    }

    /// Park a cached tab page without destroying it. A hidden `WKWebView` keeps
    /// its DOM and JS state for the next `switchTab`.
    func hide() {
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else { return }
            view.isUserInteractionEnabled = false
            view.alpha = 0
            view.isHidden = true
        }
    }

    /// Deliver a service publish to this page.
    ///
    /// The service starts answering as soon as it sees `onAppRoute`, which is
    /// before the page document finishes loading. `evaluateJavaScript` against
    /// the still-loading document runs on the previous page, where
    /// `__qchatDeliver` does not exist, so those publishes would be lost and
    /// the page would stay blank. Hold them until the document is ready, then
    /// flush in order.
    func deliver(event: String, payload: Any?) {
        runOnMain { [weak self] in
            guard let self, !self.disposed else { return }
            guard self.pageReady else {
                self.pendingDeliveries.append((event: event, payload: payload))
                return
            }
            self.deliverOnMain(event: event, payload: payload)
        }
    }

    private func deliverOnMain(event: String, payload: Any?) {
        let script = "(function(){try{var f=window.__qchatDeliver;if(typeof f==='function')" +
            "f(\(WechatJson.quote(event)),\(WechatJson.quote(WechatJson.scriptJson(payload))));" +
            "}catch(e){console.error(e);}})()"
        webView?.evaluateJavaScript(script, completionHandler: nil)
        if Self.isPaintTrigger(event) {
            startPaintProbe()
        }
    }

    /// Events that carry page data: the view cannot paint real content before
    /// one of them arrives, so they are the moment to look for the first frame.
    private static func isPaintTrigger(_ event: String) -> Bool {
        var name = event
        if name.hasPrefix("custom_event_") {
            name.removeFirst("custom_event_".count)
        }
        return name == "vdSyncBatch" || name == "appDataChange" || name == "vdSync"
    }

    /// Watch for the first frame that actually contains page content.
    ///
    /// A `WKWebView` reports `didFinish` before `WAWebview.js` has built the
    /// page tree, and an empty document still "paints" its background. The
    /// probe waits until `document.body` has children (the runtime's
    /// `<wx-*>` tree) and then two animation frames, which is when the frame is
    /// on screen. Retired views are only dismissed after this, so the outgoing
    /// tab stays visible instead of a blank layer.
    private func startPaintProbe() {
        guard !paintProbeStarted, !painted, !disposed, let view = webView else {
            return
        }
        paintProbeStarted = true
        let handler = WechatJson.quote(Self.messageHandler)
        let script = "(function(){var tries=0;function report(){try{" +
            "window.webkit.messageHandlers[\(handler)].postMessage({kind:'painted'});" +
            "}catch(e){}}function check(){var body=document.body;" +
            "if(body&&body.children&&body.children.length>0){" +
            "if(window.requestAnimationFrame){requestAnimationFrame(function(){" +
            "requestAnimationFrame(report);});}else{setTimeout(report,16);}return;}" +
            "if(++tries<40){setTimeout(check,50);}}check();})()"
        view.evaluateJavaScript(script, completionHandler: nil)
    }

    /// Resolve a view->native `WeixinJSBridge.invoke` callback.
    func invokeCallback(_ callbackId: String, result: Any?) {
        guard !callbackId.isEmpty else { return }
        let script = "(function(){try{window.WeixinJSBridge.invokeCallbackHandler(" +
            "\(WechatJson.quote(callbackId)),\(WechatJson.scriptJson(result)));" +
            "}catch(e){console.error(e);}})()"
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else { return }
            view.evaluateJavaScript(script, completionHandler: nil)
        }
    }

    /// Draw one of the host's page overlays (`wx.showToast`, `wx.showLoading`,
    /// `wx.showModal`, or their hide calls) inside this page.
    ///
    /// WeChat renders these natively above the page. A WebView host has no such
    /// layer, so `__qchatUI` owns a fixed element in the page document and these
    /// calls only drive it. `wx.showModal` passes the base library's callback id
    /// through: the overlay answers with `__qchatDialog`, and
    /// `WechatRuntimeBridge` resolves that callback with `confirm` / `cancel`.
    func ui(_ method: String, options: [String: Any]) {
        let args = WechatJson.scriptJson(options)
        let script = "(function(){try{var ui=window.__qchatUI;" +
            "if(ui&&typeof ui.\(method)==='function')ui.\(method)(\(args));" +
            "}catch(e){console.error(e);}})()"
        runOnMain { [weak self] in
            guard let self, !self.disposed, let view = self.webView else { return }
            view.evaluateJavaScript(script, completionHandler: nil)
        }
    }

    func dispose() {
        runOnMain { [weak self] in
            guard let self, !self.disposed else { return }
            self.disposed = true
            self.pendingDeliveries.removeAll()
            if let view = self.webView {
                view.configuration.userContentController
                    .removeScriptMessageHandler(forName: Self.messageHandler)
                view.stopLoading()
                view.navigationDelegate = nil
                view.removeFromSuperview()
                self.webView = nil
            }
            self.schemeHandler = nil
            self.container = nil
        }
    }

    // MARK: - Boot

    private func bootOnMain() {
        let screen = UIScreen.main
        metrics = (max(screen.scale, 1), screen.bounds.width, screen.bounds.height)

        let schemeHandler = WechatRuntimeSchemeHandler(
            assets: assets,
            root: bundle.rootDir,
            appId: bundle.appId,
            version: bundle.version
        ) { [weak self] page in
            guard let self, page == Self.pageName else { return nil }
            return self.html()
        }
        self.schemeHandler = schemeHandler

        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(
            schemeHandler,
            forURLScheme: WechatRuntimeAssets.scheme
        )
        // `wxfile://usr/...` / `wxfile://tmp/...` are the URLs the Base
        // Library gives components; serving them through the same handler keeps
        // images and media on a real URL instead of a blocked unknown scheme.
        configuration.setURLSchemeHandler(
            schemeHandler,
            forURLScheme: "wxfile"
        )
        configuration.userContentController.add(self, name: Self.messageHandler)
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.suppressesIncrementalRendering = false
        // `<camera>` is a real `<video>` playing a `getUserMedia` stream, and
        // `<video>` itself must be able to start from `autoplay` or from a
        // scripted `play()`. The default user-gesture gate left the preview
        // black because the play happened after the tap had been consumed.
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.allowsAirPlayForMediaPlayback = false

        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        // WeChat paints `window.backgroundColor` behind the page from the first
        // frame. A transparent WebView showed the container's white while a
        // freshly created `switchTab`/`navigateTo` page loaded, which read as a
        // full-screen white flash before the content appeared.
        let background = Self.pageColor(bundle.pageBackground)
        view.isOpaque = true
        view.backgroundColor = background
        view.scrollView.backgroundColor = background
        webView = view

        if let container = self.container {
            view.translatesAutoresizingMaskIntoConstraints = false
            container.addSubview(view)
            NSLayoutConstraint.activate([
                view.leadingAnchor.constraint(equalTo: container.leadingAnchor),
                view.trailingAnchor.constraint(equalTo: container.trailingAnchor),
                view.topAnchor.constraint(equalTo: container.topAnchor),
                view.bottomAnchor.constraint(equalTo: container.bottomAnchor)
            ])
        }

        listener?.onCreated(webviewId: webviewId, view: view)
        guard let url = WechatRuntimeAssets.hostURL(Self.pageName) else {
            listener?.onError(
                code: "view-load",
                message: "view.html URL could not be built"
            )
            return
        }
        view.load(URLRequest(url: url))
    }

    // MARK: - Host page

    private func html() -> String {
        // The view realm runs the base library's web target (`devtools`), which
        // renders `<input>`, `<textarea>` and `<camera>` as real DOM/WebRTC
        // elements inside the page. `system.platform` stays the real device so
        // the page still sees Android/iOS, exactly like WeChat; only the
        // renderer branch switches.
        var config = bundle.wxConfig(
            platform: Self.viewPlatform,
            systemPlatform: Self.systemPlatform
        )
        config["isFirstPage"] = firstPage
        var system = config["system"] as? [String: Any] ?? [:]
        system["pixelRatio"] = Double(metrics.scale)
        system["windowWidth"] = Double(metrics.width)
        system["windowHeight"] = Double(metrics.height)
        config["system"] = system

        let wxmlKey = "./\(route).wxml"
        let wxssKey = "\(route).wxss"
        let hasPageWxss = bundle.hasWxss(route)
        let hasAppWxss = bundle.hasAppWxss()
        let appCodeIds = bundle.pages + bundle.components

        let webviewURL = WechatRuntimeAssets.runtimeURL(WechatRuntimeAssets.viewFile)?.absoluteString ?? ""
        let wxmlURL = WechatRuntimeAssets.appURL(
            appId: bundle.appId,
            version: bundle.version,
            relative: WechatBundle.wxml
        )?.absoluteString ?? ""
        let commURL = WechatRuntimeAssets.appURL(
            appId: bundle.appId,
            version: bundle.version,
            relative: WechatBundle.wxssComm
        )?.absoluteString ?? ""
        let appWxssURL = WechatRuntimeAssets.appURL(
            appId: bundle.appId,
            version: bundle.version,
            relative: WechatBundle.appWxss
        )?.absoluteString ?? ""

        var scripts = "<script src=\"\(wxmlURL)\"></script>"
        if hasPageWxss || hasAppWxss {
            scripts += "<script src=\"\(commURL)\"></script>"
            if hasAppWxss {
                scripts += "<script src=\"\(appWxssURL)\"></script>"
            }
        }
        // Component stylesheets are not referenced by the page document: the
        // runtime looks each one up lazily as `__wxAppCode__["<is>.wxss"]` when
        // it instantiates the component. Loading only the entry page's sheet
        // left every custom component unstyled.
        for id in appCodeIds where bundle.hasWxss(id) {
            guard let url = WechatRuntimeAssets.appURL(
                appId: bundle.appId,
                version: bundle.version,
                relative: "\(id).wxss.js"
            )?.absoluteString else { continue }
            scripts += "<script src=\"\(url)\"></script>"
        }
        scripts += "<script>\(Self.registrationScript(bundle: bundle))</script>"
        scripts += "<script src=\"\(webviewURL)\"></script>"
        scripts += "<script>\(pageInit(wxssKey: wxssKey, wxmlKey: wxmlKey, hasPageWxss: hasPageWxss))</script>"

        let fileBase = "\(WechatRuntimeAssets.scheme)://\(WechatRuntimeAssets.hostHost)/"
        return """
        <!doctype html>
        <html>
        <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
        <style>html,body{margin:0;padding:0;background:\(bundle.pageBackground);touch-action:pan-x pan-y;scrollbar-width:none}html::-webkit-scrollbar,body::-webkit-scrollbar{width:0;height:0;display:none}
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
        // `WAWebview.js` rewrites a local source to the historical
        // `http://wxfile.open.weixin.qq.com/...` alias before loading it into an
        // `Image`/`<video>`. iOS cannot intercept that http host, so map the
        // alias back onto the page origin, where the scheme handler serves the
        // sandbox. Detached `new Image()` objects never reach a DOM observer, so
        // the `src` setter itself is wrapped.
        (function () {
          var source = 'http://wxfile.open.weixin.qq.com';
          var user = '\(fileBase)\(WechatRuntimeAssets.userPrefix)';
          var temp = '\(fileBase)\(WechatRuntimeAssets.tempPrefix)';
          function rewrite(value) {
            if (typeof value !== 'string' || value.indexOf(source) !== 0) { return value; }
            if (value === source + '/usr') { return user; }
            if (value.indexOf(source + '/usr/') === 0) {
              return user + value.slice((source + '/usr/').length);
            }
            if (value === source + '/tmp') { return temp; }
            if (value.indexOf(source + '/tmp/') === 0) {
              return temp + value.slice((source + '/tmp/').length);
            }
            return value;
          }
          window.__qchatFileURL = rewrite;
          function patchSrc(proto) {
            if (!proto) { return; }
            var descriptor = Object.getOwnPropertyDescriptor(proto, 'src');
            if (!descriptor || typeof descriptor.set !== 'function'
                || typeof descriptor.get !== 'function') { return; }
            try {
              Object.defineProperty(proto, 'src', {
                configurable: true,
                enumerable: descriptor.enumerable,
                get: descriptor.get,
                set: function (value) { descriptor.set.call(this, rewrite(value)); }
              });
            } catch (error) {}
          }
          patchSrc(window.HTMLImageElement && HTMLImageElement.prototype);
          patchSrc(window.HTMLMediaElement && HTMLMediaElement.prototype);
          patchSrc(window.HTMLSourceElement && HTMLSourceElement.prototype);
          if (Element.prototype.setAttribute) {
            var setAttribute = Element.prototype.setAttribute;
            Element.prototype.setAttribute = function (name, value) {
              var key = String(name).toLowerCase();
              if (key === 'src' || key === 'poster' || key === 'href') {
                value = rewrite(value);
              } else if (key === 'style' && typeof value === 'string'
                  && value.indexOf(source) >= 0) {
                value = value.split(source + '/usr/').join(user)
                  .split(source + '/tmp/').join(temp)
                  .split(source + '/usr').join(user)
                  .split(source + '/tmp').join(temp);
              }
              return setAttribute.call(this, name, value);
            };
          }
        })();
        // The web target's `<camera>` calls the callback-style
        // `navigator.getUserMedia`, which WebKit only exposes as
        // `navigator.mediaDevices.getUserMedia`. The official IDE installs the
        // same alias in its page preload; without it the camera component
        // reports "开发者工具暂不支持 Camera 组件".
        (function () {
          if (typeof navigator.getUserMedia === 'function') { return; }
          var media = navigator.mediaDevices;
          if (!media || typeof media.getUserMedia !== 'function') { return; }
          var getUserMedia = function (constraints, success, failure) {
            media.getUserMedia(constraints).then(success).catch(failure);
          };
          navigator.getUserMedia = getUserMedia;
          if (typeof navigator.webkitGetUserMedia !== 'function') {
            navigator.webkitGetUserMedia = getUserMedia;
          }
        })();
        window.__webviewId__ = \(webviewId);
        window.__pageFrameStartTime__ = Date.now();
        window.__wxAppCode__ = window.__wxAppCode__ || {};
        window.__wxConfig = \(WechatJson.scriptJson(config));
        window.__wxConfig.onReady = function (callback) { setTimeout(callback, 0); };
        (function () {
          function post(message) {
            try {
              window.webkit.messageHandlers.qchatWechatView.postMessage(message);
            } catch (error) {
              // The handler is gone once the page is disposed.
            }
          }
          function log(args) {
            var parts = [];
            for (var i = 0; i < args.length; i++) { parts.push(String(args[i])); }
            post({ kind: 'log', message: parts.join(' ') });
          }
          window.console = {
            log: function () { log(arguments); },
            info: function () { log(arguments); },
            warn: function () { log(arguments); },
            error: function () { log(arguments); },
            debug: function () { log(arguments); }
          };
          window.onerror = function (message, source, line) {
            post({ kind: 'log', message: 'error: ' + message + ' @ ' + source + ':' + line });
          };

          var subs = {};
          var ons = {};
          var callbacks = {};
          var sequence = 0;
          var accepting = false;
          var buffered = [];

          function add(map, name, callback) {
            if (!map[name]) { map[name] = []; }
            map[name].push(callback);
          }
          function notify(map, name, data) {
            var list = map[name];
            if (!list) { return; }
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
              post({
                kind: 'invoke',
                api: String(api),
                args: JSON.stringify(args === undefined ? null : args),
                callbackId: id
              });
            },
            publish: function (eventName, envelope, webviewIds) {
              post({
                kind: 'publish',
                event: String(eventName),
                payload: JSON.stringify(envelope === undefined ? null : envelope),
                webviewIds: JSON.stringify(webviewIds || [])
              });
            },
            subscribe: function (name, callback) { add(subs, name, callback); },
            addEventListener: function (name, callback) { add(subs, name, callback); },
            removeEventListener: function () {},
            on: function (api, callback) { add(ons, api, callback); },
            subscribeHandler: function (eventName, data) { deliverEvent(eventName, data); },
            invokeCallbackHandler: function (id, result) {
              var callback = callbacks[id];
              if (!callback) { return; }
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
          // defaults before the host sees them: the labels "取消" / "确定" and
          // the palette colours #000000 / #576B95 (plus their dark variants).
          // Those are the library's words, not the app's, so they are answered
          // with QChat's labels and CSS colours. An app that passes its own
          // text or colour still wins.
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
              // A dialog is modal in WeChat: the page behind it is dimmed and
              // cannot be tapped. The mask is unconditional for that reason,
              // even though a toast and a loading tile stay non-blocking.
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
        \(scripts)
        </head>
        <body></body>
        </html>
        """
    }

    /// The `__wxAppCode__` bootstrap the DevTools page frame performs before
    /// handing control to `WAWebview.js`.
    ///
    /// `__wxAppCode__["<route>.json"].usingComponents` is what tells the view
    /// runtime to instantiate `<nav-bar>` and friends, so the real JSON has to
    /// be published; a synthesised empty map silently drops every custom
    /// component. The compiler emits one combined `app.wxml.js` and never a
    /// per-route `<route>.wxml` file, so file existence cannot decide whether a
    /// route has a render function. `$gwx` is the authority: it returns a
    /// function for every route compiled into the bundle, and `undefined` for
    /// anything else.
    static func registrationScript(bundle: WechatBundle) -> String {
        var script = "(function(){try{window.__wxAppCode__=window.__wxAppCode__||{};"
        for id in bundle.pages + bundle.components {
            let key = "\(id).wxml"
            script += "var g=window.$gwx(\(WechatJson.quote("./\(key)")));" +
                "if(typeof g==='function'){window.__wxAppCode__[\(WechatJson.quote(key))]=g;}"
            let json = bundle.appCodeJson(id).map { WechatJson.scriptJson($0) }
                ?? "{usingComponents:{},componentGenerics:{}}"
            script += "window.__wxAppCode__[\(WechatJson.quote("\(id).json"))]=\(json);"
        }
        script += "}catch(e){console.error('qchat view wxml',e);}})();"
        return script
    }

    private func pageInit(wxssKey: String, wxmlKey: String, hasPageWxss: Bool) -> String {
        let wxss = hasPageWxss
            ? "try{var wxss=window.__wxAppCode__&&window.__wxAppCode__[\(WechatJson.quote(wxssKey))];" +
              "if(typeof wxss==='function')wxss();}catch(e){console.error('qchat page wxss',e);}"
            : ""
        return "(function(){\(wxss)" +
            "var generateFunc;try{generateFunc=window.$gwx(\(WechatJson.quote(wxmlKey)));}" +
            "catch(e){console.error('qchat page gwx',e);return;}" +
            "if(typeof window.__wxAppCodeReadyCallback__==='function'){" +
            "window.__wxAppCodeReadyCallback__(generateFunc);}else{" +
            "document.dispatchEvent(new CustomEvent('generateFuncReady'," +
            "{detail:{generateFunc:generateFunc,pageId:0}}));}" +
            "})();"
    }

    private static let pageName = "view.html"
    private static let messageHandler = "qchatWechatView"
    /// The renderer branch: the web target.
    private static let viewPlatform = "devtools"
    /// The real operating system the page reports through `system.platform`.
    private static let systemPlatform = "ios"

    /// `#RGB` / `#RRGGBB` (already normalised) to a colour.
    static func pageColor(_ hex: String) -> UIColor {
        var digits = hex
        if digits.hasPrefix("#") { digits.removeFirst() }
        if digits.count == 3 {
            digits = digits.map { "\($0)\($0)" }.joined()
        }
        guard digits.count == 6, let value = UInt32(digits, radix: 16) else {
            return .white
        }
        return UIColor(
            red: CGFloat((value >> 16) & 0xFF) / 255,
            green: CGFloat((value >> 8) & 0xFF) / 255,
            blue: CGFloat(value & 0xFF) / 255,
            alpha: 1
        )
    }

    private func runOnMain(_ block: @escaping () -> Void) {
        if Thread.isMainThread {
            block()
        } else {
            DispatchQueue.main.async(execute: block)
        }
    }
}

extension WechatViewHost: WKScriptMessageHandler {
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard !disposed,
              message.name == Self.messageHandler,
              let body = message.body as? [String: Any],
              let kind = body["kind"] as? String else {
            return
        }

        switch kind {
        case "invoke":
            listener?.onInvoke(
                webviewId: webviewId,
                api: body["api"] as? String ?? "",
                argsJson: body["args"] as? String ?? "null",
                callbackId: body["callbackId"] as? String ?? ""
            )

        case "publish":
            let ids = WechatJson.parseIds(
                WechatJson.parseValue(body["webviewIds"] as? String)
            )
            listener?.onPublish(
                webviewId: webviewId,
                event: body["event"] as? String ?? "",
                payload: WechatJson.parseValue(body["payload"] as? String),
                webviewIds: ids
            )

        case "log":
            listener?.onLog(line: "view[\(webviewId)]: \(body["message"] as? String ?? "")")

        case "painted":
            guard !painted else { return }
            painted = true
            listener?.onPainted(webviewId: webviewId)

        default:
            break
        }
    }
}

extension WechatViewHost: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if let url = navigationAction.request.url,
           url.scheme == WechatRuntimeAssets.scheme {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard !disposed, !readyNotified else { return }
        guard webView.url?.path.hasSuffix(Self.pageName) == true else { return }
        readyNotified = true

        // The document and its bootstrap scripts are now live: flush everything
        // the service published while the page was loading, in arrival order.
        pageReady = true
        let pending = pendingDeliveries
        pendingDeliveries.removeAll()
        for item in pending {
            deliverOnMain(event: item.event, payload: item.payload)
        }

        listener?.onReady(webviewId: webviewId)
    }

    func webView(
        _ webView: WKWebView,
        didFail navigation: WKNavigation!,
        withError error: Error
    ) {
        report(error: error)
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        report(error: error)
    }

    private func report(error: Error) {
        guard !disposed else { return }
        listener?.onError(
            code: "view-load",
            message: "View \(webviewId) failed to load: \(error.localizedDescription)"
        )
    }
}

// MARK: - WKUIDelegate

extension WechatViewHost: WKUIDelegate {
    /// WebKit's media-capture prompt for the page's `<camera>` / recorder.
    ///
    /// Every requested resource is resolved before the stream is granted,
    /// because a partial grant would leave the camera silent (a `<camera>` with
    /// `audio` gets both tracks in one request). The embedder shows WeChat's
    /// allow sheet and asks for the operating-system permission; the decision
    /// travels back once, on the main thread.
    @available(iOS 15.0, *)
    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        let camera = type == .camera || type == .cameraAndMicrophone
        let microphone = type == .microphone || type == .cameraAndMicrophone
        let required = (camera ? 1 : 0) + (microphone ? 1 : 0)
        guard required > 0 else {
            decisionHandler(.deny)
            return
        }
        guard let handler = permissions else {
            listener?.onLog(
                line: "view[\(webviewId)]: no permission handler; media capture denied"
            )
            decisionHandler(.deny)
            return
        }

        // Permission providers may answer on any thread; serialise the counter
        // and the final decision on the main thread so the handler runs exactly
        // once.
        var remaining = required
        var granted = true
        let settle: (Bool) -> Void = { allowed in
            DispatchQueue.main.async {
                if !allowed { granted = false }
                remaining -= 1
                guard remaining <= 0 else { return }
                decisionHandler(granted ? .grant : .deny)
            }
        }
        if camera {
            handler.request(permission: WechatPermission.camera, completion: settle)
        }
        if microphone {
            handler.request(permission: WechatPermission.microphone, completion: settle)
        }
    }
}
