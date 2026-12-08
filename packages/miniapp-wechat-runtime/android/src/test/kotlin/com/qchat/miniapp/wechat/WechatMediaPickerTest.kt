package com.qchat.miniapp.wechat

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The parameter contract between the WeChat base library and the Android
 * picker.
 *
 * The service SDK normalises a few defaults itself (`chooseMedia` count,
 * `chooseMessageFile` type) but every value still reaches [WechatMediaPicker]
 * as JSON. These checks pin the defaults, the clamps WeChat documents and the
 * `sourceType`/`mediaType` parsing, because a wrong mode opens the wrong picker
 * and a wrong count silently drops files.
 */
class WechatMediaPickerTest {
    @Test
    fun `chooseImage defaults to both sources and nine files`() {
        val request = WechatMediaPicker.fromArgs("chooseImage", JSONObject())
            ?: error("chooseImage is supported")
        assertEquals(WechatMediaPicker.Mode.IMAGE, request.mode)
        assertEquals(9, request.count)
        assertTrue(request.album)
        assertTrue(request.camera)
    }

    @Test
    fun `chooseImage clamps the count to nine`() {
        assertEquals(
            9,
            WechatMediaPicker.fromArgs("chooseImage", JSONObject().put("count", 20))?.count,
        )
        assertEquals(
            9,
            WechatMediaPicker.fromArgs("chooseImage", JSONObject().put("count", 0))?.count,
        )
        assertEquals(
            3,
            WechatMediaPicker.fromArgs("chooseImage", JSONObject().put("count", 3))?.count,
        )
    }

    @Test
    fun `sourceType selects a single source`() {
        val cameraOnly = WechatMediaPicker.fromArgs(
            "chooseImage",
            JSONObject().put("sourceType", org.json.JSONArray().put("camera")),
        ) ?: error("chooseImage is supported")
        assertFalse(cameraOnly.album)
        assertTrue(cameraOnly.camera)

        // WeChat documents an array, but a bare string reaches the bridge too.
        val albumOnly = WechatMediaPicker.fromArgs(
            "chooseImage",
            JSONObject().put("sourceType", "album"),
        ) ?: error("chooseImage is supported")
        assertTrue(albumOnly.album)
        assertFalse(albumOnly.camera)
    }

    @Test
    fun `chooseMedia derives the mode from mediaType`() {
        val image = WechatMediaPicker.fromArgs(
            "chooseMedia",
            JSONObject().put("mediaType", org.json.JSONArray().put("image")).put("count", 4),
        ) ?: error("chooseMedia is supported")
        assertEquals(WechatMediaPicker.Mode.IMAGE, image.mode)
        assertEquals(4, image.count)

        val video = WechatMediaPicker.fromArgs(
            "chooseMedia",
            JSONObject().put("mediaType", org.json.JSONArray().put("video")),
        ) ?: error("chooseMedia is supported")
        assertEquals(WechatMediaPicker.Mode.VIDEO, video.mode)
        assertEquals(1, video.count)

        // `mix` is one of the documented values and allows both kinds.
        val mix = WechatMediaPicker.fromArgs(
            "chooseMedia",
            JSONObject().put("mediaType", org.json.JSONArray().put("mix")),
        ) ?: error("chooseMedia is supported")
        assertEquals(WechatMediaPicker.Mode.MIX, mix.mode)
        assertEquals(1, mix.count)
    }

    @Test
    fun `chooseVideo is always one file with the requested duration`() {
        val request = WechatMediaPicker.fromArgs(
            "chooseVideo",
            JSONObject().put("count", 9).put("maxDuration", 30),
        ) ?: error("chooseVideo is supported")
        assertEquals(WechatMediaPicker.Mode.VIDEO, request.mode)
        assertEquals(1, request.count)
        assertEquals(30, request.maxDuration)
    }

    @Test
    fun `chooseMessageFile keeps the type and extensions`() {
        val request = WechatMediaPicker.fromArgs(
            "chooseMessageFile",
            JSONObject()
                .put("count", 500)
                .put("type", "file")
                .put("extension", org.json.JSONArray().put(".pdf").put(".docx")),
        ) ?: error("chooseMessageFile is supported")
        assertEquals(WechatMediaPicker.Mode.FILE, request.mode)
        assertEquals(100, request.count)
        assertEquals("file", request.fileType)
        assertEquals(listOf(".pdf", ".docx"), request.extensions)
        assertTrue(request.album)
        assertFalse(request.camera)
    }

    @Test
    fun `chooseMessageFile defaults match WeChat`() {
        val request = WechatMediaPicker.fromArgs("chooseMessageFile", JSONObject())
            ?: error("chooseMessageFile is supported")
        assertEquals("all", request.fileType)
        assertEquals(100, request.count)
        assertTrue(request.extensions.isEmpty())
    }

    @Test
    fun `unknown APIs are absent`() {
        assertNull(WechatMediaPicker.fromArgs("getSystemInfo", JSONObject()))
    }

    @Test
    fun `results carry the errMsg the base library routes on`() {
        assertEquals(
            "chooseImage:fail cancel",
            WechatMediaPicker.cancel("chooseImage").getString("errMsg"),
        )
        assertEquals(
            "chooseMedia:fail no picker",
            WechatMediaPicker.failure("chooseMedia", "no picker").getString("errMsg"),
        )
    }
}
