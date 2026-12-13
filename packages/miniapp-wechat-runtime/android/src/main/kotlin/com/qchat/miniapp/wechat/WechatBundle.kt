package com.qchat.miniapp.wechat

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** A malformed or unsupported installed bundle. */
internal class WechatBundleException(
    val code: String,
    override val message: String,
) : Exception(message)

/**
 * The installed `qchat-miniapp-bundle` the official runtime boots.
 *
 * `manifest.json` is written by `packageBundle()` in `src/bundle.ts`; this type
 * reads the fields the host needs and refuses a package of the other runtime
 * (`qchat-view-bundle`), so the existing QuickJS/WebView Mini Apps keep running
 * through their own host unchanged.
 */
internal data class WechatBundle(
    val rootDir: File,
    val appId: String,
    val version: String,
    val entryPage: String,
    val pages: List<String>,
    val components: List<String>,
    val window: JSONObject,
    val tabBar: JSONObject?,
    /** `app.json`'s global `usingComponents`, inherited by every route. */
    val usingComponents: JSONObject?,
) {
    fun file(name: String): File = File(rootDir, name)

    fun requireFile(name: String): File {
        val file = file(name)
        if (!file.isFile) {
            throw WechatBundleException("bundle-missing-file", "bundle is missing $name")
        }
        return file
    }

    fun hasWxss(route: String): Boolean = file("$route.wxss.js").isFile

    fun hasAppWxss(): Boolean = file("app.wxss.js").isFile

    /**
     * The page/component JSON the compiled bundle carries.
     *
     * `WAWebview.js` reads `__wxAppCode__["<route>.json"].usingComponents`
     * before it can instantiate a custom component, so the host has to publish
     * the real document instead of an empty map.
     */
    fun appCodeJson(route: String): JSONObject? {
        val json = file("$route.json")
        if (!json.isFile) return null
        return try {
            JSONObject(json.readText())
        } catch (_: Exception) {
            null
        }
    }

    fun title(): String =
        window.optString("navigationBarTitleText", "Mini Program")

    /**
     * `window.backgroundColor`: the colour WeChat paints behind a page until its
     * own WXSS runs. The compiled `app.wxss` sets the same colour on the page
     * element, so the first frames match the finished page instead of flashing
     * the WebView's default white.
     */
    val pageBackground: String
        get() = normalizeBackground(window.optString("backgroundColor"))

    /**
     * Tab pages are the only pages WeChat keeps alive across navigation: a
     * `switchTab` back to one runs `onShow` instead of reloading the document.
     */
    fun isTabPage(route: String): Boolean = tabRoutes(tabBar).contains(route)

    /**
     * The `__wxConfig` both realms read at boot. The service host in
     * `src/service-host.ts` writes the same shape; the fields the official
     * libraries branch on (`renderer`, `clientDebug`, `wmpfDirectInvokeJs`) are
     * explicit so the webview path is selected.
     */
    fun wxConfig(
        platform: String = "android",
        systemPlatform: String = platform,
    ): JSONObject {
        val pageConfig = JSONObject()
        for (route in pages) {
            pageConfig.put("$route.html", JSONObject().put("window", window))
        }

        val config = JSONObject()
        config.put("isIsolateContext", false)
        config.put("platform", platform)
        config.put("renderer", "webview")
        config.put("pages", JSONArray(pages))
        config.put("page", pageConfig)
        config.put("global", JSONObject().put("window", window))
        config.put("tabBar", tabBar ?: JSONObject.NULL)
        config.put("subPackages", JSONArray())
        config.put("plugins", JSONObject())
        config.put(
            "accountInfo",
            JSONObject()
                .put("appId", "wx0000000000000000")
                .put("envVersion", "develop"),
        )
        config.put(
            "appLaunchInfo",
            JSONObject()
                .put("path", entryPage)
                .put("scene", 1001)
                .put("query", JSONObject())
                .put("mode", "default"),
        )
        config.put("entryPagePath", entryPage)
        config.put("debug", true)
        config.put("clientDebug", true)
        config.put("wmpfDirectInvokeJs", true)
        config.put("isFirstPage", true)
        config.put("isLazyLoad", false)
        config.put("version", 2)
        config.put("SDKVersion", WechatRuntimeManifest.VERSION)
        config.put("clientVersion", 402653184)
        config.put("envVersion", "develop")
        config.put(
            "env",
            JSONObject().put("USER_DATA_PATH", WechatFileSystem.USER_DATA_PATH),
        )
        config.put("host", JSONObject().put("env", "WeChat"))
        config.put(
            "system",
            JSONObject()
                .put("model", "Android")
                .put("pixelRatio", 3)
                .put("windowWidth", 390)
                .put("windowHeight", 844)
                .put("platform", systemPlatform),
        )
        config.put("theme", JSONObject().put("theme", "light"))
        config.put("window", window)
        return config
    }

    companion object {
        const val FORMAT = "qchat-miniapp-bundle"
        const val FORMAT_VERSION = 1
        const val MANIFEST = "manifest.json"
        const val APP_CONFIG = "app-config.json"
        const val APP_SERVICE = "app-service.js"
        const val WXML = "app.wxml.js"
        const val WXSS_COMM = "wxss.comm.js"
        const val APP_WXSS = "app.wxss.js"

        /**
         * The routes declared in `tabBar.list[].pagePath`, normalised like any
         * other route (no leading `/`, no `.html`).
         */
        fun tabRoutes(tabBar: JSONObject?): Set<String> {
            val list = tabBar?.optJSONArray("list") ?: return emptySet()
            val routes = HashSet<String>()
            for (index in 0 until list.length()) {
                val item = list.optJSONObject(index) ?: continue
                var path = item.optString("pagePath").trim()
                if (path.startsWith("/")) path = path.substring(1)
                if (path.endsWith(".html")) path = path.dropLast(5)
                if (path.isNotEmpty()) routes.add(path)
            }
            return routes
        }

        /**
         * Normalise a WeChat colour literal (`#RGB` / `#RRGGBB`) to `#RRGGBB`.
         * Anything else falls back to white, WeChat's default page colour.
         */
        fun normalizeBackground(raw: String?): String {
            val text = raw?.trim().orEmpty()
            if (!text.startsWith("#")) return "#FFFFFF"
            val hex = text.substring(1)
            val valid = hex.length == 3 || hex.length == 6
            if (!valid || !hex.all { it.isDigit() || it in 'a'..'f' || it in 'A'..'F' }) {
                return "#FFFFFF"
            }
            return "#" + hex.uppercase()
        }

        /**
         * Cheap runtime-type probe for the launcher: true only for the official
         * tier. `qchat-view-bundle` packages return false and stay on the old
         * host.
         */
        fun detects(rootDir: File): Boolean {
            val manifest = File(rootDir, MANIFEST)
            if (!manifest.isFile) return false
            return try {
                JSONObject(manifest.readText()).optString("format") == FORMAT
            } catch (_: Exception) {
                false
            }
        }

        fun read(rootDir: File, appId: String, version: String): WechatBundle {
            val manifestFile = File(rootDir, MANIFEST)
            if (!manifestFile.isFile) {
                throw WechatBundleException(
                    "bundle-manifest-missing",
                    "manifest.json is missing from $rootDir",
                )
            }
            val json = try {
                JSONObject(manifestFile.readText())
            } catch (error: Exception) {
                throw WechatBundleException(
                    "bundle-manifest-invalid",
                    "manifest.json is not valid JSON: ${error.message}",
                )
            }
            if (json.optString("format") != FORMAT) {
                throw WechatBundleException(
                    "bundle-runtime-type",
                    "manifest.json is not a $FORMAT package",
                )
            }
            if (json.optInt("formatVersion", -1) != FORMAT_VERSION) {
                throw WechatBundleException(
                    "bundle-format-version",
                    "unsupported bundle format version ${json.optInt("formatVersion", -1)}",
                )
            }

            val pagesArray = json.optJSONArray("pages") ?: JSONArray()
            val pages = ArrayList<String>(pagesArray.length())
            for (index in 0 until pagesArray.length()) {
                val route = pagesArray.optString(index)
                if (!isRoute(route)) {
                    throw WechatBundleException("bundle-route", "illegal page route \"$route\"")
                }
                pages.add(route)
            }
            if (pages.isEmpty()) {
                throw WechatBundleException("bundle-route", "bundle declares no pages")
            }

            val entry = json.optString("entryPage").ifEmpty { pages.first() }
            if (!pages.contains(entry)) {
                throw WechatBundleException(
                    "bundle-entry",
                    "entryPage \"$entry\" is not one of the bundle pages",
                )
            }

            val componentsArray = json.optJSONArray("components") ?: JSONArray()
            val components = ArrayList<String>(componentsArray.length())
            for (index in 0 until componentsArray.length()) {
                val component = componentsArray.optString(index)
                if (component.isNotEmpty()) components.add(component)
            }

            val appConfig = File(rootDir, APP_CONFIG)
            val appConfigJson = if (appConfig.isFile) {
                try {
                    JSONObject(appConfig.readText())
                } catch (_: Exception) {
                    null
                }
            } else {
                null
            }
            val window = appConfigJson?.optJSONObject("window") ?: JSONObject()
                .put("navigationBarTitleText", "Mini Program")
                .put("navigationStyle", "default")
            val tabBar = appConfigJson?.optJSONObject("tabBar")

            val bundle = WechatBundle(
                rootDir,
                appId,
                version,
                entry,
                pages,
                components,
                window,
                tabBar,
                appConfigJson?.optJSONObject("usingComponents"),
            )
            bundle.requireFile(APP_SERVICE)
            bundle.requireFile(WXML)
            return bundle
        }

        private fun isRoute(route: String): Boolean {
            if (route.isBlank() || route.startsWith("/") || route.contains('\\')) return false
            return route.split('/').none { it.isEmpty() || it == "." || it == ".." }
        }
    }
}
