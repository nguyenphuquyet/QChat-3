import Foundation
import ImageIO
import UIKit
import WebKit

/// Whether one of the host-owned APIs answered before the generic dispatcher.
///
/// `.answered(nil)` is a handled asynchronous API: the caller's callback stays
/// pending until the page (camera) or the permission sheet answers it.
private enum HostApiResult {
    case notHandled
    case answered([String: Any]?)
}

/// The native relay between the service `JSContext` and the page `WKWebView`s.
///
/// It owns the same three pieces the WeChat native layer owns:
///
/// 1. the handshake (`custom_event_jsbridge:SYNC` -> `custom_event_jsbridge:ACK`
///    for the service, `jsbridge:SYNC` -> `jsbridge:ACK` for each view);
/// 2. publish routing (`COMPONENT_DEF`, `vdSync`, `vdSyncBatch`, `appDataChange`,
///    ...), stamping view->service events with the source webview id;
/// 3. the dispatcher (`WechatNativeDispatcher`) and the host-owned page stack
///    (`navigateTo` / `navigateBack` / `redirectTo` / `reLaunch` / `switchTab`),
///    including `onAppRoute` / `onAppRouteDone`.
final class WechatRuntimeBridge: NSObject {
    protocol Listener: AnyObject {
        func onLog(line: String)
        func onError(code: String, message: String)
        func onNavigation(route: String, webviewId: Int)
        /// The page document is loaded and its bootstrap scripts have run.
        func onPageReady(route: String, webviewId: Int)
        /// A fresh document started loading. The host shows its own loading
        /// until `onPagePainted` arrives, so a `switchTab`/`redirectTo`/
        /// `reLaunch` first visit never reveals a blank page.
        func onPageLoading(route: String, webviewId: Int)
        /// The loading page painted its first frame of real content.
        func onPagePainted(route: String, webviewId: Int)
    }

    private struct PageEntry {
        let route: String
        let webviewId: Int
        let query: [String: String]
    }

    private let bundle: WechatBundle
    private let assets: WechatRuntimeAssets
    private weak var listener: Listener?
    private weak var container: UIView?
    private let storage: WechatStorage
    private let permissions: WechatPermissionHandler?
    private let lock = NSRecursiveLock()
    private lazy var dispatcher = WechatNativeDispatcher(
        bundle: bundle,
        storage: storage,
        navigation: self,
        presenter: { [weak self] in self?.presenterViewController() },
        device: device
    )

    /// Vibration, clipboard, screen, battery and the live network state. It
    /// shares the service publish channel so `onNetworkStatusChange` reaches
    /// `wx.onNetworkStatusChange`.
    private lazy var device = WechatDevice { [weak self] event, payload in
        guard let self else { return }
        self.lock.lock()
        let host = self.service
        self.lock.unlock()
        host?.deliver(event: event, payload: payload, webviewIds: [])
    }

    /// Real location: `wx.getLocation`, `wx.getFuzzyLocation`, the continuous
    /// `wx.startLocationUpdate` / `wx.stopLocationUpdate` and `wx.openLocation`.
    /// The one-shot fixes and the update stream publish `onLocationChange` /
    /// `onLocationChangeError` through the same service channel.
    private lazy var location = WechatLocation(permission: permissions) { [weak self] event, payload in
        guard let self else { return }
        self.lock.lock()
        let host = self.service
        self.lock.unlock()
        host?.deliver(event: event, payload: payload, webviewIds: [])
    }

    /// Real audio: every `InnerAudioContext`, the background player, the
    /// recorder and the legacy voice APIs. Playback and recording state changes
    /// publish `onAudioStateChange`, `onBackgroundAudioStateChange`,
    /// `onRecorderStateChange` and `onVoicePlayEnd` through the service channel.
    /// Recording asks `permissions` for the microphone before opening the device.
    private lazy var audio = WechatAudio(
        appId: bundle.appId,
        permission: permissions
    ) { [weak self] event, payload in
        guard let self else { return }
        self.lock.lock()
        let host = self.service
        self.lock.unlock()
        host?.deliver(event: event, payload: payload, webviewIds: [])
    }

    /// `wx.request` / `wx.uploadFile` / `wx.downloadFile` never touch a DOM:
    /// the service realm invokes `create...Task` and waits for a
    /// `on...TaskStateChange` publish. This owns those real `URLSession` tasks
    /// and delivers their state back to the service `JSContext`.
    private lazy var network = WechatNetwork { [weak self] event, payload in
        guard let self else { return }
        // The URLSession delegate queue publishes off the main thread; take the
        // service host under the bridge lock so a concurrent `dispose()` can
        // never hand out a torn-down context.
        self.lock.lock()
        let host = self.service
        self.lock.unlock()
        host?.deliver(event: event, payload: payload, webviewIds: [])
    }

    private var service: WechatServiceHost?
    private var views: [Int: WechatViewHost] = [:]
    private var stack: [PageEntry] = []

    /// Camera operations waiting for the page's WebRTC component to answer.
    ///
    /// `createCameraContext().takePhoto()` reaches native as an `operateCamera`
    /// invoke. The page owns the stream (a `<video>` fed by `getUserMedia`), so
    /// the bridge forwards the operation to that page and keeps the caller's
    /// callback id here until the page publishes `onOperateCameraCallback`.
    ///
    /// The real-device runtime does not allocate a `cid`: only the DevTools
    /// branch (`W.gm`) does. The operation and its answer both carry the
    /// component's `cameraId`, so operations are queued per camera and answered
    /// in order.
    private struct PendingCameraOperation {
        let type: String
        let complete: ([String: Any]) -> Void
    }

    private var cameraOperations: [String: [PendingCameraOperation]] = [:]
    /// The page that currently owns each inserted `<camera>`.
    private var cameraPages: [String: Int] = [:]
    /// Tab pages stay alive after `switchTab`, exactly like WeChat: their
    /// WebView, DOM, scroll position and page instance survive, and switching
    /// back is a z-order change plus `onShow`, not a reload.
    private var tabRouteIds: [String: Int] = [:]
    /// The page currently loading a fresh document, or 0 when none is. The
    /// host draws its own loading over the container until the page paints, so
    /// the gap between a tab being replaced and its successor's first frame is
    /// never an unexplained blank layer. Main thread only.
    private var loadingId = 0
    private var loadingToken = 0
    /// The pages a transition replaced, kept on screen under the host loading.
    /// WeChat leaves the page the user was on visible while the next one boots,
    /// with the loading tile over it, so the frame under the tile is real
    /// content and not an empty layer. They are parked or disposed once the
    /// incoming page paints. Main thread only.
    private var retiring: [(view: WechatViewHost, webviewId: Int)] = []
    private var nextWebviewId = 2
    /// Whether the page background the Mini Program last set is dark, so the
    /// host's own toasts and dialogs can follow the app's theme instead of
    /// assuming a light page. Updated by `wx.setBackgroundColor`, which NOVAX
    /// calls on every `onShow` with the colour of the current theme.
    private var overlayDark = false
    private var launched = false
    private var disposed = false
    /// The interactive edge-back gesture, installed on the page container.
    private var edgeBackGesture: UIScreenEdgePanGestureRecognizer?
    /// The two pages the current drag moves, and the finger's travel. Main
    /// thread only; cleared when the finger lifts or the host is disposed.
    private var dragTop: WechatViewHost?
    private var dragBelow: WechatViewHost?
    private var dragWidth: CGFloat = 0
    private var dragDx: CGFloat = 0

