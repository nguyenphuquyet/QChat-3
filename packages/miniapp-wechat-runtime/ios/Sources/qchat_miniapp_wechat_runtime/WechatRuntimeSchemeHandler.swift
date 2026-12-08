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
    /// Temp files can be videos of hundreds of megabytes; they are streamed in
    /// chunks off the main thread instead of read into one `Data`.
    private let ioQueue = DispatchQueue(
        label: "com.qchat.miniapp.wechat.temp-io",
        qos: .userInitiated
    )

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

        guard let url = urlSchemeTask.request.url else {
            completeNotFound(urlSchemeTask, identifier: identifier)
            return
        }
        // `wxfile://usr/...` is the path the Base Library hands to `<image>`,
        // `<video>` and `<audio>`. Serving it from the page's scheme handler
        // keeps those components on a real, seekable URL.
        if url.scheme == "wxfile" {
            guard let file = WechatFileSystem.resolveForServing(url, appId: appId) else {
                completeNotFound(urlSchemeTask, identifier: identifier)
                return
            }
            serveFile(urlSchemeTask, identifier: identifier, file: file)
            return
        }
        guard url.scheme == WechatRuntimeAssets.scheme else {
            completeNotFound(urlSchemeTask, identifier: identifier)
            return
        }

        switch url.host ?? "" {
        case WechatRuntimeAssets.hostHost:
            // Temp files picked by the media APIs live on the page's own
            // origin so `<image>`, `<video>` and page fetches treat them like
            // the Android `appassets.androidplatform.net/wechat-tmp/` paths.
            // `wechat-user/` is the same idea for `wxfile://usr` files that the
            // Base Library hands to `<image>`/`<audio>`/`<video>`; both are
            // decoded and kept inside their sandbox by the resolver.
            if url.absoluteString.hasPrefix(WechatRuntimeAssets.tempPagePrefix)
                || url.absoluteString.hasPrefix(WechatRuntimeAssets.userPagePrefix) {
                guard let file = WechatFileSystem.resolveForServing(url, appId: appId) else {
                    completeNotFound(urlSchemeTask, identifier: identifier)
                    return
                }
                serveFile(urlSchemeTask, identifier: identifier, file: file)
                return
            }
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

    // MARK: - Temp files

    /// Serve a file from `wechat-tmp`, honouring `Range` so a `<video>` can seek
    /// without downloading the whole recording.
    private func serveFile(
        _ task: WKURLSchemeTask,
        identifier: ObjectIdentifier,
        file: URL
    ) {
        guard let url = task.request.url else { return }
        let size = (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        let range = Self.parseRange(task.request.value(forHTTPHeaderField: "Range"), total: size)
        let start = range?.start ?? 0
        let length = range?.length ?? size

        var headers = [
            "Content-Type": WechatRuntimeAssets.mimeType(file.lastPathComponent),
            "Content-Length": "\(length)",
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-store"
        ]
        if let range {
            headers["Content-Range"] =
                "bytes \(range.start)-\(range.start + range.length - 1)/\(size)"
        }
        guard let response = HTTPURLResponse(
            url: url,
            statusCode: range == nil ? 200 : 206,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) else {
            completeNotFound(task, identifier: identifier)
            return
        }

        guard begin(task, identifier: identifier, response: response) else { return }
        guard length > 0 else {
            finish(task, identifier: identifier)
            return
        }
        guard let handle = try? FileHandle(forReadingFrom: file) else {
            finish(task, identifier: identifier)
            return
        }

        ioQueue.async { [weak self] in
            defer { try? handle.close() }
            do {
                try handle.seek(toOffset: UInt64(start))
            } catch {
                self?.finish(task, identifier: identifier)
                return
            }
            var remaining = length
            while remaining > 0 {
                let chunk: Data
                do {
                    chunk = try handle.read(upToCount: min(remaining, 256 * 1024)) ?? Data()
                } catch {
                    break
                }
                if chunk.isEmpty { break }
                remaining -= chunk.count
                guard let self, self.send(chunk, task: task, identifier: identifier) else {
                    return
                }
            }
            self?.finish(task, identifier: identifier)
        }
    }

    /// Start a streamed answer while WebKit still wants it.
    private func begin(
        _ task: WKURLSchemeTask,
        identifier: ObjectIdentifier,
        response: HTTPURLResponse
    ) -> Bool {
        lock.lock()
        let alive = activeTasks.contains(identifier)
        lock.unlock()
        guard alive else { return false }
        task.didReceive(response)
        return true
    }

    /// `didReceive` has to happen on the main thread, in order. Blocking the
    /// read queue on the main hop also gives chunked reads natural backpressure.
    private func send(
        _ data: Data,
        task: WKURLSchemeTask,
        identifier: ObjectIdentifier
    ) -> Bool {
        var alive = false
        DispatchQueue.main.sync {
            lock.lock()
            alive = activeTasks.contains(identifier)
            lock.unlock()
            if alive {
                task.didReceive(data)
            }
        }
        return alive
    }

    private func finish(_ task: WKURLSchemeTask, identifier: ObjectIdentifier) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.lock.lock()
            let alive = self.activeTasks.remove(identifier) != nil
            self.lock.unlock()
            guard alive else { return }
            task.didFinish()
        }
    }

    /// `bytes=start-end`, `bytes=start-` and the suffix form `bytes=-n`.
    private static func parseRange(
        _ header: String?,
        total: Int
    ) -> (start: Int, length: Int)? {
        guard let header, header.hasPrefix("bytes="), total > 0 else { return nil }
        let spec = header.dropFirst("bytes=".count)
            .split(separator: ",", maxSplits: 1, omittingEmptySubsequences: false)
            .first
            .map(String.init) ?? ""
        let parts = spec.split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
        guard parts.count == 2 else { return nil }
        let startText = String(parts[0]).trimmingCharacters(in: .whitespaces)
        let endText = String(parts[1]).trimmingCharacters(in: .whitespaces)

        if startText.isEmpty {
            guard let suffix = Int(endText), suffix > 0 else { return nil }
            let start = max(total - suffix, 0)
            return (start, total - start)
        }
        guard let start = Int(startText), start >= 0, start < total else { return nil }
        let end = endText.isEmpty
            ? total - 1
            : min(Int(endText) ?? total - 1, total - 1)
        guard end >= start else { return nil }
        return (start, end - start + 1)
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
