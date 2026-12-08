package com.qchat.miniapp.wechat

import android.app.Activity
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * The async half of the media APIs.
 *
 * `chooseImage` / `chooseMedia` / `chooseVideo` / `chooseMessageFile` cannot
 * answer inside the bridge call: the user has to leave the Mini Program for the
 * system picker first. The dispatcher therefore returns `null` (the base library
 * keeps the callback pending) and the picker answers here through
 * [WechatMediaProxyActivity] → [WechatMediaPicker.take] → the callback the
 * bridge installed, which resolves the pending call with `invokeCallback`.
 *
 * The registry is process-wide because the proxy activity lives outside any one
 * runtime instance; [cancelAll] is called when a runtime is disposed so a
 * picker that outlives its page answers nobody.
 */
internal object WechatMediaPicker {
    enum class Mode { IMAGE, VIDEO, MIX, FILE }

    data class Request(
        val api: String,
        val mode: Mode,
        val count: Int,
        val album: Boolean,
        val camera: Boolean,
        val maxDuration: Int,
        val fileType: String,
        val extensions: List<String>,
    )

    private class Pending(
        val request: Request,
        val onResult: (JSONObject) -> Unit,
    )

    private val pending = ConcurrentHashMap<String, Pending>()

    /**
     * One pick at a time. A second `chooseImage` while a picker is open (a
     * double tap, or two buttons) is answered with `cancel` instead of stacking
     * a second proxy activity over the first.
     */
    private val active = AtomicReference<String?>(null)

    /** Launch the proxy activity and deliver the answer on the main thread. */
    fun request(context: Context, request: Request, onResult: (JSONObject) -> Unit) {
        val id = UUID.randomUUID().toString()
        if (!active.compareAndSet(null, id)) {
            onResult(failure(request.api, "cancel"))
            return
        }
        val answered = AtomicBoolean(false)
        val deliver: (JSONObject) -> Unit = { result ->
            if (answered.compareAndSet(false, true)) {
                // Only the request that still owns the slot releases it; a
                // late answer from a picker that outlived its runtime must not
                // free a newer one.
                active.compareAndSet(id, null)
                onResult(result)
            }
        }
        pending[id] = Pending(request, deliver)
        val intent = Intent(context, WechatMediaProxyActivity::class.java)
            .putExtra(WechatMediaProxyActivity.EXTRA_REQUEST_ID, id)
        if (context !is Activity) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
        } catch (_: Exception) {
            pending.remove(id)
            deliver(failure(request.api, "start activity failed"))
        }
    }

    /** Claim a request for the proxy activity. Returns null after a dispose. */
    internal fun take(id: String): Pair<Request, (JSONObject) -> Unit>? {
        val item = pending.remove(id) ?: return null
        return item.request to item.onResult
    }

    fun cancelAll() {
        pending.clear()
        active.set(null)
    }

    companion object {
        fun fromArgs(api: String, args: JSONObject): Request? = when (api) {
            "chooseImage" -> Request(
                api = api,
                mode = Mode.IMAGE,
                count = clamp(args.optInt("count", 9), 1, 9),
                album = sources(args).contains("album"),
                camera = sources(args).contains("camera"),
                maxDuration = 60,
                fileType = "all",
                extensions = emptyList(),
            )

            "chooseVideo" -> Request(
                api = api,
                mode = Mode.VIDEO,
                count = 1,
                album = sources(args).contains("album"),
                camera = sources(args).contains("camera"),
                maxDuration = args.optInt("maxDuration", 60).coerceIn(1, 60),
                fileType = "all",
                extensions = emptyList(),
            )

            "chooseMedia" -> {
                val types = mediaTypes(args)
                val hasImage = types.contains("image")
                val hasVideo = types.contains("video")
                Request(
                    api = api,
                    mode = when {
                        hasImage && hasVideo -> Mode.MIX
                        hasVideo -> Mode.VIDEO
                        else -> Mode.IMAGE
                    },
                    // WeChat only allows one video per call.
                    count = if (hasVideo) 1 else clamp(args.optInt("count", 9), 1, 9),
                    album = sources(args).contains("album"),
                    camera = sources(args).contains("camera"),
                    maxDuration = args.optInt("maxDuration", 10).coerceIn(1, 60),
                    fileType = "all",
                    extensions = emptyList(),
                )
            }

            "chooseMessageFile" -> Request(
                api = api,
                mode = Mode.FILE,
                count = clamp(args.optInt("count", 100), 1, 100),
                album = true,
                camera = false,
                maxDuration = 60,
                fileType = args.optString("type", "all").ifEmpty { "all" },
                extensions = stringList(args, "extension"),
            )

            else -> null
        }

        fun failure(api: String, reason: String): JSONObject =
            JSONObject().put("errMsg", "$api:fail $reason")

        fun cancel(api: String): JSONObject =
            JSONObject().put("errMsg", "$api:fail cancel")

        private fun sources(args: JSONObject): Set<String> {
            val values = stringList(args, "sourceType")
                .filter { it == "album" || it == "camera" }
            return if (values.isEmpty()) setOf("album", "camera") else values.toSet()
        }

        private fun mediaTypes(args: JSONObject): Set<String> {
            val values = stringList(args, "mediaType").flatMap { type ->
                when (type) {
                    "image" -> listOf("image")
                    "video" -> listOf("video")
                    "mix" -> listOf("image", "video")
                    else -> emptyList()
                }
            }.toSet()
            return if (values.isEmpty()) setOf("image", "video") else values
        }

        /** WeChat documents an array, but a bare string is common in the wild. */
        private fun stringList(args: JSONObject, name: String): List<String> {
            return when (val value = args.opt(name)) {
                is org.json.JSONArray -> {
                    val out = ArrayList<String>(value.length())
                    for (index in 0 until value.length()) {
                        value.optString(index).takeIf { it.isNotEmpty() }?.let(out::add)
                    }
                    out
                }

                is String -> if (value.isEmpty()) emptyList() else listOf(value)
                else -> emptyList()
            }
        }

        private fun clamp(value: Int, min: Int, max: Int): Int =
            if (value <= 0) max else value.coerceIn(min, max)
    }
}
