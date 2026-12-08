import CryptoKit
import Foundation

/// The real file system behind `wx.getFileSystemManager()` and the
/// `wx.saveFile` family on iOS.
///
/// It mirrors `WechatFileSystem.kt` on Android: the Base Library keeps the API
/// shape and the permission checks in JavaScript and calls one native method per
/// operation (`readFileSync`, `mkdirSync`, ...). Every answer has an `errMsg`
/// that starts with `<api>:ok` or `<api>:fail`, which is the completion funnel
/// (`Z()`) the runtime reads.
///
/// Layout of the per-app sandbox:
///
/// ```
/// <Application Support>/wechat-fs/<appId>/usr/   -> wxfile://usr (USER_DATA_PATH)
/// <Application Support>/wechat-fs/<appId>/usr/saved/ -> wx.saveFile destination
/// <caches>/wechat-tmp/                            -> wxfile://tmp (shared with media)
/// ```
///
/// `wx.downloadFile`/`wx.chooseImage` hand out page-origin URLs
/// (`qchat-wechat://host/wechat-tmp/<name>`); those are accepted as temp paths
/// too so a picked file can be saved or read without a translation step.
final class WechatFileSystem {
    /// `wx.env.USER_DATA_PATH`; the base library also uses it verbatim.
    static let userDataPath = "wxfile://usr"

    private static let savedDirectoryName = "saved"
    private static let noFile = "no such file or directory"

    private static let flags: Set<String> = [
        "r", "r+", "w", "w+", "a", "a+",
        "wx", "wx+", "ax", "ax+", "as", "as+"
    ]

    /// Every invoke name this host answers from `handle(api:args:)`.
    static let apis: Set<String> = [
        "readFile", "readFileSync",
        "writeFile", "writeFileSync",
        "appendFile", "appendFileSync", "fs_appendFile", "fs_appendFileSync",
        "mkdir", "mkdirSync",
        "rmdir", "rmdirSync",
        "readdir", "readdirSync",
        "access", "accessSync",
        "unlink", "unlinkSync",
        "stat", "statSync",
        "copyFile", "copyFileSync", "fs_copyFile", "fs_copyFileSync",
        "rename", "renameSync", "fs_rename", "fs_renameSync",
        "saveFile", "saveFileSync",
        "getSavedFileList", "getSavedFileInfo", "removeSavedFile",
        "getFileInfo",
        "open", "openSync", "close", "closeSync",
        "fstat", "fstatSync",
        "truncate", "truncateSync", "ftruncate", "ftruncateSync",
        "read", "readSync", "write", "writeSync",
        "qchatFsRead"
    ]

    private struct Handle {
        let file: URL
        let stream: FileHandle
        let append: Bool
    }

    private struct Located {
        let root: URL
        let relative: String
    }

    private let lock = NSRecursiveLock()
    private let userRoot: URL
    private let savedRoot: URL
    private let tempRoot = WechatRuntimeAssets.tempDirectory()
    private var handles: [String: Handle] = [:]
    private var nextFd = 1

    init(appId: String) {
        userRoot = Self.userDirectory(appId: appId)
        savedRoot = userRoot.appendingPathComponent(Self.savedDirectoryName, isDirectory: true)
        try? FileManager.default.createDirectory(
            at: savedRoot,
            withIntermediateDirectories: true
        )
    }

    /// Close every descriptor this app left open.
    func dispose() {
        lock.lock()
        defer { lock.unlock() }
        for handle in handles.values {
            try? handle.stream.close()
        }
        handles.removeAll()
    }

