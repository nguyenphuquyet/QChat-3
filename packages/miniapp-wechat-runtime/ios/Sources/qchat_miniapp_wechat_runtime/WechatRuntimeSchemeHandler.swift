import Foundation
import WebKit

/// Serves the host page, the vendored runtime and the installed bundle to one
/// page `WKWebView` over `qchat-wechat://`.
///
/// The scheme is the iOS equivalent of `WebViewAssetLoader`: no `file://` URL is
/// ever loaded, the runtime and the Mini App bundle live on separate hosts, and
/// the bundle path is decoded and canonicalised under the installed version
/// directory before a byte is read.
final class WechatRuntimeSchemeHandler: NSObject, WKURLSchemeHandler {
    private let assets: WechatRuntimeAssets
    private let root: URL
    private let appId: String
    private let version: String
    private let pageProvider: (String) -> String?

    private let lock = NSLock()
    private var activeTasks: Set<ObjectIdentifier> = []

    init(
        assets: WechatRuntimeAssets,
        root: URL,
        appId: String,
        version: String,
        pageProvider: @escaping (String) -> String?
    ) {
        self.assets = assets
        self.root = root
        self.appId = appId
        self.version = version
        self.pageProvider = pageProvider
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        let identifier = ObjectIdentifier(urlSchemeTask as AnyObject)
        lock.lock()
        activeTasks.insert(identifier)
        lock.unlock()

        guard let url = urlSchemeTask.request.url, url.scheme == WechatRuntimeAssets.scheme else {
            completeNotFound(urlSchemeTask, identifier: identifier)
            return
        }

        switch url.host ?? "" {
        case WechatRuntimeAssets.hostHost:
            let page = url.path.hasPrefix("/") ? String(url.path.dropFirst()) : url.path
            if let html = pageProvider(page) {
                complete(
                    urlSchemeTask,
                    identifier: identifier,
                    status: 200,
                    mime: "text/html",
                    body: Data(html.utf8)
                )
                return
            }
            // A WXML `src="/images/tab-home.svg"` resolves against the host
            // document, i.e. `qchat-wechat://host/images/tab-home.svg`. Serve
            // those web-root-absolute paths from the installed bundle, the way
            // the DevTools serve the package root.
            guard let relative = WechatRuntimeAssets.decodeRelativePath(page),
                  let file = WechatRuntimeAssets.resolve(root: root, relative: relative),
                  let data = FileManager.default.contents(atPath: file.path) else {
                completeNotFound(urlSchemeTask, identifier: identifier)
                return
            }
            complete(
                urlSchemeTask,
                identifier: identifier,
                status: 200,
                mime: WechatRuntimeAssets.mimeType(relative),
                body: data
            )

        case WechatRuntimeAssets.runtimeHost:
            let name = url.path.hasPrefix("/") ? String(url.path.dropFirst()) : url.path
            guard let data = assets.data(for: name) else {
                completeNotFound(urlSchemeTask, identifier: identifier)
                return
            }
            complete(
                urlSchemeTask,
                identifier: identifier,
                status: 200,
                mime: WechatRuntimeAssets.mimeType(name),
                body: data
            )

        case WechatRuntimeAssets.appHost:
            let prefix = "/\(appId)/\(version)/"
            // `URLComponents.percentEncodedPath` keeps `%2e%2e` encoded; the
            // allowlist decodes exactly once and rejects a segment that is `.`
            // or `..`. (`URL.percentEncodedPath` is iOS 16+, so it is not used.)
            let encodedPath = URLComponents(
                url: url,
                resolvingAgainstBaseURL: false
            )?.percentEncodedPath ?? url.path
            guard encodedPath.hasPrefix(prefix),
                  let relative = WechatRuntimeAssets.decodeRelativePath(
                    String(encodedPath.dropFirst(prefix.count))
                  ),
                  let file = WechatRuntimeAssets.resolve(root: root, relative: relative),
                  let data = FileManager.default.contents(atPath: file.path) else {
                completeNotFound(urlSchemeTask, identifier: identifier)
                return
            }
            complete(
                urlSchemeTask,
                identifier: identifier,
                status: 200,
                mime: WechatRuntimeAssets.mimeType(relative),
                body: data
            )

        default:
            completeNotFound(urlSchemeTask, identifier: identifier)
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        let identifier = ObjectIdentifier(urlSchemeTask as AnyObject)
        lock.lock()
        activeTasks.remove(identifier)
        lock.unlock()
    }

    private func completeNotFound(
        _ task: WKURLSchemeTask,
        identifier: ObjectIdentifier
    ) {
        complete(
            task,
            identifier: identifier,
            status: 404,
            mime: "text/plain",
            body: Data("Not Found".utf8)
        )
    }

    /// Reply only while WebKit still wants the answer; `didFinish` after `stop`
    /// is an exception, so the task is removed from the set first.
    private func complete(
        _ task: WKURLSchemeTask,
        identifier: ObjectIdentifier,
        status: Int,
        mime: String,
        body: Data
    ) {
        lock.lock()
        let stillActive = activeTasks.remove(identifier) != nil
        lock.unlock()
        guard stillActive, let url = task.request.url else { return }

        let headers = [
            "Content-Type": mime,
            "Content-Length": "\(body.count)",
            "Cache-Control": "no-store"
        ]
        guard let response = HTTPURLResponse(
            url: url,
            statusCode: status,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) else {
            task.didFailWithError(
                NSError(
                    domain: "com.qchat.miniapp.wechat",
                    code: status,
                    userInfo: [NSLocalizedDescriptionKey: "response could not be built"]
                )
            )
            return
        }

        task.didReceive(response)
        task.didReceive(body)
        task.didFinish()
    }
}
