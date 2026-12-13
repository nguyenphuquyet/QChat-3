import Foundation

/// A malformed or unsupported installed bundle.
struct WechatBundleError: Error {
    let code: String
    let message: String
}

/// The installed `qchat-miniapp-bundle` the official runtime boots.
///
/// `manifest.json` is written by `packageBundle()` in `src/bundle.ts`; this type
/// reads the fields the iOS host needs and refuses a package of the other
/// runtime (`qchat-view-bundle`), so the existing independent Mini Apps keep
/// running through their own host unchanged.
struct WechatBundle {
    static let format = "qchat-miniapp-bundle"
    static let formatVersion = 1

    static let manifest = "manifest.json"
    static let appConfig = "app-config.json"
    static let appService = "app-service.js"
    static let wxml = "app.wxml.js"
    static let wxssComm = "wxss.comm.js"
    static let appWxss = "app.wxss.js"

    let rootDir: URL
    let appId: String
    let version: String
    let entryPage: String
    let pages: [String]
    let components: [String]
    let window: [String: Any]
    let tabBar: [String: Any]?
    /// `app.json`'s global `usingComponents`, inherited by every route.
    let usingComponents: [String: Any]?

    func file(_ name: String) -> URL {
        rootDir.appendingPathComponent(name)
    }

