package com.qchat.miniapp.wechat

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Per-app `wx.setStorage*` storage.
 *
 * Values are stored as `{ "data": ..., "dataType": ... }` JSON so an object or
 * array survives a round trip unchanged, matching the Node host in
 * `src/service-host.ts`. The prefs file is scoped by app id, so two Mini Apps
 * never share keys.
 */
internal class WechatStorage(context: Context, appId: String) {
    private val prefs = context.applicationContext.getSharedPreferences(
        "qchat-wechat-storage-" + safeName(appId),
        Context.MODE_PRIVATE,
    )

    fun set(api: String, key: String, data: Any?, dataType: String?): JSONObject {
        val wrapper = JSONObject()
        wrapper.put("data", data ?: JSONObject.NULL)
        if (dataType != null) wrapper.put("dataType", dataType)
        prefs.edit().putString(key, wrapper.toString()).apply()
        return JSONObject().put("errMsg", "$api:ok")
    }

    fun get(api: String, key: String): JSONObject {
        val raw = prefs.getString(key, null)
            ?: return JSONObject().put("errMsg", "$api:fail data not found")
        val wrapper = try {
            JSONObject(raw)
        } catch (_: Exception) {
            return JSONObject().put("errMsg", "$api:fail data not found")
        }
        val result = JSONObject().put("errMsg", "$api:ok")
        result.put("data", wrapper.opt("data") ?: JSONObject.NULL)
        if (wrapper.has("dataType")) result.put("dataType", wrapper.opt("dataType"))
        return result
    }

    fun remove(api: String, key: String): JSONObject {
        prefs.edit().remove(key).apply()
        return JSONObject().put("errMsg", "$api:ok")
    }

    fun clear(api: String): JSONObject {
        prefs.edit().clear().apply()
        return JSONObject().put("errMsg", "$api:ok")
    }

    fun info(): JSONObject {
        val all = prefs.all
        val keys = all.keys.filter { all[it] is String }
        var size = 0L
        for (key in keys) {
            size += key.toByteArray(Charsets.UTF_8).size
            size += (all[key] as String).toByteArray(Charsets.UTF_8).size
        }
        return JSONObject()
            .put("errMsg", "getStorageInfo:ok")
            .put("keys", JSONArray(keys))
            .put("currentSize", size)
            .put("limitSize", 10240)
    }

    private fun safeName(value: String): String =
        value.replace(Regex("[^A-Za-z0-9._-]"), "_").take(96)
}