    init(
        bundle: WechatBundle,
        assets: WechatRuntimeAssets,
        listener: Listener,
        container: UIView?,
        permissions: WechatPermissionHandler? = nil
    ) {
        self.bundle = bundle
        self.assets = assets
        self.listener = listener
        self.container = container
        self.storage = WechatStorage(appId: bundle.appId)
        self.permissions = permissions
        super.init()
    }

    func start() {
        lock.lock()
        let alive = !disposed && service == nil
        lock.unlock()
        guard alive else { return }

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            // Paint the page colour behind the views so the gap between a tab
            // being replaced and its successor's first frame is the Mini
            // Program's own background, not the platform view's default white.
            self.container?.backgroundColor = WechatViewHost.pageColor(
                self.bundle.pageBackground
            )
            self.installEdgeBackGesture()
        }

        let host = WechatServiceHost(bundle: bundle, assets: assets, listener: self)
        lock.lock()
        if disposed {
            lock.unlock()
            host.dispose()
            return
        }
        service = host
        lock.unlock()
        host.boot()
        device.start()
    }

    func getPageStack() -> [(route: String, webviewId: Int)] {
        lock.lock()
        let pages = stack.map { ($0.route, $0.webviewId) }
        lock.unlock()
        return pages
    }

    func dispose() {
        lock.lock()
        if disposed {
            lock.unlock()
            return
        }
        disposed = true
        WechatMediaPicker.shared.cancelAll()
        WechatLocationPicker.shared.cancelAll()
        let remaining = Array(views.values)
        views.removeAll()
        stack.removeAll()
        tabRouteIds.removeAll()
        cameraOperations.removeAll()
        cameraPages.removeAll()
        let host = service
        service = nil
        lock.unlock()

        DispatchQueue.main.async { [weak self] in
            for view in remaining {
                view.dispose()
            }
            guard let self else { return }
            for item in self.retiring {
                item.view.dispose()
            }
            self.retiring.removeAll()
            self.loadingId = 0
            self.loadingToken += 1
            if let gesture = self.edgeBackGesture {
                self.container?.removeGestureRecognizer(gesture)
            }
            self.edgeBackGesture = nil
            self.dragTop = nil
            self.dragBelow = nil
        }
        host?.dispose()
        network.dispose()
        dispatcher.dispose()
        device.dispose()
        location.dispose()
        audio.dispose()
    }

    private var isDisposed: Bool {
        lock.lock()
        let value = disposed
        lock.unlock()
        return value
    }

    // MARK: - Service side

    private func handleServicePublish(event: String, payload: Any?, webviewIds: [Int]) {
        if isDisposed { return }

        let name = event.hasPrefix("custom_event_")
            ? String(event.dropFirst("custom_event_".count))
            : event
        if name == "jsbridge:ACK" {
            DispatchQueue.main.async { [weak self] in
                self?.launchEntryPage()
            }
            return
        }

        lock.lock()
        let ids = webviewIds.isEmpty ? Array(views.keys) : webviewIds
        var targets: [WechatViewHost] = []
        for id in ids {
            if let view = views[id] {
                targets.append(view)
            }
        }
        lock.unlock()

        for view in targets {
            view.deliver(event: event, payload: payload)
        }
    }

    private func launchEntryPage() {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in self?.launchEntryPage() }
            return
        }
        lock.lock()
        if disposed || launched {
            lock.unlock()
            return
        }
        launched = true
        let entry = PageEntry(
            route: bundle.entryPage,
            webviewId: 1,
            query: [:]
        )
        stack.append(entry)
        if bundle.isTabPage(entry.route) {
            tabRouteIds[entry.route] = entry.webviewId
        }
        lock.unlock()

        openPage(entry, openType: "appLaunch")
    }

    // MARK: - View side

    /// The controller that presents a media picker: the window's top-most
    /// modal, so a picker opens over a Runtime sheet when the page covered one.
    /// Main thread only.
    private func presenterViewController() -> UIViewController? {
        let sceneWindow = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }
            .first { $0.isKeyWindow }
        let window = container?.window ?? sceneWindow
        var controller = window?.rootViewController
        while let presented = controller?.presentedViewController {
            controller = presented
        }
        return controller
    }

    private func openPage(_ entry: PageEntry, openType: String) {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in
                self?.openPage(entry, openType: openType)
            }
            return
        }

        lock.lock()
        let alive = !disposed
        let alreadyOpen = views[entry.webviewId] != nil
        lock.unlock()
        guard alive else { return }

        if !alreadyOpen {
            let view = WechatViewHost(
                bundle: bundle,
                assets: assets,
                webviewId: entry.webviewId,
                route: entry.route,
                firstPage: entry.webviewId == 1,
                listener: self,
                permissions: permissions
            )
            lock.lock()
            if disposed {
                lock.unlock()
                view.dispose()
                return
            }
            views[entry.webviewId] = view
            lock.unlock()

            view.boot()
            if let container = self.container {
                view.attach(to: container)
            }
            // The entry page is covered by the host's starting card until it
            // reports ready, and a push slides, so only the pages that replace
            // the document raise the host loading.
            if openType != Self.openTypeLaunch, openType != Self.openTypeNavigate {
                beginLoading(entry)
            }
            // Whatever the transition replaced keeps its frame above the new
            // view until that one paints, so the loading tile sits over real
            // content instead of an empty layer.
            raiseRetiring()
            if openType == Self.openTypeNavigate {
                // A pushed page slides in from the right, the way Cupertino
                // does: the host loading is for replacement pages (a tab's
                // first visit, `redirectTo`, `reLaunch`), not for a push.
                view.slideIn(duration: Self.slideDuration)
                viewBelow(entry.webviewId)?.parallax(duration: Self.slideDuration)
            }
        } else {
            // Returning to a page that is still alive (`navigateBack`): the
            // document is already there, it only has to be visible again.
            viewFor(entry.webviewId)?.show(in: container)
            cancelLoading(route: entry.route, webviewId: entry.webviewId)
        }

        deliverRoute(entry, openType: openType)
        listener?.onNavigation(route: entry.route, webviewId: entry.webviewId)
    }

    private func deliverRoute(_ entry: PageEntry, openType: String) {
        let payload: [String: Any] = [
            "path": entry.route,
            "webviewId": entry.webviewId,
            "viewId": "p\(entry.webviewId)",
            "query": entry.query,
            "openType": openType,
            "renderer": "webview",
            "resizing": false,
            "page": ["window": bundle.window]
        ]
        var done = payload
        done["frameset"] = ["webviewId": entry.webviewId]

        service?.deliver(event: "onAppRoute", payload: payload, webviewIds: [])
        service?.deliver(event: "onAppRouteDone", payload: done, webviewIds: [])
    }

    /// `switchTab`: bring a cached tab back, or load it for the first time.
    ///
    /// WeChat keeps every tab page alive. Reusing its webviewId means the
    /// service finds the existing page instance and runs `onHide`/`onShow`
    /// instead of `onLoad`, so the tab keeps its scroll position and data and
    /// appears instantly. Only the first visit to a tab loads a document; the
    /// host draws its loading over that one until the page paints.
    private func switchTab(route: String, query: [String: String]) -> [String: Any] {
        lock.lock()
        if disposed {
            lock.unlock()
            return ["errMsg": "switchTab:fail host is disposed"]
        }
        let outgoingEntries = stack.filter { views[$0.webviewId] != nil }
        let outgoing = outgoingEntries.compactMap { views[$0.webviewId] }
        let outgoingIds = outgoingEntries.map { $0.webviewId }
        stack.removeAll()

        var reuse = false
        let id: Int
        if let cached = tabRouteIds[route], views[cached] != nil {
            id = cached
            reuse = true
        } else {
            id = nextWebviewId
            nextWebviewId += 1
            tabRouteIds[route] = id
        }
        let entry = PageEntry(route: route, webviewId: id, query: query)
        stack.append(entry)
        lock.unlock()

        DispatchQueue.main.async { [weak self] in
            guard let self, !self.isDisposed else { return }
            if reuse {
                self.showTab(entry, others: outgoing, otherIds: outgoingIds)
            } else {
                self.retireOutgoing(outgoing, ids: outgoingIds)
                self.openPage(entry, openType: "switchTab")
            }
        }
        return ["errMsg": "switchTab:ok"]
    }

    /// Main thread only. Re-show a cached tab page. There is nothing to load:
    /// the document is already rendered, and the service only has to run
    /// `onShow`.
    private func showTab(
        _ entry: PageEntry,
        others: [WechatViewHost],
        otherIds: [Int]
    ) {
        guard isTop(entry.webviewId) else { return }
        // A cached tab is already rendered, so a transition still loading is
        // over: settle its frame and clear its loading before showing this one.
        cancelLoading(route: entry.route, webviewId: entry.webviewId)
        // `switchTab` closes every non-tab page above the entry.
        for (index, view) in others.enumerated() where !isCached(otherIds[index]) {
            dropView(otherIds[index], view)
        }
        lock.lock()
        let cached = tabRouteIds
        let target = views[entry.webviewId]
        lock.unlock()
        for (_, id) in cached where id != entry.webviewId {
            viewFor(id)?.hide()
        }
        target?.show(in: container)
        deliverRoute(entry, openType: "switchTab")
        listener?.onNavigation(route: entry.route, webviewId: entry.webviewId)
    }

    /// Main thread only. Retire the pages a transition replaces. They keep
    /// their last frame on screen (touches blocked) until the incoming page
    /// paints, so the host loading floats over the page the user was on. Then a
    /// cached tab is parked, with its DOM and state intact, and everything else
    /// is disposed.
    private func retireOutgoing(_ outgoing: [WechatViewHost], ids: [Int]) {
        finishRetiring()
        guard let container = self.container else {
            for (index, view) in outgoing.enumerated() {
                dropView(ids[index], view)
            }
            return
        }
        for (index, view) in outgoing.enumerated() {
            view.hold(in: container)
            retiring.append((view: view, webviewId: ids[index]))
        }
    }

    /// Main thread only. Keep the retired frames above the view that replaced
    /// them.
    private func raiseRetiring() {
        guard let container = self.container else { return }
        for item in retiring {
            item.view.hold(in: container)
        }
    }

    /// Main thread only. The loading is over: park every retired tab page and
    /// dispose the pages the transition closed.
    private func finishRetiring() {
        guard !retiring.isEmpty else { return }
        let items = retiring
        retiring.removeAll()
        for item in items {
            if isCached(item.webviewId), viewFor(item.webviewId) === item.view {
                item.view.hide()
            } else {
                dropView(item.webviewId, item.view)
            }
        }
    }

    /// Main thread only. Tell the host to draw its loading over the container
    /// until this page paints. The fallback covers a page that never reports a
    /// frame (a broken bundle, a lost route), so the loading cannot stick.
    private func beginLoading(_ entry: PageEntry) {
        loadingToken += 1
        let token = loadingToken
        loadingId = entry.webviewId
        listener?.onPageLoading(route: entry.route, webviewId: entry.webviewId)
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.loadingFallback) {
            [weak self] in
            guard let self, self.loadingToken == token,
                  self.loadingId == entry.webviewId else { return }
            self.endLoading(entry.webviewId)
        }
    }

    /// Main thread only. The page painted (or gave up): clear the loading.
    private func endLoading(_ webviewId: Int) {
        guard loadingId == webviewId else { return }
        loadingId = 0
        finishRetiring()
        lock.lock()
        let route = stack.first(where: { $0.webviewId == webviewId })?.route ?? ""
        lock.unlock()
        listener?.onPagePainted(route: route, webviewId: webviewId)
    }

    /// Main thread only. The page now on screen is already rendered (a cached
    /// tab, or a view coming back from the stack), so a load that was still in
    /// flight is no longer covering anything.
    private func cancelLoading(route: String, webviewId: Int) {
        guard loadingId != 0 else { return }
        loadingId = 0
        loadingToken += 1
        finishRetiring()
        listener?.onPagePainted(route: route, webviewId: webviewId)
    }

    private func viewFor(_ webviewId: Int) -> WechatViewHost? {
        lock.lock()
        let view = views[webviewId]
        lock.unlock()
        return view
    }

    /// The page on top of the stack, i.e. the one the keyboard belongs to.
    private func topView() -> WechatViewHost? {
        lock.lock()
        let id = stack.last?.webviewId ?? 0
        lock.unlock()
        return id == 0 ? nil : viewFor(id)
    }

    private func isCached(_ webviewId: Int) -> Bool {
        lock.lock()
        let cached = tabRouteIds.values.contains(webviewId)
        lock.unlock()
        return cached
    }

    private func isTop(_ webviewId: Int) -> Bool {
        lock.lock()
        let top = stack.last?.webviewId
        lock.unlock()
        return top == webviewId
    }

    /// Main thread only. Forget a view and tear it down.
    private func dropView(_ webviewId: Int, _ view: WechatViewHost) {
        lock.lock()
        if views[webviewId] === view {
            views.removeValue(forKey: webviewId)
        }
        cameraPages = cameraPages.filter { $0.value != webviewId }
        lock.unlock()
        view.dispose()
    }

    /// Pop the pages above `index` out of the stack and hand their views back,
    /// so the caller can slide them off before disposing them.
    private func takeViewsAbove(_ index: Int) -> [WechatViewHost] {
        var popped: [WechatViewHost] = []
        lock.lock()
        if index + 1 < stack.count {
            let tail = Array(stack[(index + 1)...])
            stack.removeSubrange((index + 1)...)
            for entry in tail {
                if let view = views.removeValue(forKey: entry.webviewId) {
                    popped.append(view)
                }
            }
        }
        lock.unlock()
        return popped
    }

    /// The page directly under `webviewId` in the stack.
    private func viewBelow(_ webviewId: Int) -> WechatViewHost? {
        lock.lock()
        let belowId: Int?
        if let position = stack.firstIndex(where: { $0.webviewId == webviewId }),
           position > 0 {
            belowId = stack[position - 1].webviewId
        } else {
            belowId = nil
        }
        lock.unlock()
        return belowId.flatMap { viewFor($0) }
    }

    // MARK: - Interactive edge back

    /// Install the left-edge drag on the container. The bridge moves the two
    /// page views and decides whether the pop completes, so the gesture and
    /// the programmatic `navigateBack` share one stack.
    private func installEdgeBackGesture() {
        guard edgeBackGesture == nil, let container else { return }
        let gesture = UIScreenEdgePanGestureRecognizer(
            target: self,
            action: #selector(handleEdgeBack(_:))
        )
        gesture.edges = .left
        gesture.delegate = self
        container.addGestureRecognizer(gesture)
        edgeBackGesture = gesture
    }

    @objc private func handleEdgeBack(_ gesture: UIScreenEdgePanGestureRecognizer) {
        guard let container else { return }
        let width = container.bounds.width
        guard width > 0 else { return }
        switch gesture.state {
        case .began:
            beginEdgeBack(width: width)
        case .changed:
            dragEdgeBack(dx: gesture.translation(in: container).x, width: width)
        case .ended:
            endEdgeBack(
                dx: gesture.translation(in: container).x,
                velocityX: gesture.velocity(in: container).x,
                width: width
            )
        case .cancelled, .failed:
            cancelEdgeBack()
        default:
            break
        }
    }

    private func beginEdgeBack(width: CGFloat) {
        lock.lock()
        let pages: (below: PageEntry, top: PageEntry)?
        if stack.count >= 2 {
            pages = (stack[stack.count - 2], stack[stack.count - 1])
        } else {
            pages = nil
        }
        lock.unlock()
        guard let pages,
              let container,
              let below = viewFor(pages.below.webviewId),
              let top = viewFor(pages.top.webviewId)
        else { return }
        dragTop = top
        dragBelow = below
        dragWidth = width
        dragDx = 0
        // The page under the push may be parked (a cached tab); bringing it
        // back is exactly what the drag reveals.
        below.show(in: container)
        top.raise(in: container)
        below.dragTo(-width * Self.parallax)
        top.dragTo(0)
    }

    private func dragEdgeBack(dx: CGFloat, width: CGFloat) {
        guard let top = dragTop, let below = dragBelow else { return }
        let x = min(max(dx, 0), width)
        dragDx = x
        top.dragTo(x)
        below.dragTo(-width * Self.parallax + width * Self.parallax * (x / width))
    }

    private func endEdgeBack(dx: CGFloat, velocityX: CGFloat, width: CGFloat) {
        let x = min(max(dx, 0), width)
        if x > width * Self.commitFraction || velocityX > width * Self.flingFraction {
            commitEdgeBack()
        } else {
            cancelEdgeBack()
        }
    }

    /// Finish the drag as a pop: the top leaves, the target returns to rest.
    private func commitEdgeBack() {
        let width = dragWidth
        let dx = dragDx
        guard dragTop != nil, let below = dragBelow,
              width > 0, let container
        else {
            dragTop = nil
            dragBelow = nil
            return
        }
        dragTop = nil
        dragBelow = nil

        lock.lock()
        let index = stack.count - 2
        let target = index >= 0 ? stack[index] : nil
        lock.unlock()
        guard index >= 0, let target else { return }

        let popped = takeViewsAbove(index)
        let duration = settleDuration(fraction: (width - dx) / width)
        openPage(target, openType: "navigateBack")
        // `show` resets the target; put it back where the finger left it, then
        // let both pages finish together.
        below.dragTo(-width * Self.parallax + width * Self.parallax * (dx / width))
        below.settleTo(0, duration: duration)
        for view in popped {
            view.raise(in: container)
            view.settleTo(width, duration: duration) {
                view.dispose()
            }
        }
    }

    /// The drag did not pass the threshold: both pages go back to rest.
    private func cancelEdgeBack() {
        let top = dragTop
        let below = dragBelow
        let width = dragWidth
        dragTop = nil
        dragBelow = nil
        guard let top, let below, width > 0 else { return }
        let duration = settleDuration(fraction: dragDx / width)
        top.settleTo(0, duration: duration)
        below.settleTo(-width * Self.parallax, duration: duration)
    }

    private func settleDuration(fraction: CGFloat) -> TimeInterval {
        let clamped = min(max(fraction, 0), 1)
        return max(Self.slideDuration * TimeInterval(clamped), 0.08)
    }

    // MARK: - URL parsing

    private func parseRouteURL(
        _ raw: String
    ) -> (route: String, query: [String: String])? {
        var url = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !url.isEmpty else { return nil }
        if url.hasPrefix("/") {
            url.removeFirst()
        }

        let queryIndex = url.firstIndex(of: "?")
        var route = queryIndex.map { String(url[..<$0]) } ?? url
        route = route.trimmingCharacters(in: .whitespacesAndNewlines)
        if route.hasPrefix("./") {
            route.removeFirst(2)
        }
        if route.hasSuffix(".html") {
            route.removeLast(5)
        }
        guard !route.isEmpty else { return nil }

        var query: [String: String] = [:]
        if let queryIndex {
            let encoded = String(url[url.index(after: queryIndex)...])
            for pair in encoded.split(separator: "&", omittingEmptySubsequences: true) {
                let parts = pair.split(
                    separator: "=",
                    maxSplits: 1,
                    omittingEmptySubsequences: false
                )
                let key = decode(parts.first.map(String.init) ?? "")
                let value = parts.count > 1 ? decode(String(parts[1])) : ""
                query[key] = value
            }
        }

        return (route, query)
    }

    private func decode(_ value: String) -> String {
        value
            .replacingOccurrences(of: "+", with: " ")
            .removingPercentEncoding ?? value
    }

    /// How long the host loading may cover a page that never reports
    /// `onPainted`.
    static let loadingFallback: TimeInterval = 2.5

    /// The `openType` of the entry page, which the starting card covers.
    static let openTypeLaunch = "appLaunch"

    /// `navigateTo` pushes a page: it slides in, it does not show loading.
    static let openTypeNavigate = "navigateTo"

    /// How long the Cupertino-style push/pop slide runs.
    static let slideDuration: TimeInterval = 0.3

    /// How far the page under a push steps left, matching the push motion.
    static let parallax: CGFloat = 0.3

    /// A drag past this fraction of the width completes the pop.
    static let commitFraction: CGFloat = 0.35

    /// Or a fling faster than this many widths per second.
    static let flingFraction: CGFloat = 1.5

    /// The service-side `jsbridge:SYNC` for a view that published its own.
    ///
    /// `WAWebview.js` sends `{enableNTrans, id, extra}`, and with native
    /// transport off `id` is `undefined`. WAService treats the *second*
    /// argument of `subscribeHandler` as the client id when the payload has
    /// none, but both native hosts pass an id array there, so the host stamps
    /// the source webview id into the payload exactly like the entry handshake
    /// in `onReady()` does.
    static func syncPayload(_ payload: Any?, webviewId: Int) -> [String: Any] {
        var sync = payload as? [String: Any] ?? [:]
        if sync["id"] == nil || sync["id"] is NSNull {
            sync["id"] = webviewId
        }
        return sync
    }
}

