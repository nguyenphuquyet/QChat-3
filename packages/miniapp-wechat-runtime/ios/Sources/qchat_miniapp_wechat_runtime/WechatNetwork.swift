import Foundation

/// The real network layer behind `wx.request`, `wx.uploadFile` and
/// `wx.downloadFile`.
///
/// The Base Library never performs a request from JavaScript: `wx.request`
/// invokes `createRequestTask` and waits for a `onRequestTaskStateChange`
/// publish carrying the id it received. Every task is therefore a real
/// `URLSession` task; the create answer returns its id at once and the
/// completion/progress events are published to the service `JSContext`.
///
/// The create reply's `errMsg` must start with `<api>:ok`, because
/// `WAService.js` routes an invoke answer through `Z(result, api, ...)` and
/// only then calls the caller's `success`.
final class WechatNetwork: NSObject {
    enum Kind {
        case request
        case download
        case upload

        var apiName: String {
            switch self {
            case .request: return "request"
            case .download: return "downloadFile"
            case .upload: return "uploadFile"
            }
        }

        var taskKey: String {
            switch self {
            case .request: return "requestTaskId"
            case .download: return "downloadTaskId"
            case .upload: return "uploadTaskId"
            }
        }

        var event: String {
            switch self {
            case .request: return "onRequestTaskStateChange"
            case .download: return "onDownloadTaskStateChange"
            case .upload: return "onUploadTaskStateChange"
            }
        }

        var successMessage: String {
            switch self {
            case .request: return "request:ok"
            case .download: return "downloadFile:ok"
            case .upload: return "uploadFile:ok"
            }
        }
    }

    typealias Publish = (String, [String: Any]) -> Void

    private final class Entry {
        let id: String
        let kind: Kind
        let args: [String: Any]
        let responseType: String
        var task: URLSessionTask?
        var buffer = Data()
        var tempFile: URL?
        var tempLength: Int64 = 0
        var uploadBody: URL?
        var cancelled = false
        var settled = false
        var lastProgressAt = Date.distantPast
        var response: HTTPURLResponse?

        init(id: String, kind: Kind, args: [String: Any]) {
            self.id = id
            self.kind = kind
            self.args = args
            self.responseType = (args["responseType"] as? String ?? "").lowercased()
        }
    }

    private let publish: Publish
    private let lock = NSRecursiveLock()
    private var sequence = 0
    private var entries: [String: Entry] = [:]
    private var taskIds: [Int: String] = [:]
    private var disposed = false

    private lazy var session: URLSession = {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = 60
        configuration.timeoutIntervalForResource = 300
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(
            configuration: configuration,
            delegate: self,
            delegateQueue: nil
        )
    }()

    init(publish: @escaping Publish) {
        self.publish = publish
        super.init()
    }

    // MARK: - Bridge surface

    func create(kind: Kind, api: String, args: [String: Any]) -> [String: Any] {
        if isDisposed {
            return ["errMsg": "\(api):fail runtime disposed"]
        }

        var multipart: (body: URL, length: Int64, contentType: String)?
        if kind == .upload {
            guard let file = resolveUploadFile(args["filePath"] as? String ?? ""),
                  let body = buildMultipart(args: args, file: file) else {
                return ["errMsg": "\(api):fail file not found"]
            }
            multipart = body
        }

        guard var request = makeRequest(kind: kind, args: args) else {
            if let multipart {
                try? FileManager.default.removeItem(at: multipart.body)
            }
            return ["errMsg": "\(api):fail invalid url"]
        }

        let id = nextIdentifier()
        let entry = Entry(id: id, kind: kind, args: args)
        entry.uploadBody = multipart?.body
        register(entry)

        let task: URLSessionTask
        switch kind {
        case .request:
            task = session.dataTask(with: request)
        case .download:
            task = session.downloadTask(with: request)
        case .upload:
            guard let multipart else {
                unregister(entry)
                return ["errMsg": "\(api):fail parameter error"]
            }
            // The multipart boundary type is only known now, so it is applied
            // to the request before the task takes its copy.
            request.setValue(
                multipart.contentType,
                forHTTPHeaderField: "Content-Type"
            )
            task = session.uploadTask(with: request, fromFile: multipart.body)
        }

        entry.task = task
        lock.lock()
        taskIds[task.taskIdentifier] = id
        lock.unlock()
        task.resume()
        return ["errMsg": "\(api):ok", kind.taskKey: id]
    }

