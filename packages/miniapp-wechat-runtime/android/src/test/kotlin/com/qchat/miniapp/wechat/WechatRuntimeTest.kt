package com.qchat.miniapp.wechat

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File
import java.nio.file.Files
import java.security.MessageDigest

/**
 * Pure JVM checks for the pieces that do not need a WebView.
 *
 * These are the contracts the on-device host relies on: the runtime-type probe
 * must not confuse the official tier with the existing `qchat-view-bundle`, and
 * the vendored runtime must verify byte-for-byte.
 */
class WechatRuntimeTest {
    @Test
    fun `detects only the official runtime manifest`() {
        val root = Files.createTempDirectory("wechat-bundle").toFile()
        try {
            File(root, "manifest.json").writeText(
                """{"format":"qchat-view-bundle","formatVersion":1}""",
            )
            assertFalse(WechatBundle.detects(root))

            File(root, "manifest.json").writeText(
                """{"format":"qchat-miniapp-bundle","formatVersion":1,"pages":["pages/index/index"]}""",
            )
            assertTrue(WechatBundle.detects(root))
        } finally {
            root.deleteRecursively()
        }
    }

    @Test
    fun `reads the bundle and keeps the entry page`() {
        val root = Files.createTempDirectory("wechat-bundle").toFile()
        try {
            File(root, "manifest.json").writeText(
                """
                {
                  "format": "qchat-miniapp-bundle",
                  "formatVersion": 1,
                  "entryPage": "pages/second/second",
                  "pages": ["pages/index/index", "pages/second/second"],
                  "components": ["components/card/card"]
                }
                """.trimIndent(),
            )
            File(root, "app-config.json").writeText(
                """
                {
                  "window": {"navigationBarTitleText": "Hello"},
                  "tabBar": {"custom": true, "list": [{"pagePath": "pages/index/index.html"}]}
                }
                """.trimIndent(),
            )
            File(root, "app-service.js").writeText("/* service */")
            File(root, "app.wxml.js").writeText("/* wxml */")
            File(root, "pages/index").mkdirs()
            File(root, "pages/index/index.json").writeText(
                """{"usingComponents":{"card":"/components/card/card"}}""",
            )

            val bundle = WechatBundle.read(root, "com.example.hello", "1.0.0")
            assertEquals("pages/second/second", bundle.entryPage)
            assertEquals(2, bundle.pages.size)
            assertEquals("Hello", bundle.title())
            assertEquals("webview", bundle.wxConfig().optString("renderer"))
            assertTrue(bundle.wxConfig().optBoolean("clientDebug"))
            assertTrue(bundle.wxConfig().optBoolean("wmpfDirectInvokeJs"))

            // `tabBar` has to reach the view runtime or the custom tab bar is
            // never mounted, and the real page JSON carries `usingComponents`.
            assertTrue(bundle.tabBar?.optBoolean("custom") == true)
            assertNotNull(bundle.wxConfig().optJSONObject("tabBar"))
            assertEquals(
                "/components/card/card",
                bundle.appCodeJson("pages/index/index")
                    ?.optJSONObject("usingComponents")
                    ?.optString("card"),
            )
            // The compiler emits one combined `app.wxml.js` and no per-route
            // `.wxml` files, so the host cannot use file existence to decide
            // what to register. It has to publish the `$gwx` render functions
            // and the real JSON; gating on the missing file emptied
            // `usingComponents` and dropped every custom component.
            assertFalse(File(root, "pages/index/index.wxml").exists())
            val registration = WechatViewHost.registrationScript(bundle)
            // Quote through the same helper the host uses: `JSONObject.quote`
            // escapes `/` as `\/`, which is the same string literal to
            // JavaScript.
            val wxmlKey = "pages/index/index.wxml"
            assertTrue(
                registration,
                registration.contains("\$gwx(${WechatJson.quote("./$wxmlKey")})"),
            )
            assertTrue(
                registration,
                registration.contains("__wxAppCode__[${WechatJson.quote(wxmlKey)}]"),
            )
            assertTrue(
                registration,
                registration.contains(
                    "__wxAppCode__[${WechatJson.quote("components/card/card.wxml")}]",
                ),
            )
            assertTrue(
                registration,
                registration.contains(
                    "__wxAppCode__[${WechatJson.quote("pages/index/index.json")}]=",
                ),
            )
            assertTrue(
                registration,
                registration.contains(WechatJson.quote("/components/card/card")),
            )
        } finally {
            root.deleteRecursively()
        }
    }