// MARK: - WechatServiceHost.Listener

extension WechatRuntimeBridge: WechatServiceHost.Listener {
    func onReady() {
        guard !isDisposed else { return }
        service?.deliver(
            event: "custom_event_jsbridge:SYNC",
            payload: ["id": 1, "enableNTrans": false],
            webviewIds: [1]
        )
    }

    func onInvoke(api: String, argsJson: String, callbackId: String) -> String? {
        let complete: ([String: Any]) -> Void = { [weak self] result in
            self?.service?.invokeCallback(callbackId: callbackId, result: result)
        }
        switch handleHostApi(api: api, argsJson: argsJson, view: nil, complete: complete) {
        case let .answered(result):
            guard let result else { return nil }
            return WechatJson.scriptJson(result)

        case .notHandled:
            let result = dispatcher.dispatch(
                api: api,
                argsJson: argsJson,
                complete: complete
            )
            guard let result else { return nil }
            return WechatJson.scriptJson(result)
        }
    }

    // MARK: - Host-owned APIs (camera, permission)

    /// APIs the relay answers itself because they need the page views or the
    /// embedder, which the generic dispatcher does not own.
    private func handleHostApi(
        api: String,
        argsJson: String,
        view: WechatViewHost?,
        complete: @escaping ([String: Any]) -> Void
    ) -> HostApiResult {
        let args = WechatJson.parseObject(argsJson) ?? [:]
        // Real location: a fresh fix, a fuzzy city pair, the continuous update
        // stream and the system map. These APIs ask the embedder for
        // `scope.userLocation` first and answer asynchronously afterwards.
        if WechatLocation.apis.contains(api) {
            return .answered(location.handle(api: api, args: args, complete: complete))
        }
        // Real audio: inner audio contexts, the background player, the recorder
        // and the legacy voice APIs. Recording asks the embedder for the
        // microphone before it opens the device.
        if WechatAudio.apis.contains(api) {
            return .answered(audio.handle(api: api, args: args, complete: complete))
        }
        switch api {
        case "operateCamera":
            return .answered(operateCamera(args: args, complete: complete))
        case "authorize":
            return .answered(authorize(args: args, complete: complete))

        // `wx.chooseLocation` opens the shared Tencent map picker over the
        // page. It answers asynchronously, like the media pickers; the locate
        // button calls the same real `getLocation`. `choosePoi` stays
        // `fail not supported` (it has no map).
        case "chooseLocation":
            let present: () -> Void = { [weak self] in
                guard let self else { return }
                guard let presenter = self.presenterViewController() else {
                    complete(["errMsg": "chooseLocation:fail no presenter"])
                    return
                }
                let request = WechatLocationPicker.fromArgs(
                    api: api,
                    args: args,
                    locate: { [weak self] answer in
                        // The locate button must not open QChat's allow sheet
                        // behind the full-screen map, where nobody can see it.
                        // The sheet already ran before the picker opened; if
                        // the permission is still missing, say so honestly.
                        guard let self, WechatLocationPicker.canLocate() else {
                            answer.send(["errMsg": "getLocation:fail auth deny"])
                            return
                        }
                        _ = self.location.handle(
                            api: "getLocation",
                            args: ["type": "gcj02"],
                            complete: answer.send
                        )
                    },
                    autoLocate: WechatLocationPicker.canLocate()
                )
                WechatLocationPicker.shared.pick(
                    request: request,
                    presenter: presenter,
                    complete: complete
                )
            }
            // Ask while the host's own dialog is on top, not behind the map.
            let launch: () -> Void = { [weak self] in
                guard let self else { return }
                if WechatLocationPicker.canLocate() {
                    present()
                } else if let permissions = self.permissions {
                    permissions.request(permission: WechatPermission.location) { _ in
                        DispatchQueue.main.async(execute: present)
                    }
                } else {
                    present()
                }
            }
            if Thread.isMainThread {
                launch()
            } else {
                DispatchQueue.main.async(execute: launch)
            }
            return .answered(nil)

        // Real network tasks. The create call answers with the task id the base
        // library stores, and the completion/progress state arrives later as an
        // `on...TaskStateChange` service event.
        case "createRequestTask", "createRequestTaskAsync",
             "createCellularNetworkRequestTaskAsync":
            return .answered(network.create(kind: .request, api: api, args: args))

        case "createDownloadTask", "createDownloadTaskAsync":
            return .answered(network.create(kind: .download, api: api, args: args))

        case "createUploadTask", "createUploadTaskAsync":
            return .answered(network.create(kind: .upload, api: api, args: args))

        case "operateRequestTask", "operateDownloadTask", "operateUploadTask":
            return .answered(network.operate(api: api, args: args))

        // The window background behind the page: what a bounce reveals and
        // what a light/dark switch repaints (NOVAX calls it on every
        // `onShow`). Both the container and every live page take it, so a page
        // that is still on screen during a transition matches too.
        case "setBackgroundColor":
            return .answered(setWindowBackground(args: args))

        // `wx.showToast` / `wx.showLoading` / `wx.showModal` are native sheets
        // in WeChat. This host has no native layer above the page, so
        // `__qchatUI` draws them inside the page. Answering `ok` without
        // drawing anything made every result NOVAX reports - an order placed,
        // an order rejected for an insufficient balance - look like a dead
        // button.
        case "showToast", "hideToast", "showLoading", "hideLoading":
            return .answered(overlay(api: api, args: args, view: view))

        case "showModal":
            guard let target = view ?? topView() else {
                return .answered(["errMsg": "showModal:fail no page"])
            }
            // `nil` keeps the base library's callback: the overlay answers it
            // through `__qchatDialog` once the user chooses.
            target.ui("modal", options: overlayOptions(args, callbackId: nil))
            return .answered(nil)

        // The overlay's answer to `wx.showModal`, sent with the callback id
        // `showModal` handed it. This is what resolves the caller's `success`
        // callback with `confirm` / `cancel`.
        case "__qchatDialog":
            let callback = args["callback"] as? String ?? ""
            let result: [String: Any] = [
                "errMsg": "showModal:ok",
                "confirm": args["confirm"] as? Bool ?? false,
                "cancel": args["cancel"] as? Bool ?? false,
            ]
            // The dialogue was opened by `wx.showModal` in the service realm,
            // so the id it carries belongs to the service's callback table -
            // not to the view that drew the overlay.
            if !callback.isEmpty {
                service?.invokeCallback(callbackId: callback, result: result)
            }
            return .answered(["errMsg": "__qchatDialog:ok"])

        default:
            return .notHandled
        }
    }

