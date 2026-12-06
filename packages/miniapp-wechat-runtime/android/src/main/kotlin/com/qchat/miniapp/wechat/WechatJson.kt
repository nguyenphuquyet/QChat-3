package com.qchat.miniapp.wechat

import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

/**
 * Small JSON helpers shared by the native bridge and the HTML shells.
 *
 * Values cross the `@JavascriptInterface` boundary as strings because an
 * interface method cannot return arbitrary JavaScript objects. Keeping the
 * encode/decode rules in one place makes both directions behave like the Node
 * host in `src/service-host.ts`.
 */
internal object WechatJson {
    private const val MAX_WEBVIEW_IDS = 64

    /** Parse a JSON value (object, array, primitive) or return null. */
    fun parseValue(text: String?): Any? {
        if (text.isNullOrEmpty() || text == "null") return null
        return try {
            JSONTokener(text).nextValue()
        } catch (_: Exception) {
            null
        }
    }

    fun parseObject(text: String?): JSONObject? = parseValue(text) as? JSONObject

    /**
     * Normalise the `webviewIds` argument. WeChat passes a number or an array;
     * id 0 is dropped by the service, so it is dropped here too.
     */
    fun parseIds(value: Any?): List<Int> {
        val out = LinkedHashSet<Int>()
        when (value) {
            is Number -> {
                val id = value.toInt()
                if (id >= 1) out.add(id)
            }
            is JSONArray -> {
                for (index in 0 until value.length()) {
                    val id = value.optInt(index, 0)
                    if (id >= 1) out.add(id)
                }
            }
            is String -> return parseIds(parseValue(value))
        }
        return out.take(MAX_WEBVIEW_IDS)
    }

    /** Serialise a value for direct embedding in a JavaScript expression. */
    fun scriptJson(value: Any?): String {
        val raw = when {
            value == null || value === JSONObject.NULL -> "null"
            value is JSONObject || value is JSONArray -> value.toString()
            value is String -> JSONObject.quote(value)
            value is Number || value is Boolean -> value.toString()
            else -> JSONObject.quote(value.toString())
        }
        // A `</script>` inside a string must not close the host page's script tag.
        return raw.replace("<", "\\u003c")
    }

    /** Quote a string for a JavaScript expression. */
    fun quote(value: String): String = JSONObject.quote(value).replace("<", "\\u003c")
}