    /// Answer one file-system invoke, or nil when `api` is not a file-system
    /// API. Called from both the service and the view dispatchers.
    func handle(api: String, args: [String: Any]) -> [String: Any]? {
        guard Self.apis.contains(api) else { return nil }
        var args = args
        let buffers = WechatBuffers.unpack(&args)
        lock.lock()
        defer { lock.unlock() }

        switch api {
        case "readFile", "readFileSync":
            return readFile(api: api, args: args)
        case "writeFile", "writeFileSync":
            return writeFile(api: api, args: args, buffers: buffers, append: false)
        case "appendFile", "appendFileSync", "fs_appendFile", "fs_appendFileSync":
            return writeFile(api: api, args: args, buffers: buffers, append: true)
        case "mkdir", "mkdirSync":
            return mkdir(api: api, args: args)
        case "rmdir", "rmdirSync":
            return rmdir(api: api, args: args)
        case "readdir", "readdirSync":
            return readdir(api: api, args: args)
        case "access", "accessSync":
            return access(api: api, args: args)
        case "unlink", "unlinkSync":
            return unlink(api: api, args: args)
        case "stat", "statSync":
            return stat(api: api, args: args)
        case "copyFile", "copyFileSync", "fs_copyFile", "fs_copyFileSync":
            return copyFile(api: api, args: args)
        case "rename", "renameSync", "fs_rename", "fs_renameSync":
            return rename(api: api, args: args)
        case "saveFile", "saveFileSync":
            return saveFile(api: api, args: args)
        case "getSavedFileList":
            return savedFileList(api: api)
        case "getSavedFileInfo":
            return savedFileInfo(api: api, args: args)
        case "removeSavedFile":
            return removeSavedFile(api: api, args: args)
        case "getFileInfo":
            return fileInfo(api: api, args: args)
        case "open", "openSync":
            return open(api: api, args: args)
        case "close", "closeSync":
            return close(api: api, args: args)
        case "fstat", "fstatSync":
            return fstat(api: api, args: args)
        case "truncate", "truncateSync":
            return truncate(api: api, args: args)
        case "ftruncate", "ftruncateSync":
            return ftruncate(api: api, args: args)
        case "read", "readSync":
            return read(api: api, args: args)
        case "write", "writeSync":
            return write(api: api, args: args, buffers: buffers)
        case "qchatFsRead":
            return shimRead(api: api, args: args)
        default:
            return nil
        }
    }

    // MARK: - read / write