    /// `wx.setBackgroundColor`: validate the literals the way WeChat does and
    /// repaint the container and every live page.
    private func setWindowBackground(args: [String: Any]) -> [String: Any] {
        guard let raw = args["backgroundColor"] as? String,
              let color = windowColor(raw) else {
            return ["errMsg": "setBackgroundColor:fail invalid color"]
        }
        for key in ["backgroundColorTop", "backgroundColorBottom"] {
            if let value = args[key] as? String, windowColor(value) == nil {
                return ["errMsg": "setBackgroundColor:fail invalid color"]
            }
        }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.container?.backgroundColor = color
            for view in self.views.values {
                view.setWindowBackground(color)
            }
        }
        // The host's own toasts and dialogs follow the app's theme.
        overlayDark = luminance(color) < 0.5
        return ["errMsg": "setBackgroundColor:ok"]
    }

    /// Relative luminance of a colour, 0 (black) to 1 (white).
    private func luminance(_ color: UIColor) -> Double {
        var red: CGFloat = 0
        var green: CGFloat = 0
        var blue: CGFloat = 0
        var alpha: CGFloat = 0
        guard color.getRed(&red, green: &green, blue: &blue, alpha: &alpha) else {
            return 1
        }
        func channel(_ value: CGFloat) -> Double {
            let channel = Double(value)
            return channel <= 0.03928
                ? channel / 12.92
                : pow((channel + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
    }

    // MARK: - Host overlays (toast, loading, modal)

    /// `wx.showToast` / `wx.showLoading` and their hide calls: draw on the page
    /// that asked, or on the page on top when the service asked, and answer `ok`.
    private func overlay(api: String, args: [String: Any], view: WechatViewHost?) -> [String: Any] {
        let method: String
        switch api {
        case "showToast": method = "toast"
        case "hideToast": method = "hideToast"
        case "showLoading": method = "loading"
        default: method = "hideLoading"
        }
        (view ?? topView())?.ui(method, options: overlayOptions(args, callbackId: nil))
        return ["errMsg": "\(api):ok"]
    }

    /// The subset of a `wx.showToast` / `wx.showModal` argument object the
    /// overlay understands, plus the callback id a dialog answers with.
    private func overlayOptions(_ args: [String: Any], callbackId: String?) -> [String: Any] {
        var options: [String: Any] = [:]
        for key in [
            "title", "content", "cancelText", "confirmText", "cancelColor", "confirmColor",
            "duration", "mask", "showCancel",
        ] {
            if let value = args[key] { options[key] = value }
        }
        if let callbackId { options["callback"] = callbackId }
        options["dark"] = overlayDark
        return options
    }

    /// `#RGB` / `#RRGGBB` to a colour, or nil when the literal is not one.
    private func windowColor(_ hex: String) -> UIColor? {
        let digits = hex.trimmingCharacters(in: .whitespaces)
            .replacingOccurrences(of: "#", with: "")
        guard digits.count == 3 || digits.count == 6,
              digits.allSatisfy({ $0.isHexDigit }) else { return nil }
        return WechatViewHost.pageColor(hex.trimmingCharacters(in: .whitespaces))
    }

    /// Forward a `wx.createCameraContext()` operation to the page that owns the
    /// stream.
    ///
    /// The page's `<camera>` component is the one holding the `getUserMedia`
    /// track, so `takePhoto`/`startRecord`/`stopRecord` are executed there and
    /// answered through `onOperateCameraCallback`. Returning nil keeps the
    /// caller's callback pending until that publish arrives.
    private func operateCamera(
        args: [String: Any],
        complete: @escaping ([String: Any]) -> Void
    ) -> [String: Any]? {
        let type = args["type"] as? String ?? ""
        let cameraId = Self.cameraIdString(args["cameraId"])
        guard !cameraId.isEmpty else {
            return ["errMsg": "operateCamera:fail no camera"]
        }
        if type == "listenFrameChange" || type == "closeFrameChange" {
            // The web target streams frames inside the page and cannot put an
            // ImageBitmap across the JSON bridge. Say so instead of answering
            // `ok` while never calling the listener.
            return ["errMsg": "operateCamera:fail not supported"]
        }

        lock.lock()
        // Prefer the page that published `cameraInserted` for this id; a page
        // covered by a `navigateTo` still owns its camera context. Fall back to
        // the visible page for an operation that raced the insert event.
        let targetId = cameraPages[cameraId] ?? stack.last?.webviewId
        let target = targetId.flatMap { views[$0] }
        if target != nil,
           type == "takePhoto" || type == "startRecord" || type == "stopRecord" {
            cameraOperations[cameraId, default: []].append(
                PendingCameraOperation(type: type, complete: complete)
            )
        }
        lock.unlock()

        guard let target else {
            return ["errMsg": "operateCamera:fail no camera"]
        }
        target.deliver(event: "operateCamera", payload: args)
        switch type {
        case "takePhoto", "startRecord", "stopRecord":
            return nil
        default:
            return ["errMsg": "operateCamera:ok"]
        }
    }

    /// Resolve a forwarded camera operation from the page's publish.
    ///
    /// The runtime's completion funnel (`Z` in `WAService.js`) is called with
    /// the invoke name — `operateCamera` — and only routes the answer to
    /// `success` when `errMsg` starts with `operateCamera:ok`. The operation's
    /// own name (`takePhoto:ok`, ...) is the DevTools path, which does not go
    /// through that funnel, so it must not be used here.
    private func answerCameraOperation(_ payload: Any?) {
        guard let data = payload as? [String: Any] else { return }
        let cameraId = Self.cameraIdString(data["cameraId"])
        guard !cameraId.isEmpty else { return }

        lock.lock()
        guard var queue = cameraOperations[cameraId], !queue.isEmpty else {
            lock.unlock()
            return
        }
        let operation = queue.removeFirst()
        if queue.isEmpty {
            cameraOperations.removeValue(forKey: cameraId)
        } else {
            cameraOperations[cameraId] = queue
        }
        lock.unlock()

        let result: [String: Any]
        switch operation.type {
        case "startRecord":
            result = ["errMsg": "operateCamera:ok"]

        case "takePhoto":
            let image = Self.decodeBase64(data["imageData"] as? String)
            let url = image.flatMap {
                WechatRuntimeAssets.writeTempFile($0, fileExtension: "jpg")
            }
            if let image, let url {
                var answer: [String: Any] = [
                    "errMsg": "operateCamera:ok",
                    "tempImagePath": url.absoluteString
                ]
                if let size = Self.imageSize(image) {
                    answer["width"] = size.width
                    answer["height"] = size.height
                }
                result = answer
            } else {
                result = ["errMsg": "operateCamera:fail encode failed"]
            }

        case "stopRecord":
            let video = Self.decodeBase64(data["videoData"] as? String)
            let videoURL = video.flatMap {
                WechatRuntimeAssets.writeTempFile(
                    $0,
                    fileExtension: Self.videoExtension($0)
                )
            }
            let thumb = Self.decodeBase64(data["imageData"] as? String)
            let thumbURL = thumb.flatMap {
                WechatRuntimeAssets.writeTempFile($0, fileExtension: "jpg")
            }
            if let videoURL {
                var answer: [String: Any] = [
                    "errMsg": "operateCamera:ok",
                    "tempVideoPath": videoURL.absoluteString
                ]
                if let thumbURL {
                    answer["tempThumbPath"] = thumbURL.absoluteString
                }
                result = answer
            } else {
                result = ["errMsg": "operateCamera:fail encode failed"]
            }

        default:
            result = ["errMsg": "operateCamera:ok"]
        }
        operation.complete(result)
    }

    /// `wx.authorize` for the scopes this host can actually grant: camera,
    /// microphone and location. Every other scope is answered `ok` — the base
    /// library keeps them for APIs the host does not implement, and refusing
    /// here would break unrelated flows.
    private func authorize(
        args: [String: Any],
        complete: @escaping ([String: Any]) -> Void
    ) -> [String: Any]? {
        let permission: String
        switch args["scope"] as? String ?? "" {
        case "scope.camera":
            permission = WechatPermission.camera
        case "scope.record":
            permission = WechatPermission.microphone
        case "scope.userLocation":
            permission = WechatPermission.location
        default:
            return ["errMsg": "authorize:ok"]
        }
        guard let permissions else {
            return ["errMsg": "authorize:fail no permission handler"]
        }
        permissions.request(permission: permission) { granted in
            complete([
                "errMsg": granted ? "authorize:ok" : "authorize:fail auth deny"
            ])
        }
        return nil
    }

    // MARK: - Camera helpers

    private static func cameraIdString(_ value: Any?) -> String {
        switch value {
        case let text as String:
            return text
        case let number as NSNumber:
            return number.stringValue
        default:
            return ""
        }
    }

    /// Accept both a bare base64 body and a full `data:<mime>;base64,` URL.
    private static func decodeBase64(_ text: String?) -> Data? {
        guard var text, !text.isEmpty else { return nil }
        if text.hasPrefix("data:"), let comma = text.firstIndex(of: ",") {
            text = String(text[text.index(after: comma)...])
        }
        guard let data = Data(base64Encoded: text, options: .ignoreUnknownCharacters),
              !data.isEmpty else {
            return nil
        }
        return data
    }

    private static func imageSize(_ data: Data) -> (width: Int, height: Int)? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil)
                as? [String: Any],
              let width = properties[kCGImagePropertyPixelWidth as String] as? NSNumber,
              let height = properties[kCGImagePropertyPixelHeight as String] as? NSNumber,
              width.intValue > 0, height.intValue > 0 else {
            return nil
        }
        return (width.intValue, height.intValue)
    }

    /// `stopRecord` hands back the recorder's mime result, not its name: WebM on
    /// Chromium, MP4 on WebKit. The temp file's extension drives the MIME type
    /// the page's scheme handler serves, so sniff the EBML magic instead of
    /// assuming one container.
    private static func videoExtension(_ data: Data) -> String {
        let magic: [UInt8] = [0x1A, 0x45, 0xDF, 0xA3]
        guard data.count >= magic.count else { return "mp4" }
        let head = Array(data.prefix(magic.count))
        return head == magic ? "webm" : "mp4"
    }

    func onPublish(event: String, payload: Any?, webviewIds: [Int]) {
        handleServicePublish(event: event, payload: payload, webviewIds: webviewIds)
    }

    func onLog(line: String) {
        DispatchQueue.main.async { [weak self] in
            self?.listener?.onLog(line: line)
        }
    }

    func onError(code: String, message: String) {
        DispatchQueue.main.async { [weak self] in
            self?.listener?.onError(code: code, message: message)
        }
    }
}

