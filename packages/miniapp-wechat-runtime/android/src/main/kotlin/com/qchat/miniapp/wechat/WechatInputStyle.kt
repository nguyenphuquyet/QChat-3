package com.qchat.miniapp.wechat

import org.json.JSONObject

/**
 * The slice of `getComputedStyle()` that the Android `<input>` / `<textarea>`
 * native overlay draws.
 *
 * `WAWebview.js` serialises the computed style of the DOM wrapper before every
 * `insertInput` / `showKeyboard` and, for layout changes, as a partial diff
 * (`updateInput`). The keys are the ones the `fs` / textarea components emit:
 * `left`, `top`, `width`, `height`, `fontSize`, `fontWeight`, `color` and
 * `textAlign` (textarea also sends `minHeight` / `maxHeight` and `lineSpace`).
 * Everything here is pure JVM, so it is unit-tested without a device.
 */
internal data class WechatInputStyle(
    val left: Float = 0f,
    val top: Float = 0f,
    val width: Float = 0f,
    val height: Float = 0f,
    val minHeight: Float = 0f,
    val maxHeight: Float = 0f,
    val fontSize: Float = 16f,
    val lineSpace: Float = 0f,
    val bold: Boolean = false,
    val color: Int = INPUT_TEXT_COLOR,
    val textAlign: String = "left",
) {
    /** Merge the partial style diff `updateInput` / `updateTextArea` sends. */
    fun merge(diff: JSONObject?): WechatInputStyle {
        if (diff == null) return this
        return WechatInputStyle(
            left = diff.optNumber("left") ?: left,
            top = diff.optNumber("top") ?: top,
            width = diff.optNumber("width") ?: width,
            height = diff.optNumber("height") ?: height,
            minHeight = diff.optNumber("minHeight") ?: minHeight,
            maxHeight = diff.optNumber("maxHeight") ?: maxHeight,
            fontSize = diff.optNumber("fontSize") ?: fontSize,
            lineSpace = diff.optNumber("lineSpace") ?: lineSpace,
            bold = if (diff.has("fontWeight")) diff.isBold() else bold,
            color = if (diff.has("color")) parseCssColor(diff.optString("color")) else color,
            textAlign = if (diff.has("textAlign")) diff.optString("textAlign") else textAlign,
        )
    }

    companion object {
        fun fromJson(json: JSONObject?): WechatInputStyle {
            if (json == null) return WechatInputStyle()
            return WechatInputStyle(
                left = json.optNumber("left") ?: 0f,
                top = json.optNumber("top") ?: 0f,
                width = json.optNumber("width") ?: 0f,
                height = json.optNumber("height") ?: 0f,
                minHeight = json.optNumber("minHeight") ?: 0f,
                maxHeight = json.optNumber("maxHeight") ?: 0f,
                fontSize = json.optNumber("fontSize") ?: 16f,
                lineSpace = json.optNumber("lineSpace") ?: 0f,
                bold = json.isBold(),
                color = parseCssColor(json.optString("color")),
                textAlign = json.optString("textAlign").ifEmpty { "left" },
            )
        }
    }
}

/** The placeholder colour from `getPlaceholderStyle()`. */
internal data class WechatPlaceholderStyle(
    val color: Int = INPUT_PLACEHOLDER_COLOR,
) {
    companion object {
        fun fromJson(json: JSONObject?): WechatPlaceholderStyle {
            if (json == null) return WechatPlaceholderStyle()
            val color = if (json.has("color")) {
                parseCssColor(json.optString("color"))
            } else {
                INPUT_PLACEHOLDER_COLOR
            }
            return WechatPlaceholderStyle(color)
        }
    }
}

/** Read a numeric CSS value, ignoring NaN and missing keys. */
internal fun JSONObject.optNumber(key: String): Float? {
    if (!has(key) || isNull(key)) return null
    val value = optDouble(key, Double.NaN)
    return if (value.isNaN()) null else value.toFloat()
}

/** WeChat's computed `fontWeight` is "normal"/"bold" or a numeric weight. */
internal fun JSONObject.isBold(): Boolean {
    if (!has("fontWeight")) return false
    val raw = opt("fontWeight")
    if (raw is Number) return raw.toDouble() >= 500.0
    val text = raw?.toString()?.trim()?.lowercase() ?: return false
    if (text == "bold" || text == "bolder") return true
    return text.toDoubleOrNull()?.let { it >= 500.0 } ?: false
}

/**
 * Parse the `#RGB` / `#RGBA` / `#RRGGBB` / `#RRGGBBAA` literals the runtime's
 * `_getHexColor` emits (alpha last) into an ARGB colour.
 */
internal fun parseCssColor(value: String?): Int {
    val hex = value?.trim() ?: return INPUT_TEXT_COLOR
    if (!hex.startsWith("#")) return INPUT_TEXT_COLOR
    val digits = hex.substring(1)
    fun part(offset: Int, length: Int): Int =
        digits.substring(offset, offset + length).toIntOrNull(16) ?: 0
    return when (digits.length) {
        3 -> {
            val r = part(0, 1) * 17
            val g = part(1, 1) * 17
            val b = part(2, 1) * 17
            (0xFF shl 24) or (r shl 16) or (g shl 8) or b
        }

        4 -> {
            val r = part(0, 1) * 17
            val g = part(1, 1) * 17
            val b = part(2, 1) * 17
            val a = part(3, 1) * 17
            (a shl 24) or (r shl 16) or (g shl 8) or b
        }

        6 -> (0xFF shl 24) or part(0, 6)

        8 -> {
            // #RRGGBBAA: the runtime writes the alpha channel last.
            val a = part(6, 2)
            (a shl 24) or part(0, 6)
        }

        else -> INPUT_TEXT_COLOR
    }
}

/** Opaque black: the default computed text colour. */
internal const val INPUT_TEXT_COLOR: Int = -0x1000000

/** `#888888`, the colour WeChat's placeholder class resolves to. */
internal const val INPUT_PLACEHOLDER_COLOR: Int = -0x777778