    func operate(api: String, args: [String: Any]) -> [String: Any] {
        let kind: Kind
        switch api {
        case "operateRequestTask": kind = .request
        case "operateDownloadTask": kind = .download
        case "operateUploadTask": kind = .upload
        default: return ["errMsg": "\(api):fail unsupported task"]
        }
        guard (args["operationType"] as? String) == "abort" else {
            return ["errMsg": "\(api):ok"]
        }
        let id = Self.taskIdentifier(args[kind.taskKey])
        lock.lock()
        let entry = entries[id]
        if let entry {
            entry.cancelled = true
            entry.task?.cancel()
        }
        lock.unlock()
        return ["errMsg": "\(api):ok"]
    }

    func dispose() {
        lock.lock()
        if disposed {
            lock.unlock()
            return
        }
        disposed = true
        let remaining = Array(entries.values)
        entries.removeAll()
        taskIds.removeAll()
        lock.unlock()
        for entry in remaining {
            entry.cancelled = true
            entry.task?.cancel()
            cleanup(entry)
        }
        session.invalidateAndCancel()
    }

    // MARK: - Task registry

    private var isDisposed: Bool {
        lock.lock()
        defer { lock.unlock() }
        return disposed
    }

    private func nextIdentifier() -> String {
        lock.lock()
        defer { lock.unlock() }
        sequence += 1
        return String(sequence)
    }

    private func register(_ entry: Entry) {
        lock.lock()
        entries[entry.id] = entry
        lock.unlock()
    }

    private func unregister(_ entry: Entry) {
        lock.lock()
        entries.removeValue(forKey: entry.id)
        if let task = entry.task {
            taskIds.removeValue(forKey: task.taskIdentifier)
        }
        lock.unlock()
        cleanup(entry)
    }

    private func cleanup(_ entry: Entry) {
        if let body = entry.uploadBody {
            try? FileManager.default.removeItem(at: body)
            entry.uploadBody = nil
        }
    }

    private func entry(for task: URLSessionTask) -> Entry? {
        lock.lock()
        defer { lock.unlock() }
        guard let id = taskIds[task.taskIdentifier] else { return nil }
        return entries[id]
    }