// MARK: - WechatViewHost.Listener

extension WechatRuntimeBridge: WechatViewHost.Listener {
    func onCreated(webviewId: Int, view: WKWebView) {
        // The view attaches itself in boot(); this hook exists so a future
        // platform view can hand the WKWebView to Flutter.
    }

    func onReady(webviewId: Int) {
        listener?.onLog(line: "view \(webviewId) ready")
        lock.lock()
        let route = stack.first(where: { $0.webviewId == webviewId })?.route
        lock.unlock()
        guard let route else { return }
        listener?.onPageReady(route: route, webviewId: webviewId)
    }

    func onPainted(webviewId: Int) {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in
                self?.onPainted(webviewId: webviewId)
            }
            return
        }
        lock.lock()
        let top = stack.last?.webviewId
        lock.unlock()
        // Only the page on top of the stack may clear the loading it raised; a
        // superseded page's late frame must not hide it.
        guard top == webviewId else { return }
        endLoading(webviewId)
    }

    func onInvoke(
        webviewId: Int,
        api: String,
        argsJson: String,
        callbackId: String
    ) {
        let complete: ([String: Any]) -> Void = { [weak self] result in
            guard let self else { return }
            self.viewFor(webviewId)?.invokeCallback(callbackId, result: result)
        }
        switch handleHostApi(
            api: api,
            argsJson: argsJson,
            view: viewFor(webviewId),
            complete: complete
        ) {
        case let .answered(result):
            if let result {
                viewFor(webviewId)?.invokeCallback(callbackId, result: result)
            }
        case .notHandled:
            let result = dispatcher.dispatch(
                api: api,
                argsJson: argsJson,
                complete: complete
            )
            if let result {
                viewFor(webviewId)?.invokeCallback(callbackId, result: result)
            }
        }
    }

    func onPublish(
        webviewId: Int,
        event: String,
        payload: Any?,
        webviewIds: [Int]
    ) {
        guard !isDisposed else { return }

        let baseName = event.hasPrefix("custom_event_")
            ? String(event.dropFirst("custom_event_".count))
            : event
        if baseName == "cameraInserted" {
            let cameraId = Self.cameraIdString((payload as? [String: Any])?["cameraId"])
            if !cameraId.isEmpty {
                lock.lock()
                cameraPages[cameraId] = webviewId
                lock.unlock()
            }
        } else if baseName == "cameraRemoved" {
            let cameraId = Self.cameraIdString((payload as? [String: Any])?["cameraId"])
            if !cameraId.isEmpty {
                lock.lock()
                cameraPages.removeValue(forKey: cameraId)
                lock.unlock()
            }
        } else if baseName == "onOperateCameraCallback" {
            answerCameraOperation(payload)
        }
        if event == "jsbridge:SYNC" || event == "custom_event_jsbridge:SYNC" {
            // Register this webview with the service message channel. WAService
            // keys every outbound publish by client id and flushes a client's
            // queue only from its `jsbridge:SYNC` subscription (`addClient`).
            // The entry page works because `onReady()` sends that SYNC, but a
            // view created after launch (`navigateTo`, `switchTab`,
            // `redirectTo`, `reLaunch`) used to be answered locally and never
            // registered: every `appDataChange`/`vdSyncBatch` for it stayed
            // queued and the page stayed blank.
            service?.deliver(
                event: "custom_event_jsbridge:SYNC",
                payload: Self.syncPayload(payload, webviewId: webviewId),
                webviewIds: [webviewId]
            )
            // Let WAWebview finish its post-boot registerEvent pass before the
            // ACK, exactly like the verified page-frame shell.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.01) { [weak self] in
                guard let self, !self.isDisposed else { return }
                self.lock.lock()
                let view = self.views[webviewId]
                self.lock.unlock()
                view?.deliver(
                    event: "jsbridge:ACK",
                    payload: ["enableNTrans": false]
                )
            }
            return
        }

        let name = event.hasPrefix("custom_event_")
            ? event
            : "custom_event_\(event)"
        let ids = webviewIds.isEmpty ? [webviewId] : webviewIds
        service?.deliver(event: name, payload: payload, webviewIds: ids)
    }
}

