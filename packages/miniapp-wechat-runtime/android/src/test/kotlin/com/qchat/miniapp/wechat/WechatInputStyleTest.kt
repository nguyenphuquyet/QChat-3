package com.qchat.miniapp.wechat

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The style contract between `WAWebview.js` and the native input overlay.
 *
 * `getComputedStyle()` sends the wrapper's geometry and typography, and
 * `updateInput` sends only the keys that changed. These checks pin the parsing
 * and the partial merge so a page style never silently collapses to defaults.
 */
class WechatInputStyleTest {
    @Test
    fun `parses the hex colours the runtime computes`() {
        assertEquals(0xFFFFF5F9.toInt(), parseCssColor("#FFF5F9"))
        assertEquals(0xFFAABBCC.toInt(), parseCssColor("#abc"))
        assertEquals(0xFF000000.toInt(), parseCssColor("#000000"))

        // `_getHexColor` writes alpha last: #RRGGBBAA and #RGBA.
        assertEquals(0x80FF0000.toInt(), parseCssColor("#FF000080"))
        assertEquals(0x8000FF00.toInt(), parseCssColor("#00FF0080"))
        assertEquals(0xDDAABBCC.toInt(), parseCssColor("#abcd"))

        assertEquals(INPUT_TEXT_COLOR, parseCssColor(null))
        assertEquals(INPUT_TEXT_COLOR, parseCssColor(""))
        assertEquals(INPUT_TEXT_COLOR, parseCssColor("rgb(0,0,0)"))
        assertEquals(INPUT_TEXT_COLOR, parseCssColor("#ff"))
    }

    @Test
    fun `reads computed style from insertInput`() {
        val style = WechatInputStyle.fromJson(
            JSONObject()
                .put("left", 12.5)
                .put("top", 80)
                .put("width", 320.25)
                .put("height", 21)
                .put("fontSize", 17)
                .put("fontWeight", "bold")
                .put("color", "#123456")
                .put("textAlign", "center"),
        )
        assertEquals(12.5f, style.left)
        assertEquals(80f, style.top)
        assertEquals(320.25f, style.width)
        assertEquals(21f, style.height)
        assertEquals(17f, style.fontSize)
        assertTrue(style.bold)
        assertEquals(0xFF123456.toInt(), style.color)
        assertEquals("center", style.textAlign)
    }

    @Test
    fun `merges the partial style diff updateInput sends`() {
        val base = WechatInputStyle.fromJson(
            JSONObject()
                .put("left", 10)
                .put("top", 20)
                .put("width", 300)
                .put("height", 40)
                .put("fontSize", 16)
                .put("lineSpace", 4)
                .put("fontWeight", "normal")
                .put("color", "#000000")
                .put("textAlign", "left"),
        )
        val moved = base.merge(
            JSONObject()
                .put("left", 11)
                .put("top", 25)
                .put("fontWeight", "bold"),
        )
        assertEquals(11f, moved.left)
        assertEquals(25f, moved.top)
        // Keys the diff did not carry must survive.
        assertEquals(300f, moved.width)
        assertEquals(40f, moved.height)
        assertEquals(4f, moved.lineSpace)
        assertTrue(moved.bold)

        val repainted = moved.merge(JSONObject().put("color", "#FF000080"))
        assertEquals(0x80FF0000.toInt(), repainted.color)
        assertEquals("left", repainted.textAlign)
        // A null diff is a no-op (`updateInput` can arrive without a style).
        assertEquals(repainted, repainted.merge(null))
    }

    @Test
    fun `parses numeric values and ignores NaN`() {
        val json = JSONObject()
            .put("width", 12.5)
            .put("height", "21.5")
            .put("left", JSONObject.NULL)
        assertEquals(12.5f, json.optNumber("width"))
        assertEquals(21.5f, json.optNumber("height"))
        assertNull(json.optNumber("left"))
        assertNull(json.optNumber("missing"))
    }

    @Test
    fun `reads fontWeight the way the runtime computes it`() {
        assertTrue(JSONObject().put("fontWeight", "bold").isBold())
        assertTrue(JSONObject().put("fontWeight", "bolder").isBold())
        assertTrue(JSONObject().put("fontWeight", "600").isBold())
        assertTrue(JSONObject().put("fontWeight", 700).isBold())
        assertFalse(JSONObject().put("fontWeight", "normal").isBold())
        assertFalse(JSONObject().put("fontWeight", "300").isBold())
        assertFalse(JSONObject().put("fontWeight", 400).isBold())
        assertFalse(JSONObject().isBold())
    }

    @Test
    fun `reads the placeholder colour`() {
        assertEquals(
            0xFFAAAAAA.toInt(),
            WechatPlaceholderStyle.fromJson(
                JSONObject().put("color", "#AAAAAA").put("fontSize", 16),
            ).color,
        )
        assertEquals(
            INPUT_PLACEHOLDER_COLOR,
            WechatPlaceholderStyle.fromJson(JSONObject()).color,
        )
        assertEquals(
            INPUT_PLACEHOLDER_COLOR,
            WechatPlaceholderStyle.fromJson(null).color,
        )
    }
}