    private func settle(_ entry: Entry) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if entry.settled { return false }
        entry.settled = true
        return true
    }

    // MARK: - Request building

    private func makeRequest(kind: Kind, args: [String: Any]) -> URLRequest? {
        guard let raw = args["url"] as? String,
              let url = URL(string: raw),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else {
            return nil
        }
        var request = URLRequest(url: url)
        let requested = kind == .upload
            ? "POST"
            : (args["method"] as? String ?? "GET").uppercased()
        request.httpMethod = requested.isEmpty ? "GET" : requested
        request.timeoutInterval = Self.timeout(args["timeout"])
        if (args["enableCache"] as? Bool) == true {
            request.cachePolicy = .useProtocolCachePolicy
        } else {
            request.cachePolicy = .reloadIgnoringLocalCacheData
        }
        apply(headers: args["header"], to: &request)
        if kind == .request,
           request.httpMethod != "GET",
           request.httpMethod != "HEAD",
           let body = args["data"] as? String,
           !body.isEmpty {
            request.httpBody = Data(body.utf8)
        }
        return request
    }

    private func apply(headers: Any?, to request: inout URLRequest) {
        guard let headers = headers as? [String: Any] else { return }
        for (name, value) in headers {
            if Self.restrictedHeaders.contains(name.lowercased()) { continue }
            guard let text = Self.headerText(value) else { continue }
            request.setValue(text, forHTTPHeaderField: name)
        }
    }

    private static func timeout(_ value: Any?) -> TimeInterval {
        let milliseconds = (value as? NSNumber)?.doubleValue ?? 0
        return milliseconds > 0 ? milliseconds / 1000 : 60
    }

    // MARK: - Upload body

    /// Resolve the page-facing temp URL back to the cache file. The file system
    /// manager will add `wxfile://` to this once it exists; today the pickers,
    /// camera and downloads all return the same page-origin temp URL.
    private func resolveUploadFile(_ raw: String) -> URL? {
        guard !raw.isEmpty else { return nil }
        if let url = URL(string: raw),
           url.scheme == WechatRuntimeAssets.scheme,
           url.host == WechatRuntimeAssets.hostHost {
            let prefix = "/" + WechatRuntimeAssets.tempPrefix
            guard url.path.hasPrefix(prefix) else { return nil }
            let name = String(url.path.dropFirst(prefix.count))
            return WechatRuntimeAssets.resolveTemp(name)
        }
        if raw.hasPrefix("file://"), let url = URL(string: raw) {
            return FileManager.default.fileExists(atPath: url.path) ? url : nil
        }
        if raw.hasPrefix("/") && FileManager.default.fileExists(atPath: raw) {
            return URL(fileURLWithPath: raw)
        }
        return nil
    }

    private func buildMultipart(
        args: [String: Any],
        file: URL
    ) -> (body: URL, length: Int64, contentType: String)? {
        let boundary = "----QChatBoundary" + UUID().uuidString
            .replacingOccurrences(of: "-", with: "")
        let name = (args["name"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "file"
        var prefix = ""
        if let formData = args["formData"] as? [String: Any] {
            for key in formData.keys.sorted() {
                guard let value = Self.headerText(formData[key]) else { continue }
                prefix += "--\(boundary)\r\n"
                prefix += "Content-Disposition: form-data; name=\"\(Self.escape(key))\"\r\n\r\n"
                prefix += "\(value)\r\n"
            }
        }
        prefix += "--\(boundary)\r\n"
        prefix += "Content-Disposition: form-data; name=\"\(Self.escape(name))\"; "
        prefix += "filename=\"\(Self.escape(file.lastPathComponent))\"\r\n"
        prefix += "Content-Type: \(Self.mimeType(file.lastPathComponent))\r\n\r\n"
        let suffix = "\r\n--\(boundary)--\r\n"

        let bodyURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("upload-\(UUID().uuidString).body")
        do {
            FileManager.default.createFile(atPath: bodyURL.path, contents: nil)
            let output = try FileHandle(forWritingTo: bodyURL)
            defer { try? output.close() }
            try output.write(contentsOf: Data(prefix.utf8))
            let input = try FileHandle(forReadingFrom: file)
            defer { try? input.close() }
            while true {
                guard let chunk = try input.read(upToCount: 256 * 1024),
                      !chunk.isEmpty else {
                    break
                }
                try output.write(contentsOf: chunk)
            }
            try output.write(contentsOf: Data(suffix.utf8))
            let fileSize = (try FileManager.default
                .attributesOfItem(atPath: file.path)[.size] as? NSNumber)?
                .int64Value ?? 0
            let length = Int64(prefix.utf8.count) + fileSize + Int64(suffix.utf8.count)
            return (bodyURL, length, "multipart/form-data; boundary=\(boundary)")
        } catch {
            try? FileManager.default.removeItem(at: bodyURL)
            return nil
        }
    }

    // MARK: - Publishing

    private func finishSuccess(
        _ entry: Entry,
        response: HTTPURLResponse,
        extra: [String: Any]
    ) {
        guard settle(entry) else { return }
        unregister(entry)
        var payload: [String: Any] = [
            entry.kind.taskKey: entry.id,
            "state": "success",
            "errMsg": entry.kind.successMessage,
            "statusCode": response.statusCode,
            "header": Self.headers(response)
        ]
        for (key, value) in extra {
            payload[key] = value
        }
        publish(entry.kind.event, payload)
    }

    private func finishFailure(_ entry: Entry, reason: String) {
        guard settle(entry) else { return }
        unregister(entry)
        publish(entry.kind.event, [
            entry.kind.taskKey: entry.id,
            "state": "fail",
            "errMsg": "\(entry.kind.apiName):fail \(reason)"
        ])
    }

    private func publishProgress(
        _ entry: Entry,
        written: Int64,
        expected: Int64,
        uploading: Bool
    ) {
        let now = Date()
        let finished = expected > 0 && written >= expected
        if !finished && now.timeIntervalSince(entry.lastProgressAt) < 0.15 {
            return
        }
        entry.lastProgressAt = now
        let progress = expected > 0
            ? Int(max(0, min(100, written * 100 / expected)))
            : 0
        var payload: [String: Any] = [
            entry.kind.taskKey: entry.id,
            "state": "progressUpdate",
            "progress": progress
        ]
        if uploading {
            payload["totalBytesSent"] = written
            payload["totalBytesExpectedToSend"] = expected
        } else {
            payload["totalBytesWritten"] = written
            payload["totalBytesExpectedToWrite"] = expected
        }
        publish(entry.kind.event, payload)
    }

    private static func headers(_ response: HTTPURLResponse) -> [String: Any] {
        var result: [String: Any] = [:]
        for (key, value) in response.allHeaderFields {
            guard let name = key as? String else { continue }
            result[name] = headerText(value) ?? String(describing: value)
        }
        return result
    }

    // MARK: - Helpers

    private static func taskIdentifier(_ value: Any?) -> String {
        switch value {
        case let number as NSNumber: return number.stringValue
        case let text as String: return text
        default: return ""
        }
    }

    private static func headerText(_ value: Any?) -> String? {
        switch value {
        case let text as String:
            return text
        case let number as NSNumber:
            return number.stringValue
        case let values as [Any]:
            let joined = values.compactMap { headerText($0) }.joined(separator: ", ")
            return joined.isEmpty ? nil : joined
        default:
            return value.map { String(describing: $0) }
        }
    }

    private static func escape(_ value: String) -> String {
        value.replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "\"", with: "\\\"")
    }

    private static func mimeType(_ name: String) -> String {
        switch (name as NSString).pathExtension.lowercased() {
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "gif": return "image/gif"
        case "webp": return "image/webp"
        case "svg": return "image/svg+xml"
        case "bmp": return "image/bmp"
        case "ico": return "image/x-icon"
        case "heic": return "image/heic"
        case "heif": return "image/heif"
        case "avif": return "image/avif"
        case "mp3": return "audio/mpeg"
        case "wav": return "audio/wav"
        case "m4a": return "audio/mp4"
        case "aac": return "audio/aac"
        case "ogg": return "audio/ogg"
        case "flac": return "audio/flac"
        case "mp4": return "video/mp4"
        case "webm": return "video/webm"
        case "mov": return "video/quicktime"
        case "json": return "application/json"
        case "txt": return "text/plain"
        case "pdf": return "application/pdf"
        default: return "application/octet-stream"
        }
    }

    private static func extensionFor(_ mime: String?, url: String) -> String {
        switch mime?.lowercased() {
        case "image/jpeg": return "jpg"
        case "image/png": return "png"
        case "image/gif": return "gif"
        case "image/webp": return "webp"
        case "image/svg+xml": return "svg"
        case "audio/mpeg": return "mp3"
        case "audio/wav", "audio/x-wav": return "wav"
        case "audio/mp4", "audio/aac": return "m4a"
        case "video/mp4": return "mp4"
        case "video/webm": return "webm"
        case "application/pdf": return "pdf"
        case "application/json": return "json"
        case "text/plain": return "txt"
        default: break
        }
        let name = url.split(separator: "?").first.map(String.init) ?? url
        let suffix = (name as NSString).pathExtension.lowercased()
        if !suffix.isEmpty, suffix.count <= 5,
           suffix.allSatisfy({ $0.isLetter || $0.isNumber }) {
            return suffix
        }
        return "bin"
    }

    private func failureText(_ error: Error) -> String {
        let nsError = error as NSError
        if nsError.domain == NSURLErrorDomain,
           nsError.code == NSURLErrorTimedOut {
            return "timeout"
        }
        let text = nsError.localizedDescription
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "\n", with: " ")
        if text.isEmpty { return "network error" }
        return String(text.prefix(300))
    }

    private static let restrictedHeaders: Set<String> = [
        "content-length", "connection", "host", "transfer-encoding", "upgrade"
    ]
}