// MARK: - WechatNavigationHandling

extension WechatRuntimeBridge: WechatNavigationHandling {
    func navigateTo(url: String) -> [String: Any] {
        let parsed = parseRouteURL(url)
        guard let parsed, bundle.pages.contains(parsed.route) else {
            return [
                "errMsg": "navigateTo:fail page \"\(parsed?.route ?? url)\" is not found"
            ]
        }

        lock.lock()
        if disposed {
            lock.unlock()
            return ["errMsg": "navigateTo:fail host is disposed"]
        }
        let id = nextWebviewId
        nextWebviewId += 1
        let entry = PageEntry(route: parsed.route, webviewId: id, query: parsed.query)
        stack.append(entry)
        lock.unlock()

        DispatchQueue.main.async { [weak self] in
            self?.openPage(entry, openType: "navigateTo")
        }
        return ["errMsg": "navigateTo:ok"]
    }

    func navigateBack(delta: Int) -> [String: Any] {
        lock.lock()
        if stack.count <= 1 {
            lock.unlock()
            return [
                "errMsg": "navigateBack:fail cannot navigate back at first page."
            ]
        }
        let index = max(0, stack.count - 1 - max(1, delta))
        let target = stack[index]
        lock.unlock()

        let popped = takeViewsAbove(index)
        DispatchQueue.main.async { [weak self] in
            guard let self, !self.isDisposed else {
                for view in popped {
                    view.dispose()
                }
                return
            }
            self.openPage(target, openType: "navigateBack")
            // The target comes back from the left while the popped page
            // leaves to the right.
            self.viewFor(target.webviewId)?.slideBack(
                duration: Self.slideDuration
            )
            guard let container = self.container else {
                for view in popped {
                    view.dispose()
                }
                return
            }
            for view in popped {
                // The popped page slides off to the right, revealing the page
                // underneath the way a pop does.
                view.raise(in: container)
                view.slideOut(duration: Self.slideDuration) {
                    view.dispose()
                }
            }
        }
        return ["errMsg": "navigateBack:ok"]
    }

