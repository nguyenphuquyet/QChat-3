import Foundation
import UIKit

/// Public entry point for the official WeChat runtime tier on iOS.
///
/// ```swift
/// let host = WechatRuntimeHost(
///     bundleRoot: versionDir,   // Documents/miniapps/apps/<id>/versions/<v>
///     appId: "com.example.hello",
///     version: "1.0.0"
/// )
/// host.start(container: pageContainer, listener: self)
/// ```
///
/// `detects` is the runtime-type switch the launcher uses: a bundle whose
/// `manifest.json` says `qchat-miniapp-bundle` goes to this host, while
/// `qchat-view-bundle` packages stay on the existing independent runtime.
///
/// This class is deliberately not a Flutter platform view yet. The Flutter
/// launcher still opens the old runtime; wiring the container and the navigation
/// title to Dart is the next slice, once this host has device evidence.
public final class WechatRuntimeHost {
    public protocol Listener: AnyObject {
        func onLog(line: String)
        func onError(code: String, message: String)
        func onNavigation(route: String, webviewId: Int)
        /// The page document finished loading. The entry page's first call is
        /// the signal a launcher should use instead of "start() returned".
        func onPageReady(route: String, webviewId: Int)
        /// A fresh document started loading. The host should draw its own
        /// loading until `onPagePainted` arrives.
        func onPageLoading(route: String, webviewId: Int)
        /// The loading page painted its first frame of real content.
        func onPagePainted(route: String, webviewId: Int)
    }

    private let bundleRoot: URL
    private let appId: String
    private let version: String
    private let permissions: WechatPermissionHandler?
    private weak var listener: Listener?
    private var bridge: WechatRuntimeBridge?

    public init(
        bundleRoot: URL,
        appId: String,
        version: String,
        permissions: WechatPermissionHandler? = nil
    ) {
        self.bundleRoot = bundleRoot
        self.appId = appId
        self.version = version
        self.permissions = permissions
    }

    /// Runtime-type probe used by the launcher before choosing a host. Never
    /// throws; an unreadable manifest is "not this runtime".
    public static func detects(rootDir: URL) -> Bool {
        WechatBundle.detects(rootDir)
    }

    /// Read and verify the bundle, verify the vendored Base Library, then boot
    /// the service and the entry page. Returns false and reports a code when the
    /// package or the runtime is not usable.
    @discardableResult
    public func start(container: UIView?, listener: Listener) -> Bool {
        if bridge != nil { return true }
        self.listener = listener

        let bundle: WechatBundle
        do {
            bundle = try WechatBundle.read(
                rootDir: bundleRoot,
                appId: appId,
                version: version
            )
        } catch let error as WechatBundleError {
            listener.onError(code: error.code, message: error.message)
            return false
        } catch {
            listener.onError(
                code: "bundle-invalid",
                message: error.localizedDescription
            )
            return false
        }

        let assets = WechatRuntimeAssets()
        let verification = assets.verify()
        guard verification.ok else {
            listener.onError(code: verification.code, message: verification.message)
            return false
        }

        let created = WechatRuntimeBridge(
            bundle: bundle,
            assets: assets,
            listener: self,
            container: container,
            permissions: permissions
        )
        bridge = created
        created.start()
        return true
    }

    public func stop() {
        bridge?.dispose()
        bridge = nil
    }

    /// The host-owned stack, e.g. for `onAppRouteDone` diagnostics.
    public func pageStack() -> [(route: String, webviewId: Int)] {
        bridge?.getPageStack() ?? []
    }
}

extension WechatRuntimeHost: WechatRuntimeBridge.Listener {
    func onLog(line: String) {
        listener?.onLog(line: line)
    }

    func onError(code: String, message: String) {
        listener?.onError(code: code, message: message)
    }

    func onNavigation(route: String, webviewId: Int) {
        listener?.onNavigation(route: route, webviewId: webviewId)
    }

    func onPageReady(route: String, webviewId: Int) {
        listener?.onPageReady(route: route, webviewId: webviewId)
    }

    func onPageLoading(route: String, webviewId: Int) {
        listener?.onPageLoading(route: route, webviewId: webviewId)
    }

    func onPagePainted(route: String, webviewId: Int) {
        listener?.onPagePainted(route: route, webviewId: webviewId)
    }
}
