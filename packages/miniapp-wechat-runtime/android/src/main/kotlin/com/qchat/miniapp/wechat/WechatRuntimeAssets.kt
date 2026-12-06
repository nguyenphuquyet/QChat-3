package com.qchat.miniapp.wechat

import android.content.Context
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.net.URLDecoder

/** Names and locations of the vendored runtime inside Android assets. */
internal object WechatRuntimeFiles {
    const val VERSION = WechatRuntimeManifest.VERSION
    const val ASSET_ROOT = "qchat-wechat-runtime/$VERSION"

    const val SERVICE = "WAService.js"
    const val WEBVIEW = "WAWebview.js"
    const val VERSION_FILE = "WAVersion.json"
    const val MANIFEST = "runtime-manifest.json"

    val required = listOf(SERVICE, WEBVIEW, VERSION_FILE, MANIFEST)
}

/**
 * Everything the host serves to its two WebViews.
 *
 * All documents and scripts come from one https origin through
 * [WebViewAssetLoader]; no `file://` URL is ever loaded and no loopback server is
 * started. The runtime and the installed bundle live under separate prefixes so a
 * bundle path can never reach `WAService.js`.
 */
internal class WechatRuntimeAssets(private val context: Context) {
    fun open(name: String): InputStream? {
        if (name !in WechatRuntimeFiles.required) return null
        return try {
            context.assets.open("${WechatRuntimeFiles.ASSET_ROOT}/$name")
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Verify the vendored runtime against `runtime-manifest.json`.
     *
     * The result is surfaced to the caller instead of crashing the process: the
     * host refuses to boot a mismatched runtime, but the reason is a code the
     * Flutter layer can report.
     */
    fun verify(): WechatRuntimeManifest.Verification {
        val text = try {
            open(WechatRuntimeFiles.MANIFEST)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }
        } catch (_: Exception) {
            null
        } ?: return WechatRuntimeManifest.Verification.failure(
            "runtime-manifest-missing",
            "runtime-manifest.json is missing from the packaged assets",
        )
        val manifest = WechatRuntimeManifest.read(text)
            ?: return WechatRuntimeManifest.Verification.failure(
                "runtime-manifest-invalid",
                "runtime-manifest.json is malformed",
            )
        if (manifest.version != WechatRuntimeFiles.VERSION) {
            return WechatRuntimeManifest.Verification.failure(
                "runtime-version",
                "runtime manifest is ${manifest.version}, expected ${WechatRuntimeFiles.VERSION}",
            )
        }
        return WechatRuntimeManifest.verify(manifest) { open(it) }
    }

    companion object {
        const val SCHEME = "https"
        const val DOMAIN = "appassets.androidplatform.net"

        const val RUNTIME_PREFIX = "/wechat-runtime/"
        const val APP_PREFIX = "/wechat-app/"
        const val HOST_PREFIX = "/wechat-host/"

        fun runtimeUrl(name: String): String =
            "$SCHEME://$DOMAIN$RUNTIME_PREFIX$name"

        fun appUrl(appId: String, version: String, relative: String): String =
            "$SCHEME://$DOMAIN$APP_PREFIX$appId/$version/$relative"

        fun hostUrl(page: String): String = "$SCHEME://$DOMAIN$HOST_PREFIX$page"
    }
}

/** Serves the four vendored runtime files; anything else is a 404. */
internal class WechatRuntimePathHandler(
    private val assets: WechatRuntimeAssets,
) : WebViewAssetLoader.PathHandler {
    override fun handle(path: String): WebResourceResponse? {
        val name = path.removePrefix("/")
        val stream = assets.open(name) ?: return notFound()
        return WebResourceResponse(mimeType(name), "utf-8", stream)
    }
}

/**
 * Serves the installed bundle, rooted at one version directory.
 *
 * `versionPrefix` is compared literally after the loader has stripped
 * `/wechat-app/`; a caller cannot walk out of the root because the remaining path
 * is decoded, rejected on `.`/`..`/backslash/colon, and canonicalised under the
 * root before it is read.
 */
internal class WechatBundlePathHandler(
    private val rootDir: File,
    private val versionPrefix: String?,
) : WebViewAssetLoader.PathHandler {
    override fun handle(path: String): WebResourceResponse? {
        val relative = relativeToVersion(path) ?: return notFound()
        val file = resolve(relative) ?: return notFound()
        val stream = try {
            FileInputStream(file)
        } catch (_: Exception) {
            return notFound()
        }
        return WebResourceResponse(mimeType(relative), "utf-8", stream)
    }

    private fun relativeToVersion(path: String): String? {
        val clean = path.removePrefix("/")
        if (versionPrefix == null) return relativePath(clean)
        if (!clean.startsWith(versionPrefix)) return null
        return relativePath(clean.substring(versionPrefix.length))
    }

    private fun relativePath(path: String): String? {
        if (path.isEmpty()) return null
        val decoded = try {
            // Keep a literal '+' intact; URLDecoder would turn it into a space.
            URLDecoder.decode(path.replace("+", "%2B"), Charsets.UTF_8.name())
        } catch (_: IllegalArgumentException) {
            return null
        }
        if (decoded.isEmpty() || decoded.startsWith("/") || decoded.contains('\\')) return null
        if (decoded.contains('\u0000') || decoded.contains(':')) return null
        val segments = decoded.split('/')
        if (segments.any { it.isEmpty() || it == "." || it == ".." }) return null
        if (!isBundleAsset(decoded)) return null
        return decoded
    }

    private fun resolve(relative: String): File? {
        val root = try {
            rootDir.canonicalFile
        } catch (_: Exception) {
            return null
        }
        val candidate = try {
            File(root, relative).canonicalFile
        } catch (_: Exception) {
            return null
        }
        val rootPath = root.path
        if (candidate.path != rootPath && !candidate.path.startsWith(rootPath + File.separator)) {
            return null
        }
        return candidate.takeIf { it.isFile }
    }

    private fun isBundleAsset(relative: String): Boolean {
        val name = relative.substringAfterLast('/')
        if (name.isEmpty() || name.startsWith(".")) return false
        val extension = name.substringAfterLast('.', "").lowercase()
        return extension in BUNDLE_EXTENSIONS
    }

    private companion object {
        // The bundle is compiled JS/JSON plus the package's drawable/media files.
        // Source `.wxml`/`.wxss` are never served, even if a package still has them.
        val BUNDLE_EXTENSIONS = setOf(
            "js", "json",
            "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico",
            "woff", "woff2", "ttf", "otf",
            "mp3", "wav", "m4a", "aac", "ogg",
            "mp4", "webm", "mov",
        )
    }
}

/** Serves the host-owned HTML shells (`service.html`, `view.html`). */
internal class WechatHostPageHandler(
    private val provider: (String) -> String?,
) : WebViewAssetLoader.PathHandler {
    override fun handle(path: String): WebResourceResponse? {
        val html = provider(path.removePrefix("/")) ?: return notFound()
        return WebResourceResponse(
            "text/html",
            "utf-8",
            html.byteInputStream(Charsets.UTF_8),
        )
    }
}

private fun mimeType(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
    "html" -> "text/html"
    "js" -> "text/javascript"
    "css" -> "text/css"
    "json" -> "application/json"
    "png" -> "image/png"
    "jpg", "jpeg" -> "image/jpeg"
    "gif" -> "image/gif"
    "webp" -> "image/webp"
    "svg" -> "image/svg+xml"
    "bmp" -> "image/bmp"
    "ico" -> "image/x-icon"
    "woff" -> "font/woff"
    "woff2" -> "font/woff2"
    "ttf" -> "font/ttf"
    "otf" -> "font/otf"
    "mp3" -> "audio/mpeg"
    "wav" -> "audio/wav"
    "m4a" -> "audio/mp4"
    "aac" -> "audio/aac"
    "ogg" -> "audio/ogg"
    "mp4" -> "video/mp4"
    "webm" -> "video/webm"
    "mov" -> "video/quicktime"
    else -> "application/octet-stream"
}

private fun notFound(): WebResourceResponse = WebResourceResponse(
    "text/plain",
    "utf-8",
    404,
    "Not Found",
    mapOf("Cache-Control" to "no-store"),
    ByteArrayInputStream(ByteArray(0)),
)