    func replaceRoute(url: String, type: String) -> [String: Any] {
        let parsed = parseRouteURL(url)
        guard let parsed, bundle.pages.contains(parsed.route) else {
            return [
                "errMsg": "\(type):fail page \"\(parsed?.route ?? url)\" is not found"
            ]
        }
        if type == "switchTab" {
            return switchTab(route: parsed.route, query: parsed.query)
        }

        lock.lock()
        if disposed {
            lock.unlock()
            return ["errMsg": "\(type):fail host is disposed"]
        }
        // `redirectTo` / `reLaunch` replace the document, so the pages they
        // close are gone for good and drop out of the tab cache.
        let outgoing = Array(views.values)
        let outgoingIds = Array(views.keys)
        views.removeAll()
        stack.removeAll()
        tabRouteIds.removeAll()
        let id = nextWebviewId
        nextWebviewId += 1
        let entry = PageEntry(route: parsed.route, webviewId: id, query: parsed.query)
        stack.append(entry)
        lock.unlock()

        DispatchQueue.main.async { [weak self] in
            guard let self, !self.isDisposed else { return }
            self.retireOutgoing(outgoing, ids: outgoingIds)
            self.openPage(entry, openType: type)
        }
        return ["errMsg": "\(type):ok"]
    }
}

// MARK: - Edge back gesture

extension WechatRuntimeBridge: UIGestureRecognizerDelegate {
    /// Never begin the drag unless there is a page above the entry page.
    func gestureRecognizerShouldBegin(
        _ gestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        guard gestureRecognizer === edgeBackGesture else { return true }
        lock.lock()
        let canGoBack = !disposed && stack.count > 1
        lock.unlock()
        return canGoBack
    }
}