    @Test
    fun `refuses the other runtime format`() {
        val root = Files.createTempDirectory("wechat-bundle").toFile()
        try {
            File(root, "manifest.json").writeText(
                """{"format":"qchat-view-bundle","formatVersion":1,"pages":["pages/index/index"]}""",
            )
            File(root, "app-service.js").writeText("/* service */")
            File(root, "app.wxml.js").writeText("/* wxml */")
            try {
                WechatBundle.read(root, "com.example.hello", "1.0.0")
                fail("a view bundle must not boot the official runtime")
            } catch (error: WechatBundleException) {
                assertEquals("bundle-runtime-type", error.code)
            }
        } finally {
            root.deleteRecursively()
        }
    }

    @Test
    fun `verifies a runtime manifest by size and sha256`() {
        val bytes = "hello".toByteArray()
        val sha = MessageDigest.getInstance("SHA-256")
            .digest(bytes)
            .joinToString("") { "%02x".format(it) }
        val manifest = WechatRuntimeManifest.read(
            """
            {
              "format": "qchat-wechat-runtime",
              "version": "2.25.3",
              "files": [
                {"name":"WAService.js","role":"service","bytes":${bytes.size},"sha256":"$sha"}
              ]
            }
            """.trimIndent(),
        )
        assertNotNull(manifest)

        val ok = WechatRuntimeManifest.verify(manifest!!) { name ->
            if (name == "WAService.js") ByteArrayInputStream(bytes) else null
        }
        assertTrue(ok.ok)

        val sizeMismatch = WechatRuntimeManifest.verify(manifest) {
            ByteArrayInputStream("hi".toByteArray())
        }
        assertFalse(sizeMismatch.ok)
        assertEquals("runtime-file-size", sizeMismatch.code)

        val digestMismatch = WechatRuntimeManifest.verify(manifest) {
            ByteArrayInputStream("HELLO".toByteArray())
        }
        assertFalse(digestMismatch.ok)
        assertEquals("runtime-file-sha256", digestMismatch.code)
    }

    @Test
    fun `stamps the source webview id on a view sync`() {
        // `WAWebview.js` publishes `{enableNTrans:false}` with no id because
        // native transport is off. WAService registers a message-channel client
        // from this payload and only then flushes the publishes it queued for
        // that webview, so the host has to stamp the source id. Without it a
        // page created after launch (`switchTab`, `navigateTo`, `redirectTo`,
        // `reLaunch`) receives nothing and stays blank.
        val sync = WechatRuntimeBridge.syncPayload(
            org.json.JSONObject().put("enableNTrans", false),
            2,
        )
        assertEquals(2, sync.getInt("id"))
        assertFalse(sync.getBoolean("enableNTrans"))

        // An explicit client id wins, and a non-object payload still carries
        // the source id.
        assertEquals(
            7,
            WechatRuntimeBridge.syncPayload(org.json.JSONObject().put("id", 7), 2)
                .getInt("id"),
        )
        assertEquals(4, WechatRuntimeBridge.syncPayload(null, 4).getInt("id"))
    }