    private func readFile(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, file) = resolve(args["filePath"] as? String ?? ""),
              isFile(file),
              let data = try? Data(contentsOf: file) else {
            return fail(api, Self.noFile)
        }
        let position = Int(Self.number(args, "position") ?? 0)
        let length = Self.number(args, "length") ?? -1
        let start = min(max(position, 0), data.count)
        let count = length < 0
            ? data.count - start
            : min(Int(max(length, 0)), data.count - start)
        let slice = data.subdata(in: start..<(start + max(count, 0)))
        let encoding = args["encoding"] as? String ?? ""
        if encoding.isEmpty {
            return ok(api, ["__nativeBuffers__": Self.buffer(key: "data", data: slice)])
        }
        return ok(api, ["data": Self.decode(slice, encoding: encoding)])
    }

    private func writeFile(
        api: String,
        args: [String: Any],
        buffers: [String: Data],
        append: Bool
    ) -> [String: Any] {
        guard let (_, file) = resolve(args["filePath"] as? String ?? "") else {
            return fail(api, Self.noFile)
        }
        if isDirectory(file) { return fail(api, "is a directory") }
        guard let parent = parent(of: file), isDirectory(parent) else {
            return fail(api, Self.noFile)
        }
        guard let data = buffers["data"]
            ?? Self.encode(args["data"], encoding: args["encoding"] as? String ?? "") else {
            return fail(api, "parameter error")
        }
        do {
            if append {
                if !FileManager.default.fileExists(atPath: file.path) {
                    FileManager.default.createFile(atPath: file.path, contents: nil)
                }
                let handle = try FileHandle(forWritingTo: file)
                defer { try? handle.close() }
                try handle.seekToEnd()
                try handle.write(contentsOf: data)
            } else {
                try data.write(to: file)
            }
            return ok(api)
        } catch {
            return fail(api, "write failed")
        }
    }

    // MARK: - directories

    private func mkdir(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, file) = resolve(args["dirPath"] as? String ?? "") else {
            return fail(api, Self.noFile)
        }
        if isDirectory(file) {
            return (args["recursive"] as? Bool ?? false) ? ok(api) : fail(api, "file already exists")
        }
        if FileManager.default.fileExists(atPath: file.path) {
            return fail(api, "file already exists")
        }
        do {
            try FileManager.default.createDirectory(
                at: file,
                withIntermediateDirectories: args["recursive"] as? Bool ?? false
            )
            return ok(api)
        } catch {
            return fail(api, Self.noFile)
        }
    }

    private func rmdir(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, file) = resolve(args["dirPath"] as? String ?? ""),
              FileManager.default.fileExists(atPath: file.path) else {
            return fail(api, Self.noFile)
        }
        if !isDirectory(file) { return fail(api, "not a directory") }
        if file.standardizedFileURL == userRoot.standardizedFileURL {
            return fail(api, "permission denied")
        }
        do {
            if args["recursive"] as? Bool ?? false {
                try FileManager.default.removeItem(at: file)
            } else {
                // `removeItem` deletes a non-empty directory too; the API does
                // not, so fail before touching it.
                let contents = try FileManager.default.contentsOfDirectory(atPath: file.path)
                if !contents.isEmpty { return fail(api, "directory not empty") }
                try FileManager.default.removeItem(at: file)
            }
            return ok(api)
        } catch {
            return fail(api, "directory not empty")
        }
    }

    private func readdir(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, file) = resolve(args["dirPath"] as? String ?? ""),
              isDirectory(file),
              let names = try? FileManager.default.contentsOfDirectory(atPath: file.path) else {
            return fail(api, Self.noFile)
        }
        return ok(api, ["files": names.sorted()])
    }

    // MARK: - metadata

    private func access(api: String, args: [String: Any]) -> [String: Any] {
        let raw = (args["path"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            ?? args["filePath"] as? String
            ?? ""
        guard let (_, file) = resolve(raw),
              FileManager.default.fileExists(atPath: file.path) else {
            return fail(api, Self.noFile)
        }
        return ok(api)
    }

    private func unlink(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, file) = resolve(args["filePath"] as? String ?? ""),
              FileManager.default.fileExists(atPath: file.path) else {
            return fail(api, Self.noFile)
        }
        if isDirectory(file) { return fail(api, "is a directory") }
        do {
            try FileManager.default.removeItem(at: file)
            return ok(api)
        } catch {
            return fail(api, "delete failed")
        }
    }

    private func stat(api: String, args: [String: Any]) -> [String: Any] {
        let raw = (args["path"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            ?? args["filePath"] as? String
            ?? ""
        guard let (_, file) = resolve(raw),
              let stats = try? file.resourceValues(forKeys: Self.statKeys) else {
            return fail(api, Self.noFile)
        }
        return ok(api, Self.statPayload(file: file, values: stats))
    }

    private func copyFile(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, source) = resolve(args["srcPath"] as? String ?? ""),
              isFile(source),
              let (_, destination) = resolve(args["destPath"] as? String ?? "") else {
            return fail(api, Self.noFile)
        }
        if isDirectory(destination) { return fail(api, "is a directory") }
        guard let parent = parent(of: destination), isDirectory(parent) else {
            return fail(api, Self.noFile)
        }
        return replaceDestination(destination) {
            try FileManager.default.copyItem(at: source, to: destination)
            return ok(api)
        } ?? fail(api, "copy failed")
    }

    private func rename(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, source) = resolve(args["oldPath"] as? String ?? ""),
              FileManager.default.fileExists(atPath: source.path),
              let (_, destination) = resolve(args["newPath"] as? String ?? "") else {
            return fail(api, Self.noFile)
        }
        guard let parent = parent(of: destination), isDirectory(parent) else {
            return fail(api, Self.noFile)
        }
        return replaceDestination(destination) {
            do {
                try FileManager.default.moveItem(at: source, to: destination)
                return ok(api)
            } catch {
                // Cross-volume or a directory replacement: copy then delete.
                try FileManager.default.copyItem(at: source, to: destination)
                try FileManager.default.removeItem(at: source)
                return ok(api)
            }
        } ?? fail(api, "rename failed")
    }

    private func fileInfo(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, file) = resolve(args["filePath"] as? String ?? ""),
              isFile(file),
              let data = try? Data(contentsOf: file) else {
            return fail(api, Self.noFile)
        }
        var result = ok(api, ["size": data.count])
        let algorithm = args["digestAlgorithm"] as? String ?? ""
        if !algorithm.isEmpty {
            switch algorithm.lowercased() {
            case "md5":
                result["digest"] = Self.hex(Insecure.MD5.hash(data: data))
            case "sha1":
                result["digest"] = Self.hex(Insecure.SHA1.hash(data: data))
            default:
                return fail(api, "invalid digest algorithm")
            }
        }
        return result
    }

    // MARK: - saved files

    private func saveFile(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, source) = resolve(args["tempFilePath"] as? String ?? ""),
              isFile(source) else {
            return fail(api, Self.noFile)
        }
        let destination: URL
        let requested = args["filePath"] as? String ?? ""
        if !requested.isEmpty {
            guard let (_, file) = resolve(requested) else { return fail(api, Self.noFile) }
            destination = file
        } else {
            let ext = source.pathExtension
            let suffix = ext.isEmpty ? "" : ".\(ext)"
            destination = savedRoot.appendingPathComponent("saved-\(UUID().uuidString)\(suffix)")
        }
        guard let parent = parent(of: destination), isDirectory(parent) else {
            return fail(api, Self.noFile)
        }
        return replaceDestination(destination) {
            do {
                try FileManager.default.copyItem(at: source, to: destination)
                return ok(api, ["savedFilePath": display(destination)])
            } catch {
                return fail(api, "save failed")
            }
        } ?? fail(api, "save failed")
    }

    private func savedFileList(api: String) -> [String: Any] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: savedRoot.path)) ?? []
        var list: [[String: Any]] = []
        for name in names.sorted() {
            let file = savedRoot.appendingPathComponent(name)
            guard isFile(file),
                  let stats = try? file.resourceValues(forKeys: Self.statKeys) else { continue }
            list.append([
                "filePath": display(file),
                "createTime": Int(stats.creationDate?.timeIntervalSince1970 ?? 0),
                "size": stats.fileSize ?? 0
            ])
        }
        return ok(api, ["fileList": list])
    }

    private func savedFileInfo(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, file) = resolve(args["filePath"] as? String ?? ""),
              isFile(file), Self.isInside(savedRoot, file),
              let stats = try? file.resourceValues(forKeys: Self.statKeys) else {
            return fail(api, Self.noFile)
        }
        return ok(api, [
            "size": stats.fileSize ?? 0,
            "createTime": Int(stats.creationDate?.timeIntervalSince1970 ?? 0)
        ])
    }

    private func removeSavedFile(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, file) = resolve(args["filePath"] as? String ?? ""),
              isFile(file), Self.isInside(savedRoot, file) else {
            return fail(api, Self.noFile)
        }
        do {
            try FileManager.default.removeItem(at: file)
            return ok(api)
        } catch {
            return fail(api, "delete failed")
        }
    }

    // MARK: - descriptors

    private func open(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, file) = resolve(args["filePath"] as? String ?? "") else {
            return fail(api, Self.noFile)
        }
        let flag = (args["flag"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "r"
        guard Self.flags.contains(flag) else { return fail(api, "invalid flag") }
        if isDirectory(file) { return fail(api, "is a directory") }

        let create = flag.contains("w") || flag.contains("a")
        let truncate = flag.hasPrefix("w")
        let exclusive = flag.contains("x")
        let append = flag.hasPrefix("a")
        let exists = FileManager.default.fileExists(atPath: file.path)
        if !exists {
            guard create else { return fail(api, Self.noFile) }
            guard let parent = parent(of: file), isDirectory(parent) else {
                return fail(api, Self.noFile)
            }
            guard FileManager.default.createFile(atPath: file.path, contents: nil) else {
                return fail(api, "permission denied")
            }
        } else if exclusive {
            return fail(api, "file already exists")
        }

        let writable = !flag.hasPrefix("r") || flag.contains("+")
        guard let stream = writable
            ? FileHandle(forUpdatingAtPath: file.path)
            : FileHandle(forReadingAtPath: file.path) else {
            return fail(api, "permission denied")
        }
        do {
            if truncate { try stream.truncate(atOffset: 0) }
            if append { try stream.seekToEnd() }
        } catch {
            try? stream.close()
            return fail(api, "open failed")
        }
        let fd = "qchat-\(nextFd)"
        nextFd += 1
        handles[fd] = Handle(file: file, stream: stream, append: append)
        return ok(api, ["fd": fd])
    }

    private func close(api: String, args: [String: Any]) -> [String: Any] {
        let fd = Self.fdString(args["fd"])
        guard let handle = handles.removeValue(forKey: fd) else {
            return fail(api, "invalid fd")
        }
        try? handle.stream.close()
        return ok(api)
    }

    private func fstat(api: String, args: [String: Any]) -> [String: Any] {
        guard let handle = handles[Self.fdString(args["fd"])],
              let stats = try? handle.file.resourceValues(forKeys: Self.statKeys) else {
            return fail(api, "invalid fd")
        }
        return ok(api, Self.statPayload(file: handle.file, values: stats))
    }

    private func truncate(api: String, args: [String: Any]) -> [String: Any] {
        guard let (_, file) = resolve(args["filePath"] as? String ?? ""), isFile(file) else {
            return fail(api, Self.noFile)
        }
        guard let stream = FileHandle(forUpdatingAtPath: file.path) else {
            return fail(api, "truncate failed")
        }
        defer { try? stream.close() }
        do {
            try stream.truncate(atOffset: UInt64(Self.nonNegative(args, "length")))
            return ok(api)
        } catch {
            return fail(api, "truncate failed")
        }
    }

    private func ftruncate(api: String, args: [String: Any]) -> [String: Any] {
        guard let handle = handles[Self.fdString(args["fd"])] else {
            return fail(api, "invalid fd")
        }
        do {
            try handle.stream.truncate(atOffset: UInt64(Self.nonNegative(args, "length")))
            return ok(api)
        } catch {
            return fail(api, "truncate failed")
        }
    }

    private func read(api: String, args: [String: Any]) -> [String: Any] {
        guard let handle = handles[Self.fdString(args["fd"])] else {
            return fail(api, "invalid fd")
        }
        do {
            if let position = Self.number(args, "position"), position >= 0 {
                try handle.stream.seek(toOffset: UInt64(position))
            }
            let size = Int64((try? handle.file.resourceValues(forKeys: Self.statKeys))?.fileSize ?? 0)
            let start = Int64((try? handle.stream.offset()) ?? 0)
            let count = min(Self.nonNegative(args, "length"), max(size - start, 0))
            let data = try handle.stream.read(upToCount: Int(count)) ?? Data()
            return ok(api, [
                "bytesRead": data.count,
                "__nativeBuffers__": Self.buffer(key: "data", data: data)
            ])
        } catch {
            return fail(api, "read failed")
        }
    }

    /// Small native read used by the service shim that fills the caller's
    /// `ArrayBuffer`. `WAService.js` throws the payload away for `readSync`, so
    /// the shim asks for the bytes directly and copies them into the typed array
    /// the page already owns.
    private func shimRead(api: String, args: [String: Any]) -> [String: Any] {
        guard let handle = handles[Self.fdString(args["fd"])] else {
            return fail(api, "invalid fd")
        }
        do {
            if let position = Self.number(args, "position"), position >= 0 {
                try handle.stream.seek(toOffset: UInt64(position))
            }
            let size = Int64((try? handle.file.resourceValues(forKeys: Self.statKeys))?.fileSize ?? 0)
            let start = Int64((try? handle.stream.offset()) ?? 0)
            let count = min(Self.nonNegative(args, "length"), max(size - start, 0))
            let data = try handle.stream.read(upToCount: Int(count)) ?? Data()
            return ok(api, [
                "bytesRead": data.count,
                "base64": data.base64EncodedString()
            ])
        } catch {
            return fail(api, "read failed")
        }
    }

    private func write(
        api: String,
        args: [String: Any],
        buffers: [String: Data]
    ) -> [String: Any] {
        guard let handle = handles[Self.fdString(args["fd"])] else {
            return fail(api, "invalid fd")
        }
        guard let data = buffers["data"]
            ?? Self.encode(args["data"], encoding: args["encoding"] as? String ?? "") else {
            return fail(api, "parameter error")
        }
        let offset = Int(min(max(Self.number(args, "offset") ?? 0, 0), Int64(data.count)))
        let requested = Self.number(args, "length") ?? Int64(data.count - offset)
        let count = Int(min(max(requested, 0), Int64(data.count - offset)))
        do {
            if let position = Self.number(args, "position"), position >= 0 {
                try handle.stream.seek(toOffset: UInt64(position))
            } else if handle.append {
                try handle.stream.seekToEnd()
            }
            let slice = data.subdata(in: offset..<(offset + count))
            try handle.stream.write(contentsOf: slice)
            return ok(api, ["bytesWritten": count])
        } catch {
            return fail(api, "write failed")
        }
    }

    // MARK: - helpers

    private static let statKeys: Set<URLResourceKey> = [
        .fileSizeKey, .isDirectoryKey, .isRegularFileKey,
        .creationDateKey, .contentModificationDateKey
    ]

    private func ok(_ api: String, _ extra: [String: Any] = [:]) -> [String: Any] {
        var result = extra
        result["errMsg"] = "\(api):ok"
        return result
    }

    private func fail(_ api: String, _ message: String) -> [String: Any] {
        ["errMsg": "\(api):fail \(message)"]
    }

    private func isFile(_ file: URL) -> Bool {
        guard let values = try? file.resourceValues(forKeys: [.isRegularFileKey]) else {
            return false
        }
        return values.isRegularFile ?? false
    }

    private func isDirectory(_ file: URL) -> Bool {
        guard let values = try? file.resourceValues(forKeys: [.isDirectoryKey]) else {
            return false
        }
        return values.isDirectory ?? false
    }

    private func parent(of file: URL) -> URL? {
        let parent = file.deletingLastPathComponent()
        return parent.path.isEmpty ? nil : parent
    }

    private func replaceDestination(
        _ destination: URL,
        _ body: () throws -> [String: Any]
    ) -> [String: Any]? {
        if FileManager.default.fileExists(atPath: destination.path) {
            try? FileManager.default.removeItem(at: destination)
        }
        do {
            return try body()
        } catch {
            return nil
        }
    }

    private func display(_ file: URL) -> String {
        let path = file.resolvingSymlinksInPath().standardizedFileURL.path
        let user = userRoot.resolvingSymlinksInPath().standardizedFileURL.path
        if path == user { return "wxfile://usr" }
        if path.hasPrefix(user + "/") {
            return "wxfile://usr/" + String(path.dropFirst(user.count + 1))
        }
        let temp = tempRoot.resolvingSymlinksInPath().standardizedFileURL.path
        if path == temp { return "wxfile://tmp" }
        if path.hasPrefix(temp + "/") {
            return "wxfile://tmp/" + String(path.dropFirst(temp.count + 1))
        }
        return path
    }

    private func resolve(_ raw: String) -> (Located, URL)? {
        guard let located = locate(raw),
              let file = Self.path(
                root: located.root,
                relative: located.relative,
                decode: true
              ) else {
            return nil
        }
        return (located, file)
    }

    private func locate(_ raw: String) -> Located? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return nil }
        if text == "wxfile://usr" { return Located(root: userRoot, relative: "") }
        if text.hasPrefix("wxfile://usr/") {
            return Located(root: userRoot, relative: String(text.dropFirst("wxfile://usr/".count)))
        }
        if text == "wxfile://tmp" { return Located(root: tempRoot, relative: "") }
        if text.hasPrefix("wxfile://tmp/") {
            return Located(root: tempRoot, relative: String(text.dropFirst("wxfile://tmp/".count)))
        }
        if text.hasPrefix(WechatRuntimeAssets.userPagePrefix) {
            return Located(
                root: userRoot,
                relative: String(text.dropFirst(WechatRuntimeAssets.userPagePrefix.count))
            )
        }
        if text.hasPrefix(WechatRuntimeAssets.tempPagePrefix) {
            return Located(
                root: tempRoot,
                relative: String(text.dropFirst(WechatRuntimeAssets.tempPagePrefix.count))
            )
        }
        let alias = "http://wxfile.open.weixin.qq.com"
        if text == "\(alias)/usr" { return Located(root: userRoot, relative: "") }
        if text.hasPrefix("\(alias)/usr/") {
            return Located(root: userRoot, relative: String(text.dropFirst("\(alias)/usr/".count)))
        }
        if text == "\(alias)/tmp" { return Located(root: tempRoot, relative: "") }
        if text.hasPrefix("\(alias)/tmp/") {
            return Located(root: tempRoot, relative: String(text.dropFirst("\(alias)/tmp/".count)))
        }
        return nil
    }

    /// Map a relative path into `root`, rejecting `..`, absolute paths and
    /// backslashes once the path has been decoded and canonicalised.
    private static func path(root: URL, relative: String, decode: Bool) -> URL? {
        let decoded: String
        if decode {
            guard let value = relative.removingPercentEncoding else { return nil }
            decoded = value
        } else {
            decoded = relative
        }
        if decoded.hasPrefix("/")
            || decoded.contains("\\")
            || decoded.contains("\u{0000}")
            || decoded.contains(":") {
            return nil
        }
        let segments = decoded.split(separator: "/", omittingEmptySubsequences: true)
        if segments.contains(where: { $0 == "." || $0 == ".." }) { return nil }
        let base = root.resolvingSymlinksInPath().standardizedFileURL
        let candidate = segments.reduce(base) { url, segment in
            url.appendingPathComponent(String(segment))
        }.standardizedFileURL
        let basePath = base.path
        guard candidate.path == basePath || candidate.path.hasPrefix(basePath + "/") else {
            return nil
        }
        return candidate
    }

    private static func isInside(_ root: URL, _ file: URL) -> Bool {
        let base = root.resolvingSymlinksInPath().standardizedFileURL.path
        let candidate = file.resolvingSymlinksInPath().standardizedFileURL.path
        return candidate == base || candidate.hasPrefix(base + "/")
    }

    private static func statPayload(
        file: URL,
        values: URLResourceValues
    ) -> [String: Any] {
        let directory = values.isDirectory ?? false
        let date = values.contentModificationDate?.timeIntervalSince1970 ?? 0
        return [
            "mode": directory ? 0x41ED : 0x81A4,
            "size": directory ? 0 : (values.fileSize ?? 0),
            "lastAccessedTime": Int(date),
            "lastModifiedTime": Int(date),
            "isDirectory": directory,
            "isFile": values.isRegularFile ?? false
        ]
    }

    private static func number(_ args: [String: Any], _ key: String) -> Int64? {
        guard let value = args[key], !(value is NSNull) else { return nil }
        if let number = value as? NSNumber { return number.int64Value }
        if let text = value as? String { return Int64(text) }
        return nil
    }

    private static func nonNegative(_ args: [String: Any], _ key: String) -> Int64 {
        max(number(args, key) ?? 0, 0)
    }

    private static func fdString(_ value: Any?) -> String {
        if let text = value as? String { return text }
        if let number = value as? NSNumber { return number.stringValue }
        return ""
    }

    private static func buffer(key: String, data: Data) -> [[String: Any]] {
        [["key": key, "base64": data.base64EncodedString()]]
    }

    private static func decode(_ data: Data, encoding: String) -> String {
        switch encoding.lowercased() {
        case "base64":
            return data.base64EncodedString()
        case "hex":
            return data.map { String(format: "%02x", $0) }.joined()
        case "latin1", "binary":
            return String(data: data, encoding: .isoLatin1) ?? ""
        case "ucs2", "ucs-2", "utf16le", "utf-16le":
            return String(data: data, encoding: .utf16LittleEndian) ?? ""
        case "ascii":
            return String(data: data, encoding: .ascii) ?? ""
        default:
            return String(data: data, encoding: .utf8) ?? ""
        }
    }

    private static func encode(_ value: Any?, encoding: String) -> Data? {
        guard let value, !(value is NSNull) else { return Data() }
        guard let text = value as? String else { return nil }
        switch encoding.lowercased() {
        case "base64":
            return Data(base64Encoded: text, options: .ignoreUnknownCharacters)
        case "hex":
            var data = Data()
            var index = text.startIndex
            while index < text.endIndex {
                let next = text.index(index, offsetBy: 2, limitedBy: text.endIndex)
                    ?? text.endIndex
                guard let byte = UInt8(text[index..<next], radix: 16) else { return nil }
                data.append(byte)
                index = next
            }
            return data
        case "latin1", "binary":
            return text.data(using: .isoLatin1)
        case "ucs2", "ucs-2", "utf16le", "utf-16le":
            return text.data(using: .utf16LittleEndian)
        case "ascii":
            return text.data(using: .ascii)
        default:
            return text.data(using: .utf8)
        }
    }

    private static func hex<D: Digest>(_ digest: D) -> String {
        digest.map { String(format: "%02x", $0) }.joined()
    }

    // MARK: - Sandbox locations

    /// `<Application Support>/wechat-fs/<appId>/usr`, created on first use.
    static func userDirectory(appId: String) -> URL {
        let base = FileManager.default.urls(
            for: .applicationSupportDirectory,
            in: .userDomainMask
        ).first ?? FileManager.default.temporaryDirectory
        let safe = appId.filter {
            $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_"
        }
        let identifier = safe.isEmpty ? "app" : safe
        let directory = base
            .appendingPathComponent("wechat-fs", isDirectory: true)
            .appendingPathComponent(identifier, isDirectory: true)
            .appendingPathComponent("usr", isDirectory: true)
        try? FileManager.default.createDirectory(
            at: directory,
            withIntermediateDirectories: true
        )
        return directory
    }

    /// Resolve a `wxfile://` request (or the `qchat-wechat://host/...` and
    /// `wxfile.open.weixin.qq.com` aliases) for the page scheme handler. Only
    /// existing files are returned; the caller streams them.
    static func resolveForServing(_ url: URL, appId: String) -> URL? {
        if url.scheme == "wxfile" {
            let host = url.host ?? ""
            let relative = url.path.hasPrefix("/")
                ? String(url.path.dropFirst())
                : url.path
            let root: URL?
            switch host {
            case "usr": root = userDirectory(appId: appId)
            case "tmp": root = WechatRuntimeAssets.tempDirectory()
            default: root = nil
            }
            guard let root, let file = path(root: root, relative: relative, decode: false) else {
                return nil
            }
            return isExistingFile(file) ? file : nil
        }

        let text = url.absoluteString
        let roots: [String: (URL, Bool)] = [
            WechatRuntimeAssets.userPagePrefix: (userDirectory(appId: appId), true),
            WechatRuntimeAssets.tempPagePrefix: (WechatRuntimeAssets.tempDirectory(), true),
            "http://wxfile.open.weixin.qq.com/usr/": (userDirectory(appId: appId), true),
            "http://wxfile.open.weixin.qq.com/tmp/": (WechatRuntimeAssets.tempDirectory(), true)
        ]
        for (prefix, entry) in roots where text.hasPrefix(prefix) {
            guard let file = path(
                root: entry.0,
                relative: String(text.dropFirst(prefix.count)),
                decode: entry.1
            ) else {
                return nil
            }
            return isExistingFile(file) ? file : nil
        }
        return nil
    }

    private static func isExistingFile(_ file: URL) -> Bool {
        var directory: ObjCBool = false
        guard FileManager.default.fileExists(
            atPath: file.path,
            isDirectory: &directory
        ) else {
            return false
        }
        return !directory.boolValue
    }
}

/// `WAService.js` packs ArrayBuffers into `__nativeBuffers__` before every
/// invoke (`u.pack`). The file-system calls (`writeFile`, `writeSync`, ...) are
/// the only host APIs that receive binary arguments, so the payload is pulled
/// out by key: `{key:"data", base64:"..."}` becomes `buffers["data"]`.
enum WechatBuffers {
    static func unpack(_ args: inout [String: Any]) -> [String: Data] {
        guard let array = args["__nativeBuffers__"] as? [[String: Any]] else {
            return [:]
        }
        args.removeValue(forKey: "__nativeBuffers__")
        var buffers: [String: Data] = [:]
        for item in array {
            guard let key = item["key"] as? String, !key.isEmpty,
                  let base64 = item["base64"] as? String,
                  let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters) else {
                continue
            }
            buffers[key] = data
        }
        return buffers
    }
}