    @discardableResult
    func requireFile(_ name: String) throws -> URL {
        let file = self.file(name)
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: file.path, isDirectory: &isDirectory),
              !isDirectory.boolValue else {
            throw WechatBundleError(
                code: "bundle-missing-file",
                message: "bundle is missing \(name)"
            )
        }
        return file
    }

    func hasWxss(_ route: String) -> Bool {
        FileManager.default.fileExists(atPath: file("\(route).wxss.js").path)
    }

    func hasAppWxss() -> Bool {
        FileManager.default.fileExists(atPath: file(Self.appWxss).path)
    }

    /// The page/component JSON the compiled bundle carries.
    ///
    /// `WAWebview.js` reads `__wxAppCode__["<route>.json"].usingComponents`
    /// before it can instantiate a custom component, so the host has to publish
    /// the real document instead of an empty map.
    func appCodeJson(_ route: String) -> [String: Any]? {
        guard let data = try? Data(contentsOf: file("\(route).json")),
              let object = try? JSONSerialization.jsonObject(with: data) else {
            return nil
        }
        return object as? [String: Any]
    }

    func title() -> String {
        (window["navigationBarTitleText"] as? String) ?? "Mini Program"
    }

    /// `window.backgroundColor`: the colour WeChat paints behind a page until
    /// its own WXSS runs. The compiled `app.wxss` sets the same colour on the
    /// page element, so the first frames already match the finished page
    /// instead of flashing the WebView's default white.
    var pageBackground: String {
        WechatBundle.normalizeBackground(window["backgroundColor"])
    }

    /// Tab pages are the only pages WeChat keeps alive across navigation: a
    /// `switchTab` back to one runs `onShow` instead of reloading the document.
    func isTabPage(_ route: String) -> Bool {
        WechatBundle.tabRoutes(tabBar).contains(route)
    }

    /// The routes declared in `tabBar.list[].pagePath`, normalised like any
    /// other route (no leading `/`, no `.html`).
    static func tabRoutes(_ tabBar: [String: Any]?) -> Set<String> {
        guard let list = tabBar?["list"] as? [[String: Any]] else { return [] }
        var routes = Set<String>()
        for item in list {
            guard var path = item["pagePath"] as? String else { continue }
            path = path.trimmingCharacters(in: .whitespacesAndNewlines)
            if path.hasPrefix("/") { path.removeFirst() }
            if path.hasSuffix(".html") { path.removeLast(5) }
            if !path.isEmpty { routes.insert(path) }
        }
        return routes
    }

    /// Normalise a WeChat colour literal (`#RGB` / `#RRGGBB`) to `#RRGGBB`.
    /// Anything else falls back to white, WeChat's default page colour.
    static func normalizeBackground(_ value: Any?) -> String {
        guard let raw = value as? String else { return "#FFFFFF" }
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.hasPrefix("#") else { return "#FFFFFF" }
        let hex = String(text.dropFirst())
        guard hex.count == 3 || hex.count == 6,
              hex.allSatisfy({ $0.isHexDigit }) else {
            return "#FFFFFF"
        }
        return "#" + hex.uppercased()
    }

    /// The `__wxConfig` both realms read at boot. The Node host in
    /// `src/service-host.ts` writes the same shape; the fields the official
    /// libraries branch on (`renderer`, `clientDebug`, `wmpfDirectInvokeJs`) are
    /// explicit so the webview path is selected.
    func wxConfig(
        platform: String = "ios",
        systemPlatform: String? = nil
    ) -> [String: Any] {
        var pageConfig: [String: Any] = [:]
        for route in pages {
            pageConfig["\(route).html"] = ["window": window]
        }

        return [
            "isIsolateContext": false,
            "platform": platform,
            "renderer": "webview",
            "pages": pages,
            "page": pageConfig,
            "global": ["window": window],
            "tabBar": tabBar ?? NSNull(),
            "subPackages": [Any](),
            "plugins": [String: Any](),
            "accountInfo": [
                "appId": "wx0000000000000000",
                "envVersion": "develop"
            ],
            "appLaunchInfo": [
                "path": entryPage,
                "scene": 1001,
                "query": [String: Any](),
                "mode": "default"
            ] as [String: Any],
            "entryPagePath": entryPage,
            "debug": true,
            "clientDebug": true,
            "wmpfDirectInvokeJs": true,
            "isFirstPage": true,
            "isLazyLoad": false,
            "version": 2,
            "SDKVersion": WechatRuntimeManifest.version,
            "clientVersion": 402653184,
            "envVersion": "develop",
            "env": ["USER_DATA_PATH": WechatFileSystem.userDataPath],
            "host": ["env": "WeChat"],
            "system": [
                "model": "iPhone",
                "pixelRatio": 3,
                "windowWidth": 390,
                "windowHeight": 844,
                "platform": systemPlatform ?? platform
            ] as [String: Any],
            "theme": ["theme": "light"],
            "window": window
        ]
    }

    // MARK: - Reading

    /// Cheap runtime-type probe for the launcher: true only for the official
    /// tier. `qchat-view-bundle` packages return false and stay on the old host.
    static func detects(_ rootDir: URL) -> Bool {
        let manifest = rootDir.appendingPathComponent(Self.manifest)
        guard let data = try? Data(contentsOf: manifest),
              let object = try? JSONSerialization.jsonObject(with: data),
              let json = object as? [String: Any] else {
            return false
        }
        return json["format"] as? String == format
    }

    static func read(rootDir: URL, appId: String, version: String) throws -> WechatBundle {
        let manifestFile = rootDir.appendingPathComponent(manifest)
        guard let data = try? Data(contentsOf: manifestFile) else {
            throw WechatBundleError(
                code: "bundle-manifest-missing",
                message: "manifest.json is missing from \(rootDir.path)"
            )
        }
        guard let object = try? JSONSerialization.jsonObject(with: data),
              let json = object as? [String: Any] else {
            throw WechatBundleError(
                code: "bundle-manifest-invalid",
                message: "manifest.json is not valid JSON"
            )
        }
        guard json["format"] as? String == format else {
            throw WechatBundleError(
                code: "bundle-runtime-type",
                message: "manifest.json is not a \(format) package"
            )
        }
        let declaredFormat = (json["formatVersion"] as? NSNumber)?.intValue ?? -1
        guard declaredFormat == formatVersion else {
            throw WechatBundleError(
                code: "bundle-format-version",
                message: "unsupported bundle format version \(declaredFormat)"
            )
        }

        var pages: [String] = []
        for item in (json["pages"] as? [Any] ?? []) {
            guard let route = item as? String, isRoute(route) else {
                throw WechatBundleError(
                    code: "bundle-route",
                    message: "illegal page route \"\(String(describing: item))\""
                )
            }
            pages.append(route)
        }
        guard !pages.isEmpty else {
            throw WechatBundleError(code: "bundle-route", message: "bundle declares no pages")
        }

        let declaredEntry = (json["entryPage"] as? String) ?? ""
        let entry = declaredEntry.isEmpty ? pages[0] : declaredEntry
        guard pages.contains(entry) else {
            throw WechatBundleError(
                code: "bundle-entry",
                message: "entryPage \"\(entry)\" is not one of the bundle pages"
            )
        }

        var components: [String] = []
        for item in (json["components"] as? [Any] ?? []) {
            if let component = item as? String, !component.isEmpty {
                components.append(component)
            }
        }

        let window = readWindow(rootDir: rootDir)
        let tabBar = readTabBar(rootDir: rootDir)
        let bundle = WechatBundle(
            rootDir: rootDir,
            appId: appId,
            version: version,
            entryPage: entry,
            pages: pages,
            components: components,
            window: window,
            tabBar: tabBar,
            usingComponents: readAppConfig(rootDir: rootDir)?["usingComponents"] as? [String: Any]
        )
        _ = try bundle.requireFile(appService)
        _ = try bundle.requireFile(wxml)
        return bundle
    }

    private static func readWindow(rootDir: URL) -> [String: Any] {
        if let json = readAppConfig(rootDir: rootDir),
           let window = json["window"] as? [String: Any] {
            return window
        }
        return [
            "navigationBarTitleText": "Mini Program",
            "navigationStyle": "default"
        ]
    }

    /// `tabBar.custom: true` is what makes `WAWebview.js` inject the
    /// `custom-tab-bar/index` component. A null here hides the bottom bar even
    /// though the bundle compiled it.
    private static func readTabBar(rootDir: URL) -> [String: Any]? {
        readAppConfig(rootDir: rootDir)?["tabBar"] as? [String: Any]
    }

    private static func readAppConfig(rootDir: URL) -> [String: Any]? {
        let appConfigFile = rootDir.appendingPathComponent(appConfig)
        guard let data = try? Data(contentsOf: appConfigFile),
              let object = try? JSONSerialization.jsonObject(with: data) else {
            return nil
        }
        return object as? [String: Any]
    }

    private static func isRoute(_ route: String) -> Bool {
        guard !route.trimmingCharacters(in: .whitespaces).isEmpty,
              !route.hasPrefix("/"),
              !route.contains("\\") else {
            return false
        }
        return !route.split(separator: "/", omittingEmptySubsequences: false)
            .contains(where: { $0.isEmpty || $0 == "." || $0 == ".." })
    }
}
