import CryptoKit
import XCTest
@testable import qchat_miniapp_wechat_runtime

/// Pure checks for the pieces that do not need a running WebView.
///
/// These are the contracts the on-device host relies on: the runtime-type probe
/// must not confuse the official tier with the existing independent bundle, the
/// packaged runtime must verify byte-for-byte, and the bridge's id normalisation
/// must match the Android host.
final class WechatRuntimeTests: XCTestCase {
    func testPackagedRuntimeVerifiesAgainstItsManifest() throws {
        let assets = WechatRuntimeAssets()
        let verification = assets.verify()
        XCTAssertTrue(verification.ok, verification.message)

        let text = try XCTUnwrap(assets.string(for: WechatRuntimeAssets.manifestFile))
        let manifest = try XCTUnwrap(WechatRuntimeManifest.read(text))
        XCTAssertEqual(manifest.format, WechatRuntimeManifest.format)
        XCTAssertEqual(manifest.version, "2.25.3")
        XCTAssertEqual(manifest.updateTime, "2022.8.17 12:46:00")
        XCTAssertEqual(manifest.files.count, 3)
        XCTAssertEqual(
            Set(manifest.files.map(\.name)),
            Set(["WAService.js", "WAWebview.js", "WAVersion.json"])
        )
    }

    func testDetectsOnlyTheOfficialRuntimeManifest() throws {
        let root = try makeTemporaryDirectory()
        defer { try? FileManager.default.removeItem(at: root) }

        try write(
            #"{"format":"qchat-view-bundle","formatVersion":1}"#,
            to: root.appendingPathComponent("manifest.json")
        )
        XCTAssertFalse(WechatBundle.detects(root))

        try write(
            #"{"format":"qchat-miniapp-bundle","formatVersion":1,"pages":["pages/index/index"]}"#,
            to: root.appendingPathComponent("manifest.json")
        )
        XCTAssertTrue(WechatBundle.detects(root))
    }