    @Test
    fun `bundle lookups miss with null so the host page keeps its turn`() {
        val root = Files.createTempDirectory("wechat-bundle").toFile()
        try {
            File(root, "images").mkdirs()
            File(root, "images/tab-home.svg").writeText("<svg/>")
            val rootHandler = WechatBundlePathHandler(root, null)

            // The view host asks this handler for the bundle root *before* the
            // prefix handlers. A 404 on a miss shadowed `/wechat-host/view.html`
            // and `/wechat-runtime/WAWebview.js`, so the Android WebView showed
            // "Webpage not available" / ERR_HTTP_RESPONSE_CODE_FAILURE instead
            // of the Mini App. A miss must be null; the caller 404s at the end.
            assertNull(rootHandler.handle("wechat-host/view.html"))
            assertNull(rootHandler.handle("wechat-runtime/WAWebview.js"))
            assertNull(rootHandler.handle("images/missing.png"))
            assertNull(rootHandler.handle("images/../outside.png"))
            assertEquals(
                File(root, "images/tab-home.svg").canonicalFile,
                rootHandler.fileFor("images/tab-home.svg"),
            )

            // The versioned registration keeps the same contract: the prefix is
            // compared literally and a miss is null, never a 404.
            val versioned = WechatBundlePathHandler(root, "com.example.hello/1.0.0/")
            assertNull(versioned.handle("com.example.other/1.0.0/images/tab-home.svg"))
            assertNull(versioned.handle("com.example.hello/1.0.0/images/missing.png"))
            assertNull(versioned.handle("com.example.hello/1.0.0/images/../outside.png"))
        } finally {
            root.deleteRecursively()
        }
    }

    @Test
    fun `normalises the window page background`() {
        // `window.backgroundColor` is what WeChat paints behind a page before
        // its WXSS runs; the host used to leave the WebView white instead.
        assertEquals("#FFF5F9", WechatBundle.normalizeBackground("#fff5f9"))
        assertEquals("#ABC", WechatBundle.normalizeBackground("#abc"))
        assertEquals("#FFFFFF", WechatBundle.normalizeBackground("  #FFFFFF  "))
        assertEquals("#FFFFFF", WechatBundle.normalizeBackground("red"))
        assertEquals("#FFFFFF", WechatBundle.normalizeBackground("#ff"))
        assertEquals("#FFFFFF", WechatBundle.normalizeBackground("#GGGGGG"))
        assertEquals("#FFFFFF", WechatBundle.normalizeBackground(null))
    }

    @Test
    fun `finds the tab routes from the tab bar`() {
        // Only these pages are kept alive by `switchTab`; every other route
        // loads a new document.
        val tabBar = JSONObject().put(
            "list",
            JSONArray()
                .put(JSONObject().put("pagePath", "pages/home/index"))
                .put(JSONObject().put("pagePath", "/pages/category/index.html"))
                .put(JSONObject().put("pagePath", "")),
        )
        assertEquals(
            setOf("pages/home/index", "pages/category/index"),
            WechatBundle.tabRoutes(tabBar),
        )
        assertEquals(emptySet<String>(), WechatBundle.tabRoutes(null))
    }

    @Test
    fun `recognises the page-data events that can paint a frame`() {
        assertTrue(WechatViewHost.isPaintTrigger("appDataChange"))
        assertTrue(WechatViewHost.isPaintTrigger("custom_event_vdSyncBatch"))
        assertTrue(WechatViewHost.isPaintTrigger("vdSync"))
        assertFalse(WechatViewHost.isPaintTrigger("jsbridge:ACK"))
        assertFalse(WechatViewHost.isPaintTrigger("onAppRoute"))
    }

    @Test
    fun `normalises webview ids and drops zero`() {
        assertEquals(listOf(3, 4), WechatJson.parseIds(JSONArray().put(3).put(0).put(4)))
        assertEquals(listOf(7), WechatJson.parseIds(7))
        assertEquals(emptyList<Int>(), WechatJson.parseIds(0))
        assertEquals(listOf(2), WechatJson.parseIds("[2]"))
    }
}
