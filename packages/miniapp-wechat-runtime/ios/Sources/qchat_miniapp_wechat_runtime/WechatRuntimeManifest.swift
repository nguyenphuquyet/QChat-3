import CryptoKit
import Foundation

/// The vendored `runtime-manifest.json` contract.
///
/// The manifest is what makes "the official runtime, unmodified" checkable: every
/// listed file is hashed before its bytes reach a `JSContext` or a `WKWebView`.
/// A mismatch refuses to boot, exactly like the Android host.
enum WechatRuntimeManifest {
    static let format = "qchat-wechat-runtime"
    static let version = "2.25.3"

    struct Entry {
        let name: String
        let role: String
        let bytes: Int64
        let sha256: String
    }

    struct Manifest {
        let format: String
        let version: String
        let updateTime: String
        let files: [Entry]
    }

    struct Verification {
        let ok: Bool
        let code: String
        let message: String

        static func success() -> Verification {
            Verification(ok: true, code: "ok", message: "runtime verified")
        }

        static func failure(_ code: String, _ message: String) -> Verification {
            Verification(ok: false, code: code, message: message)
        }
    }

    static func read(_ text: String?) -> Manifest? {
        guard let text, let data = text.data(using: .utf8) else { return nil }
        guard let object = try? JSONSerialization.jsonObject(with: data),
              let raw = object as? [String: Any] else {
            return nil
        }
        guard let format = raw["format"] as? String,
              let version = raw["version"] as? String,
              let rawFiles = raw["files"] as? [[String: Any]],
              !rawFiles.isEmpty else {
            return nil
        }

        var files: [Entry] = []
        files.reserveCapacity(rawFiles.count)
        for file in rawFiles {
            guard let name = file["name"] as? String,
                  isSafeName(name),
                  let bytes = (file["bytes"] as? NSNumber)?.int64Value,
                  bytes >= 0,
                  let sha = file["sha256"] as? String,
                  sha.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil else {
                return nil
            }
            files.append(
                Entry(
                    name: name,
                    role: file["role"] as? String ?? "",
                    bytes: bytes,
                    sha256: sha
                )
            )
        }

        return Manifest(
            format: format,
            version: version,
            updateTime: raw["updateTime"] as? String ?? "",
            files: files
        )
    }

    /// Hash every entry and compare both size and digest.
    ///
    /// `open` returns a fresh stream for a file name, or nil when it is missing.
    static func verify(
        _ manifest: Manifest,
        open: (String) -> InputStream?
    ) -> Verification {
        if manifest.format != format {
            return .failure(
                "runtime-manifest-format",
                "unsupported runtime format \"\(manifest.format)\""
            )
        }

        for entry in manifest.files {
            guard let stream = open(entry.name) else {
                return .failure("runtime-file-missing", "\(entry.name) is missing")
            }
            guard let digest = digest(stream) else {
                return .failure("runtime-file-read", "\(entry.name) could not be read")
            }
            if digest.bytes != entry.bytes {
                return .failure(
                    "runtime-file-size",
                    "\(entry.name) is \(digest.bytes) bytes, expected \(entry.bytes)"
                )
            }
            if digest.sha256 != entry.sha256 {
                return .failure(
                    "runtime-file-sha256",
                    "\(entry.name) has SHA-256 \(digest.sha256), expected \(entry.sha256)"
                )
            }
        }

        return .success()
    }

    private static func digest(_ stream: InputStream) -> (bytes: Int64, sha256: String)? {
        var hasher = SHA256()
        var total: Int64 = 0
        let capacity = 64 * 1024
        let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: capacity)
        defer { buffer.deallocate() }

        stream.open()
        defer { stream.close() }

        while stream.hasBytesAvailable {
            let read = stream.read(buffer, maxLength: capacity)
            if read < 0 { return nil }
            if read == 0 { break }
            hasher.update(data: Data(bytes: buffer, count: read))
            total += Int64(read)
        }

        let hex = hasher.finalize().map { String(format: "%02x", $0) }.joined()
        return (total, hex)
    }

    private static func isSafeName(_ name: String) -> Bool {
        !name.isEmpty
            && !name.hasPrefix(".")
            && !name.contains("/")
            && !name.contains("\\")
            && (name as NSString).lastPathComponent == name
    }
}