// MARK: - URLSessionDelegate

extension WechatNetwork: URLSessionDataDelegate, URLSessionDownloadDelegate {
    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive data: Data
    ) {
        guard let entry = entry(for: dataTask), entry.kind != .download else { return }
        lock.lock()
        entry.buffer.append(data)
        lock.unlock()
    }

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        guard let entry = entry(for: downloadTask) else { return }
        publishProgress(
            entry,
            written: totalBytesWritten,
            expected: totalBytesExpectedToWrite,
            uploading: false
        )
    }

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didFinishDownloadingTo location: URL
    ) {
        guard let entry = entry(for: downloadTask), entry.kind == .download else {
            return
        }
        let response = downloadTask.response as? HTTPURLResponse
        let mime = response?.mimeType
        let url = entry.args["url"] as? String ?? ""
        let name = "download-\(UUID().uuidString).\(Self.extensionFor(mime, url: url))"
        let destination = WechatRuntimeAssets.tempDirectory()
            .appendingPathComponent(name)
        do {
            try? FileManager.default.removeItem(at: destination)
            try FileManager.default.moveItem(at: location, to: destination)
            let size = (try? FileManager.default
                .attributesOfItem(atPath: destination.path)[.size] as? NSNumber)?
                .int64Value ?? 0
            lock.lock()
            entry.tempFile = WechatRuntimeAssets.tempURL(name)
            entry.tempLength = size
            entry.response = response
            lock.unlock()
        } catch {
            lock.lock()
            entry.tempFile = nil
            entry.response = response
            lock.unlock()
        }
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didSendBodyData bytesSent: Int64,
        totalBytesSent: Int64,
        totalBytesExpectedToSend: Int64
    ) {
        guard let entry = entry(for: task), entry.kind == .upload else { return }
        publishProgress(
            entry,
            written: totalBytesSent,
            expected: totalBytesExpectedToSend,
            uploading: true
        )
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didCompleteWithError error: Error?
    ) {
        guard let entry = entry(for: task) else { return }
        if let error {
            let cancelled = entry.cancelled
                || (error as NSError).code == NSURLErrorCancelled
            finishFailure(entry, reason: cancelled ? "abort" : failureText(error))
            return
        }
        guard let response = task.response as? HTTPURLResponse ?? entry.response else {
            finishFailure(entry, reason: "no response")
            return
        }

        switch entry.kind {
        case .request:
            var extra: [String: Any] = [:]
            if entry.responseType == "arraybuffer" {
                // `WAService.js` unpacks `__nativeBuffers__` back into an
                // ArrayBuffer before the success handler sees it.
                extra["__nativeBuffers__"] = [[
                    "key": "data",
                    "base64": entry.buffer.base64EncodedString()
                ]]
            } else {
                extra["data"] = String(data: entry.buffer, encoding: .utf8) ?? ""
            }
            finishSuccess(entry, response: response, extra: extra)

        case .upload:
            finishSuccess(entry, response: response, extra: [
                "data": String(data: entry.buffer, encoding: .utf8) ?? ""
            ])

        case .download:
            guard let file = entry.tempFile else {
                finishFailure(entry, reason: "write failed")
                return
            }
            finishSuccess(entry, response: response, extra: [
                "tempFilePath": file.absoluteString,
                "dataLength": entry.tempLength
            ])
        }
    }
}
