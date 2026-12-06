import Foundation

/// Everything the iOS host serves and verifies.
///
/// The base library bytes come from the Swift package's copied
/// `Resources/WechatRuntime/2.25.3` folder (see `scripts/sync-ios-runtime.mjs`);
/// the CocoaPods path falls back to the pod's resource bundle or the main
/// bundle, so the same source works in both packaging modes.
final class WechatRuntimeAssets {
    static let scheme = "qchat-wechat"
    static let runtimeHost = "runtime"
    static let appHost = "app"
    static let hostHost = "host"

    static let serviceFile = "WAService.js"
    static let viewFile = "WAWebview.js"
    static let versionFile = "WAVersion.json"
    static let manifestFile = "runtime-manifest.json"

    static let requiredFiles: Set<String> = [
        serviceFile,
        viewFile,
        versionFile,
        manifestFile
    ]

    private let bundle: Bundle
    private let root: URL?

    /// `Bundle.module` only exists in a SwiftPM build; the CocoaPods build has to
    /// ask for the bundle that contains this class instead.
    static var defaultBundle: Bundle {
        #if SWIFT_PACKAGE
        return .module
        #else
        return Bundle(for: WechatRuntimeAssets.self)
        #endif
    }

    init(bundle: Bundle = WechatRuntimeAssets.defaultBundle) {
        self.bundle = bundle

        let resourceURL = bundle.resourceURL
        let candidates: [URL?] = [
            bundle.url(
                forResource: WechatRuntimeManifest.version,
                withExtension: nil,
                subdirectory: "WechatRuntime"
            ),
            bundle.url(forResource: "WechatRuntime", withExtension: nil)?.appendingPathComponent(
                WechatRuntimeManifest.version,
                isDirectory: true
            ),
            resourceURL?.appendingPathComponent(
                "WechatRuntime/\(WechatRuntimeManifest.version)",
                isDirectory: true
            )
        ]
        self.root = candidates.compactMap { $0 }.first {
            FileManager.default.fileExists(atPath: $0.path)
        }
    }

    func url(for name: String) -> URL? {
        guard Self.requiredFiles.contains(name) else { return nil }

        var candidates: [URL] = []
        if let root {
            candidates.append(root.appendingPathComponent(name))
        }
        // CocoaPods copies `../runtime/2.25.3/*` into the bundle root.
        if let direct = bundle.url(forResource: name, withExtension: nil) {
            candidates.append(direct)
        }
        if let resourceURL = bundle.resourceURL {
            candidates.append(resourceURL.appendingPathComponent(name))
        }

        return candidates.first {
            FileManager.default.fileExists(atPath: $0.path)
        }
    }

    func open(_ name: String) -> InputStream? {
        guard let url = url(for: name) else { return nil }
        return InputStream(url: url)
    }

    func data(for name: String) -> Data? {
        guard let url = url(for: name) else { return nil }
        return try? Data(contentsOf: url)
    }

    func string(for name: String) -> String? {
        guard let data = data(for: name) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    /// Verify the vendored runtime against `runtime-manifest.json`.
    func verify() -> WechatRuntimeManifest.Verification {
        guard let text = string(for: Self.manifestFile) else {
            return .failure(
                "runtime-manifest-missing",
                "runtime-manifest.json is missing from the packaged resources"
            )
        }
        guard let manifest = WechatRuntimeManifest.read(text) else {
            return .failure("runtime-manifest-invalid", "runtime-manifest.json is malformed")
        }
        if manifest.version != WechatRuntimeManifest.version {
            return .failure(
                "runtime-version",
                "runtime manifest is \(manifest.version), expected \(WechatRuntimeManifest.version)"
            )
        }
        return WechatRuntimeManifest.verify(manifest) { [weak self] name in
            self?.open(name)
        }
    }

    // MARK: - URLs

    static func runtimeURL(_ name: String) -> URL? {
        url(host: runtimeHost, path: name)
    }

    static func appURL(appId: String, version: String, relative: String) -> URL? {
        url(host: appHost, path: "\(appId)/\(version)/\(relative)")
    }

    static func hostURL(_ page: String) -> URL? {
        url(host: hostHost, path: page)
    }

    private static func url(host: String, path: String) -> URL? {
        var components = URLComponents()
        components.scheme = scheme
        components.host = host
        components.percentEncodedPath = "/" + path
            .split(separator: "/", omittingEmptySubsequences: false)
            .map { segment in
                String(segment).addingPercentEncoding(withAllowedCharacters: .urlPathAllowed)
                    ?? String(segment)
            }
            .joined(separator: "/")
        return components.url
    }

    // MARK: - Path safety

    /// Decode a bundle-relative path and reject anything that could escape the
    /// installed version directory or ask for a source file.
    static func decodeRelativePath(_ path: String) -> String? {
        guard let decoded = path.removingPercentEncoding, !decoded.isEmpty else {
            return nil
        }
        if decoded.hasPrefix("/")
            || decoded.contains("\\")
            || decoded.contains("\u{0000}")
            || decoded.contains(":") {
            return nil
        }
        let segments = decoded.split(separator: "/", omittingEmptySubsequences: false)
        if segments.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." }) {
            return nil
        }
        guard isBundleAsset(decoded) else { return nil }
        return decoded
    }

    static func resolve(root: URL, relative: String) -> URL? {
        let rootURL = root.resolvingSymlinksInPath().standardizedFileURL
        let candidate = URL(fileURLWithPath: relative, relativeTo: rootURL)
            .resolvingSymlinksInPath()
            .standardizedFileURL
        let rootPath = rootURL.path
        guard candidate.path == rootPath
            || candidate.path.hasPrefix(rootPath + "/") else {
            return nil
        }
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: candidate.path, isDirectory: &isDirectory),
              !isDirectory.boolValue else {
            return nil
        }
        return candidate
    }

    /// Compiled JS/JSON plus the package's drawable/media files. Source
    /// `.wxml`/`.wxss` are never served, matching the Android allowlist.
    private static let bundleExtensions: Set<String> = [
        "js", "json",
        "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico",
        "woff", "woff2", "ttf", "otf",
        "mp3", "wav", "m4a", "aac", "ogg",
        "mp4", "webm", "mov"
    ]

    private static func isBundleAsset(_ relative: String) -> Bool {
        let name = (relative as NSString).lastPathComponent
        if name.isEmpty || name.hasPrefix(".") { return false }
        let ext = (name as NSString).pathExtension.lowercased()
        return bundleExtensions.contains(ext)
    }

    static func mimeType(_ name: String) -> String {
        switch (name as NSString).pathExtension.lowercased() {
        case "html": return "text/html"
        case "js": return "text/javascript"
        case "css": return "text/css"
        case "json": return "application/json"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "gif": return "image/gif"
        case "webp": return "image/webp"
        case "svg": return "image/svg+xml"
        case "bmp": return "image/bmp"
        case "ico": return "image/x-icon"
        case "woff": return "font/woff"
        case "woff2": return "font/woff2"
        case "ttf": return "font/ttf"
        case "otf": return "font/otf"
        case "mp3": return "audio/mpeg"
        case "wav": return "audio/wav"
        case "m4a": return "audio/mp4"
        case "aac": return "audio/aac"
        case "ogg": return "audio/ogg"
        case "mp4": return "video/mp4"
        case "webm": return "video/webm"
        case "mov": return "video/quicktime"
        default: return "application/octet-stream"
        }
    }
}
