package com.qchat.miniapp.wechat

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Locale

/**
 * The parameter contract between the WeChat base library and the Android
 * `chooseLocation` picker.
 *
 * WeChat treats `latitude` and `longitude` as one optional pair; a partial pair
 * must not centre the map on half a coordinate. The result must carry the exact
 * keys the base library reads (`name`, `address`, `latitude`, `longitude`), and
 * the failure/cancel shapes must match the media pickers so the same routing
 * applies.
 */
class WechatLocationPickerTest {
    @Test
    fun `coordinates are optional and strings are accepted`() {
        val empty = WechatLocationPicker.fromArgs("chooseLocation", JSONObject()) {}
        assertNull(empty.latitude)
        assertNull(empty.longitude)

        val numbers = WechatLocationPicker.fromArgs(
            "chooseLocation",
            JSONObject().put("latitude", 21.0278).put("longitude", 105.8342),
        ) {}
        assertEquals(21.0278, numbers.latitude!!, 1e-9)
        assertEquals(105.8342, numbers.longitude!!, 1e-9)

        // The base library passes the page's numbers through, but a string pair
        // is common in the wild and WeChat accepts it.
        val strings = WechatLocationPicker.fromArgs(
            "chooseLocation",
            JSONObject().put("latitude", "21.0278").put("longitude", "105.8342"),
        ) {}
        assertEquals(21.0278, strings.latitude!!, 1e-9)
        assertEquals(105.8342, strings.longitude!!, 1e-9)
    }

    @Test
    fun `a half pair is ignored`() {
        val latitudeOnly = WechatLocationPicker.fromArgs(
            "chooseLocation",
            JSONObject().put("latitude", 21.0278),
        ) {}
        assertNull(latitudeOnly.latitude)
        assertNull(latitudeOnly.longitude)

        val longitudeOnly = WechatLocationPicker.fromArgs(
            "chooseLocation",
            JSONObject().put("longitude", 105.8342),
        ) {}
        assertNull(longitudeOnly.latitude)
        assertNull(longitudeOnly.longitude)
    }

    @Test
    fun `zero is a real coordinate`() {
        val request = WechatLocationPicker.fromArgs(
            "chooseLocation",
            JSONObject().put("latitude", 0).put("longitude", 0),
        ) {}
        assertEquals(0.0, request.latitude!!, 0.0)
        assertEquals(0.0, request.longitude!!, 0.0)
    }

    @Test
    fun `answers use WeChat's chooseLocation shape`() {
        val ok = WechatLocationPicker.success(21.0278, 105.8342, "Hoan Kiem", "Ha Noi")
        assertEquals("chooseLocation:ok", ok.getString("errMsg"))
        assertEquals("Hoan Kiem", ok.getString("name"))
        assertEquals("Ha Noi", ok.getString("address"))
        assertEquals(21.0278, ok.getDouble("latitude"), 1e-9)
        assertEquals(105.8342, ok.getDouble("longitude"), 1e-9)

        assertEquals(
            "chooseLocation:fail cancel",
            WechatLocationPicker.cancel("chooseLocation").getString("errMsg"),
        )
        assertEquals(
            "chooseLocation:fail no map",
            WechatLocationPicker.failure("chooseLocation", "no map").getString("errMsg"),
        )
    }

    @Test
    fun `auto locate only when the caller passed no coordinates`() {
        val empty = WechatLocationPicker.fromArgs(
            "chooseLocation",
            JSONObject(),
            locate = {},
            autoLocate = true,
        )
        assertEquals(true, empty.autoLocate)

        val withCoordinates = WechatLocationPicker.fromArgs(
            "chooseLocation",
            JSONObject().put("latitude", 21.0278).put("longitude", 105.8342),
            locate = {},
            autoLocate = true,
        )
        assertEquals(false, withCoordinates.autoLocate)

        val denied = WechatLocationPicker.fromArgs("chooseLocation", JSONObject()) {}
        assertEquals(false, denied.autoLocate)
    }

    @Test
    fun `labels follow the system language`() {
        assertEquals(
            "Chọn vị trí",
            WechatLocationPicker.labels(Locale.forLanguageTag("vi-VN")).getString("title"),
        )
        assertEquals(
            "选择位置",
            WechatLocationPicker.labels(Locale.forLanguageTag("zh-CN")).getString("title"),
        )
        assertEquals(
            "Choose location",
            WechatLocationPicker.labels(Locale.US).getString("title"),
        )
    }
}