    func testReadsTheBundleAndKeepsTheEntryPage() throws {
        let root = try makeTemporaryDirectory()
        defer { try? FileManager.default.removeItem(at: root) }

        try write(
            """
            {
              "format": "qchat-miniapp-bundle",
              "formatVersion": 1,
              "entryPage": "pages/second/second",
              "pages": ["pages/index/index", "pages/second/second"],
              "components": ["components/card/card"]
            }
            """,
            to: root.appendingPathComponent("manifest.json")
        )
        try write(
            #"""
            {
              "window": {"navigationBarTitleText": "Hello"},
              "tabBar": {"custom": true, "list": [{"pagePath": "pages/index/index.html"}]}
            }
            """#,
            to: root.appendingPathComponent("app-config.json")
        )
        try write("/* service */", to: root.appendingPathComponent("app-service.js"))
        try write("/* wxml */", to: root.appendingPathComponent("app.wxml.js"))
        try FileManager.default.createDirectory(
            at: root.appendingPathComponent("pages/index"),
            withIntermediateDirectories: true
        )
        try write(
            #"{"usingComponents":{"card":"/components/card/card"}}"#,
            to: root.appendingPathComponent("pages/index/index.json")
        )

        let bundle = try WechatBundle.read(
            rootDir: root,
            appId: "com.example.hello",
            version: "1.0.0"
        )
        XCTAssertEqual(bundle.entryPage, "pages/second/second")
        XCTAssertEqual(bundle.pages.count, 2)
        XCTAssertEqual(bundle.title(), "Hello")

        let config = bundle.wxConfig(platform: "ios")
        XCTAssertEqual(config["renderer"] as? String, "webview")
        XCTAssertEqual(config["clientDebug"] as? Bool, true)
        XCTAssertEqual(config["wmpfDirectInvokeJs"] as? Bool, true)
        XCTAssertEqual(config["platform"] as? String, "ios")
        XCTAssertEqual(config["SDKVersion"] as? String, "2.25.3")

        // The view realm runs the web target while the page still reports the
        // real operating system, exactly like WeChat on a phone.
        let viewConfig = bundle.wxConfig(platform: "devtools", systemPlatform: "ios")
        XCTAssertEqual(viewConfig["platform"] as? String, "devtools")
        XCTAssertEqual(
            (viewConfig["system"] as? [String: Any])?["platform"] as? String,
            "ios"
        )

        // `tabBar` has to reach the view runtime or the custom tab bar is never
        // mounted, and the real page JSON carries `usingComponents`.
        XCTAssertEqual(bundle.tabBar?["custom"] as? Bool, true)
        XCTAssertNotNil(config["tabBar"] as? [String: Any])
        let pageJson = try XCTUnwrap(bundle.appCodeJson("pages/index/index"))
        let using = try XCTUnwrap(pageJson["usingComponents"] as? [String: Any])
        XCTAssertEqual(using["card"] as? String, "/components/card/card")

        // The compiler emits one combined `app.wxml.js` and no per-route
        // `.wxml` files, so the host cannot use file existence to decide what
        // to register. It has to publish the `$gwx` render functions and the
        // real JSON; gating on the missing file emptied `usingComponents` and
        // dropped every custom component.
        XCTAssertFalse(
            FileManager.default.fileExists(
                atPath: root.appendingPathComponent("pages/index/index.wxml").path
            )
        )
        let registration = WechatViewHost.registrationScript(bundle: bundle)
        // Quote through the same helper the host uses: it escapes `/` as `\/`,
        // which is the same string literal to JavaScript.
        XCTAssertTrue(
            registration.contains("$gwx(\(WechatJson.quote("./pages/index/index.wxml")))"),
            registration
        )
        XCTAssertTrue(
            registration.contains("__wxAppCode__[\(WechatJson.quote("pages/index/index.wxml"))]"),
            registration
        )
        XCTAssertTrue(
            registration.contains(
                "__wxAppCode__[\(WechatJson.quote("components/card/card.wxml"))]"
            ),
            registration
        )
        XCTAssertTrue(
            registration.contains(
                "__wxAppCode__[\(WechatJson.quote("pages/index/index.json"))]="
            ),
            registration
        )
        XCTAssertTrue(
            registration.contains(WechatJson.quote("/components/card/card")),
            registration
        )
    }

    func testRefusesTheOtherRuntimeFormat() throws {
        let root = try makeTemporaryDirectory()
        defer { try? FileManager.default.removeItem(at: root) }

        try write(
            #"{"format":"qchat-view-bundle","formatVersion":1,"pages":["pages/index/index"]}"#,
            to: root.appendingPathComponent("manifest.json")
        )
        try write("/* service */", to: root.appendingPathComponent("app-service.js"))
        try write("/* wxml */", to: root.appendingPathComponent("app.wxml.js"))

        do {
            _ = try WechatBundle.read(
                rootDir: root,
                appId: "com.example.hello",
                version: "1.0.0"
            )
            XCTFail("a view bundle must not boot the official runtime")
        } catch let error as WechatBundleError {
            XCTAssertEqual(error.code, "bundle-runtime-type")
        }
    }

    func testVerifiesAManifestBySizeAndSHA256() throws {
        let bytes = Data("hello".utf8)
        let sha = SHA256.hash(data: bytes)
            .map { String(format: "%02x", $0) }
            .joined()
        let text = """
        {
          "format": "qchat-wechat-runtime",
          "version": "2.25.3",
          "files": [
            {"name":"WAService.js","role":"service","bytes":\(bytes.count),"sha256":"\(sha)"}
          ]
        }
        """
        let manifest = try XCTUnwrap(WechatRuntimeManifest.read(text))

        let ok = WechatRuntimeManifest.verify(manifest) { name in
            name == "WAService.js" ? InputStream(data: bytes) : nil
        }
        XCTAssertTrue(ok.ok)

        let sizeMismatch = WechatRuntimeManifest.verify(manifest) { _ in
            InputStream(data: Data("hi".utf8))
        }
        XCTAssertFalse(sizeMismatch.ok)
        XCTAssertEqual(sizeMismatch.code, "runtime-file-size")

        let digestMismatch = WechatRuntimeManifest.verify(manifest) { _ in
            InputStream(data: Data("HELLO".utf8))
        }
        XCTAssertFalse(digestMismatch.ok)
        XCTAssertEqual(digestMismatch.code, "runtime-file-sha256")
    }

    func testNormalisesWebviewIdsAndDropsZero() {
        XCTAssertEqual(WechatJson.parseIds([3, 0, 4]), [3, 4])
        XCTAssertEqual(WechatJson.parseIds(7), [7])
        XCTAssertEqual(WechatJson.parseIds(0), [])
        XCTAssertEqual(WechatJson.parseIds("[2]"), [2])
        XCTAssertEqual(WechatJson.parseIds("nope"), [])
    }

    func testNormalisesTheWindowPageBackground() {
        // `window.backgroundColor` is what WeChat paints behind a page before
        // its WXSS runs; the host used to leave the WebView white instead.
        XCTAssertEqual(WechatBundle.normalizeBackground("#fff5f9"), "#FFF5F9")
        XCTAssertEqual(WechatBundle.normalizeBackground("#abc"), "#ABC")
        XCTAssertEqual(WechatBundle.normalizeBackground("  #FFFFFF  "), "#FFFFFF")
        XCTAssertEqual(WechatBundle.normalizeBackground("red"), "#FFFFFF")
        XCTAssertEqual(WechatBundle.normalizeBackground("#ff"), "#FFFFFF")
        XCTAssertEqual(WechatBundle.normalizeBackground("#GGGGGG"), "#FFFFFF")
        XCTAssertEqual(WechatBundle.normalizeBackground(nil), "#FFFFFF")
        XCTAssertEqual(WechatBundle.normalizeBackground(42), "#FFFFFF")
    }

    func testFindsTheTabRoutesFromTheTabBar() {
        // Only these pages are kept alive by `switchTab`; every other route
        // loads a new document.
        let tabBar: [String: Any] = [
            "list": [
                ["pagePath": "pages/home/index"],
                ["pagePath": "/pages/category/index.html"],
                ["pagePath": ""]
            ]
        ]
        XCTAssertEqual(
            WechatBundle.tabRoutes(tabBar),
            ["pages/home/index", "pages/category/index"]
        )
        XCTAssertEqual(WechatBundle.tabRoutes(nil), [])
    }

    func testStampsTheSourceWebviewIdOnAViewSync() {
        // `WAWebview.js` publishes `{enableNTrans:false}` with no id because
        // native transport is off. WAService registers a message-channel client
        // from this payload and only then flushes the publishes it queued for
        // that webview, so the host has to stamp the source id. Without it a
        // page created after launch (`switchTab`, `navigateTo`, `redirectTo`,
        // `reLaunch`) receives nothing and stays blank.
        let payload: [String: Any] = ["enableNTrans": false]
        let sync = WechatRuntimeBridge.syncPayload(payload, webviewId: 2)
        XCTAssertEqual(sync["id"] as? Int, 2)
        XCTAssertEqual(sync["enableNTrans"] as? Bool, false)

        // An explicit client id wins, and a non-object payload still carries
        // the source id.
        XCTAssertEqual(
            WechatRuntimeBridge.syncPayload(["id": 7], webviewId: 2)["id"] as? Int,
            7
        )
        XCTAssertEqual(
            WechatRuntimeBridge.syncPayload(nil, webviewId: 4)["id"] as? Int,
            4
        )
    }

    func testRejectsPathEscapes() {
        XCTAssertNil(WechatRuntimeAssets.decodeRelativePath("../manifest.json"))
        XCTAssertNil(WechatRuntimeAssets.decodeRelativePath("pages/%2e%2e/app.js"))
        XCTAssertNil(WechatRuntimeAssets.decodeRelativePath("/etc/passwd"))
        XCTAssertNil(WechatRuntimeAssets.decodeRelativePath("pages/index.wxml"))
        XCTAssertEqual(
            WechatRuntimeAssets.decodeRelativePath("pages/index/index.js"),
            "pages/index/index.js"
        )
    }

    // MARK: - Helpers

    private func makeTemporaryDirectory() throws -> URL {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("qchat-wechat-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(
            at: root,
            withIntermediateDirectories: true
        )
        return root
    }

    private func write(_ text: String, to url: URL) throws {
        try text.write(to: url, atomically: true, encoding: .utf8)
    }
}
