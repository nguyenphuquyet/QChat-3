package com.qchat.miniapp.wechat

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The native audio APIs behind the Base Library's audio wrappers.
 *
 * `wx.createInnerAudioContext`, `wx.getBackgroundAudioManager`,
 * `wx.getRecorderManager`, `wx.playBackgroundAudio` and the legacy
 * `wx.playVoice` family all serialise an invoke and wait for the client process
 * to drive the platform player or recorder; the WebView cannot. This class
 * answers those invokes with the real Android media stack:
 *
 * - every `InnerAudioContext` is one `MediaPlayer` (`createAudioInstance`,
 *   `setAudioState`, `operateAudio`, `getAudioState`, `destroyAudioInstance`)
 *   and publishes `onAudioStateChange` events;
 * - `BackgroundAudioManager` owns a separate `MediaPlayer` and publishes
 *   `onBackgroundAudioStateChange`; the legacy `playBackgroundAudio` calls
 *   (`operateMusicPlayer`, `getMusicPlayerState`) use the same player;
 * - `RecorderManager` (`operateRecorder`) records AAC/AMR with `MediaRecorder`
 *   and WAV/PCM with `AudioRecord`, then publishes `onRecorderStateChange`
 *   with the real `tempFilePath`, duration and file size;
 * - `wx.startRecord` / `wx.stopRecord` and `wx.playVoice` are the legacy
 *   aliases of the same recorder and a dedicated voice player.
 *
 * Recording asks the embedder for the microphone through
 * [WechatPermissionHandler] before it opens the device, so QChat's sheet and the
 * Android runtime prompt run first.
 */
internal class WechatAudio(
    private val context: Context,
    private val appId: String,
    private val permissions: WechatPermissionHandler?,
    private val publish: (String, JSONObject) -> Unit,
) {
    companion object {
        /** Every invoke name answered by [handle]. */
        val APIS: Set<String> = setOf(
            "createAudioInstance",
            "createAudioInstanceAsync",
            "destroyAudioInstance",
            "getAudioState",
            "setAudioState",
            "operateAudio",
            "setBackgroundAudioState",
            "getBackgroundAudioState",
            "operateBackgroundAudio",
            "operateMusicPlayer",
            "getMusicPlayerState",
            "operateRecorder",
            "startRecord",
            "stopRecord",
            "playVoice",
            "pauseVoice",
            "stopVoice",
        )

        private const val DEFAULT_DURATION_MS = 60_000L
        private const val ENDED = "ended"
    }

    private val main = Handler(Looper.getMainLooper())
    private val disposed = AtomicBoolean(false)

    private val instances = LinkedHashMap<String, Instance>()
    private var nextInstance = 0

    private val background = Background()
    private val voice = Voice()
    private val recorder = Recorder()

    /** The pending `wx.startRecord` callback, answered by `wx.stopRecord`. */
    private var legacyRecordAnswer: ((JSONObject) -> Unit)? = null
    private var legacyRecordApi = "startRecord"

    /**
     * Answer one invoke. A `null` result means the answer arrives later through
     * [answer] (the recorder permission prompt is the asynchronous path).
     */
    fun handle(api: String, args: JSONObject, answer: (JSONObject) -> Unit): JSONObject? =
        when (api) {
            "createAudioInstance", "createAudioInstanceAsync" -> createInstance(api)
            "destroyAudioInstance" -> destroyInstance(api, args)
            "getAudioState" -> getAudioState(api, args)
            "setAudioState" -> setAudioState(api, args)
            "operateAudio" -> operateAudio(api, args)

            "setBackgroundAudioState" -> setBackgroundState(api, args)
            "getBackgroundAudioState" -> getBackgroundState(api)
            "operateBackgroundAudio" -> operateBackgroundAudio(api, args)
            "operateMusicPlayer" -> operateMusicPlayer(api, args)
            "getMusicPlayerState" -> getMusicPlayerState(api)

            "operateRecorder" -> operateRecorder(api, args, answer)
            "startRecord" -> startLegacyRecord(api, args, answer)
            "stopRecord" -> stopLegacyRecord(api, answer)

            "playVoice" -> playVoice(api, args)
            "pauseVoice" -> pauseVoice(api)
            "stopVoice" -> stopVoice(api)

            else -> fail(api, "not supported")
        }

    fun dispose() {
        if (!disposed.compareAndSet(false, true)) return
        main.removeCallbacksAndMessages(null)
        instances.values.toList().forEach { releaseInstance(it) }
        instances.clear()
        releaseBackground()
        releaseVoice()
        recorder.cancel()
    }

    // ---- inner audio instances ----------------------------------------------

    private inner class Instance(val id: String) {
        var player: MediaPlayer? = null
        var src = ""
        var startMs = 0L
        var paused = true
        var volume = 1.0
        var autoplay = false
        var loop = false
        var durationMs = 0L
        var bufferedMs = 0L
        var obeyMuteSwitch = true
        var playbackRate = 1.0
        var referrerPolicy = ""
        var pendingStart = false
        var preparing = false
        var destroyed = false
    }

    private fun createInstance(api: String): JSONObject {
        val id = "audio-${++nextInstance}"
        instances[id] = Instance(id)
        return ok(api).put("audioId", id)
    }

    private fun instance(args: JSONObject): Instance? =
        instances[args.optString("audioId")]

    private fun destroyInstance(api: String, args: JSONObject): JSONObject {
        val instance = instance(args) ?: return fail(api, "no such audio")
        releaseInstance(instance)
        instances.remove(instance.id)
        return ok(api)
    }

    private fun setAudioState(api: String, args: JSONObject): JSONObject {
        val instance = instance(args) ?: return fail(api, "no such audio")
        var reload = false
        if (args.has("src")) {
            val src = args.optString("src")
            if (src != instance.src) {
                instance.src = src
                instance.paused = true
                reload = true
            }
        }
        if (args.has("startTime")) instance.startMs = args.optLong("startTime", 0L).coerceAtLeast(0L)
        if (args.has("volume")) instance.volume = args.optDouble("volume", 1.0).coerceIn(0.0, 1.0)
        if (args.has("autoplay")) instance.autoplay = args.optBoolean("autoplay", false)
        if (args.has("loop")) instance.loop = args.optBoolean("loop", false)
        if (args.has("obeyMuteSwitch")) {
            instance.obeyMuteSwitch = args.optBoolean("obeyMuteSwitch", true)
        }
        if (args.has("playbackRate")) {
            instance.playbackRate = args.optDouble("playbackRate", 1.0).coerceIn(0.5, 2.0)
            applyRate(instance)
        }
        if (args.has("referrerPolicy")) {
            instance.referrerPolicy = args.optString("referrerPolicy")
        }
        if (reload) loadInstance(instance)
        instance.player?.let { player ->
            try {
                player.isLooping = instance.loop
                player.setVolume(instance.volume.toFloat(), instance.volume.toFloat())
            } catch (_: Exception) {
                // The player is between states; the next load applies them.
            }
        }
        if (args.has("paused")) {
            if (args.optBoolean("paused", true)) pauseInstance(instance, publishEvent = false)
            else startInstance(instance)
        }
        return ok(api)
    }

    private fun getAudioState(api: String, args: JSONObject): JSONObject {
        val instance = instance(args) ?: return fail(api, "no such audio")
        return state(instance).put("errMsg", "$api:ok")
    }

    private fun operateAudio(api: String, args: JSONObject): JSONObject {
        val instance = instance(args) ?: return fail(api, "no such audio")
        when (args.optString("operationType")) {
            "play" -> startInstance(instance)
            "pause" -> pauseInstance(instance)
            "stop" -> stopInstance(instance)
            "seek" -> seekInstance(instance, args.optLong("currentTime", 0L))
            else -> return fail(api, "parameter error")
        }
        return ok(api)
    }

    private fun loadInstance(instance: Instance) {
        releasePlayer(instance)
        instance.durationMs = 0L
        instance.bufferedMs = 0L
        val source = resolve(instance.src) ?: run {
            publishState(instance, "error", "Failed to set src, the src ${instance.src} is invalid.")
            return
        }
        val player = MediaPlayer()
        instance.player = player
        instance.preparing = true
        player.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build(),
        )
        runCatching { player.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK) }
        player.isLooping = instance.loop
        player.setVolume(instance.volume.toFloat(), instance.volume.toFloat())
        player.setOnPreparedListener {
            if (disposed.get() || instance.destroyed) return@setOnPreparedListener
            instance.preparing = false
            instance.durationMs = runCatching { it.duration.toLong() }.getOrDefault(0L)
                .coerceAtLeast(0L)
            if (instance.startMs in 1 until instance.durationMs) {
                runCatching { it.seekTo(instance.startMs.toInt()) }
            }
            applyRate(instance)
            publishState(instance, "canplay")
            if (instance.pendingStart || instance.autoplay || !instance.paused) {
                startInstance(instance)
            }
        }
        player.setOnCompletionListener {
            if (disposed.get() || instance.destroyed) return@setOnCompletionListener
            instance.paused = true
            instance.durationMs = runCatching { it.duration.toLong() }.getOrDefault(instance.durationMs)
            publishState(instance, ENDED)
        }
        player.setOnErrorListener { _, what, extra ->
            if (!disposed.get() && !instance.destroyed) {
                publishState(instance, "error", "native audio error $what/$extra")
            }
            true
        }
        player.setOnBufferingUpdateListener { _, percent ->
            instance.bufferedMs = instance.durationMs * percent / 100
        }
        player.setOnSeekCompleteListener {
            if (!disposed.get() && !instance.destroyed) publishState(instance, "seeked")
        }
        try {
            player.setDataSource(source)
            player.prepareAsync()
            publishState(instance, "waiting")
        } catch (_: Exception) {
            releasePlayer(instance)
            publishState(instance, "error", "Failed to load src ${instance.src}")
        }
    }

    private fun startInstance(instance: Instance) {
        val player = instance.player
        if (player == null) {
            instance.pendingStart = true
            return
        }
        if (instance.preparing) {
            instance.pendingStart = true
            return
        }
        try {
            player.start()
            instance.paused = false
            instance.pendingStart = false
            publishState(instance, "play")
        } catch (_: Exception) {
            publishState(instance, "error", "playback failed")
        }
    }

    private fun pauseInstance(instance: Instance, publishEvent: Boolean = true) {
        instance.paused = true
        instance.pendingStart = false
        try {
            instance.player?.pause()
        } catch (_: Exception) {
            // Already stopped or released.
        }
        if (publishEvent) publishState(instance, "pause")
    }

    private fun stopInstance(instance: Instance) {
        instance.paused = true
        instance.pendingStart = false
        try {
            val player = instance.player
            if (player != null) {
                player.pause()
                player.seekTo(0)
            }
        } catch (_: Exception) {
            // Already stopped or released.
        }
        publishState(instance, "stop")
    }

    private fun seekInstance(instance: Instance, positionMs: Long) {
        val player = instance.player ?: return
        val target = positionMs.coerceAtLeast(0L)
        try {
            publishState(instance, "seeking")
            player.seekTo(target.toInt())
        } catch (_: Exception) {
            publishState(instance, "error", "seek failed")
        }
    }

    private fun applyRate(instance: Instance) {
        val player = instance.player ?: return
        if (!runCatching { player.isPlaying }.getOrDefault(false)) return
        try {
            val rate = instance.playbackRate.toFloat()
            player.playbackParams = player.playbackParams.setSpeed(rate)
        } catch (_: Exception) {
            // Some codecs reject a rate change; playback keeps the old speed.
        }
    }

    private fun state(instance: Instance): JSONObject {
        val player = instance.player
        val position = player?.let { runCatching { it.currentPosition.toLong() }.getOrNull() }
            ?: 0L
        val duration = player?.let { runCatching { it.duration.toLong() }.getOrNull() }
            ?.takeIf { it > 0 } ?: instance.durationMs
        return JSONObject()
            .put("src", instance.src)
            .put("startTime", instance.startMs)
            .put("paused", instance.paused)
            .put("currentTime", position)
            .put("duration", duration)
            .put("obeyMuteSwitch", instance.obeyMuteSwitch)
            .put("volume", instance.volume)
            .put("autoplay", instance.autoplay)
            .put("loop", instance.loop)
            .put("buffered", instance.bufferedMs)
            .put("referrerPolicy", instance.referrerPolicy)
            .put("playbackRate", instance.playbackRate)
    }

    private fun publishState(instance: Instance, state: String, error: String? = null) {
        if (disposed.get()) return
        val payload = JSONObject()
            .put("audioId", instance.id)
            .put("state", state)
            .put("currentTime", runCatching { instance.player?.currentPosition ?: 0 }.getOrDefault(0))
            .put("duration", instance.durationMs)
            .put("buffered", instance.bufferedMs)
        if (error != null) {
            payload.put("errMsg", error)
            payload.put("errCode", -1)
        }
        publish("onAudioStateChange", payload)
    }

    private fun releaseInstance(instance: Instance) {
        instance.destroyed = true
        releasePlayer(instance)
        instances.remove(instance.id)
    }

    private fun releasePlayer(instance: Instance) {
        instance.preparing = false
        val player = instance.player ?: return
        instance.player = null
        try {
            player.reset()
            player.release()
        } catch (_: Exception) {
            // Already released.
        }
    }

    // ---- background audio ---------------------------------------------------

    private inner class Background {
        var player: MediaPlayer? = null
        var src = ""
        var title = ""
        var epname = ""
        var singer = ""
        var coverImgUrl = ""
        var description = ""
        var startMs = 0L
        var paused = true
        var durationMs = 0L
        var bufferedMs = 0L
        var playbackRate = 1.0
        var referrerPolicy = ""
        var pendingPlay = false
        var preparing = false
        var active = false
    }

    private fun setBackgroundState(api: String, args: JSONObject): JSONObject {
        var reload = false
        if (args.has("src")) {
            val src = args.optString("src")
            if (src != background.src) {
                background.src = src
                background.paused = true
                reload = true
            }
        }
        if (args.has("title")) background.title = args.optString("title")
        if (args.has("epname")) background.epname = args.optString("epname")
        if (args.has("singer")) background.singer = args.optString("singer")
        if (args.has("coverImgUrl")) background.coverImgUrl = args.optString("coverImgUrl")
        if (args.has("description")) background.description = args.optString("description")
        if (args.has("startTime")) {
            background.startMs = secondsToMilliseconds(args.optDouble("startTime", 0.0))
        }
        if (args.has("playbackRate")) {
            background.playbackRate = args.optDouble("playbackRate", 1.0).coerceIn(0.5, 2.0)
        }
        if (args.has("referrerPolicy")) {
            background.referrerPolicy = args.optString("referrerPolicy")
        }
        if (reload) loadBackground()
        return ok(api)
    }

    private fun getBackgroundState(api: String): JSONObject =
        backgroundState().put("errMsg", "$api:ok")

    private fun backgroundState(): JSONObject {
        val player = background.player
        val position = player?.let { runCatching { it.currentPosition.toLong() }.getOrNull() }
            ?: 0L
        val duration = player?.let { runCatching { it.duration.toLong() }.getOrNull() }
            ?.takeIf { it > 0 } ?: background.durationMs
        return JSONObject()
            .put("src", background.src)
            .put("title", background.title)
            .put("epname", background.epname)
            .put("singer", background.singer)
            .put("coverImgUrl", background.coverImgUrl)
            .put("description", background.description)
            .put("startTime", background.startMs / 1000.0)
            .put("currentTime", position / 1000.0)
            .put("duration", duration / 1000.0)
            .put("paused", background.paused)
            .put("buffered", background.bufferedMs / 1000.0)
            .put("playbackRate", background.playbackRate)
            .put("referrerPolicy", background.referrerPolicy)
    }

    private fun loadBackground() {
        releaseBackgroundPlayer()
        background.durationMs = 0L
        background.bufferedMs = 0L
        val source = resolve(background.src) ?: run {
            publishBackground("error", "Failed to set src, the src ${background.src} is invalid.")
            return
        }
        val player = MediaPlayer()
        background.player = player
        background.preparing = true
        background.active = true
        player.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build(),
        )
        runCatching { player.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK) }
        player.setOnPreparedListener {
            if (disposed.get()) return@setOnPreparedListener
            background.preparing = false
            background.durationMs = runCatching { it.duration.toLong() }.getOrDefault(0L)
                .coerceAtLeast(0L)
            if (background.startMs in 1 until background.durationMs) {
                runCatching { it.seekTo(background.startMs.toInt()) }
            }
            publishBackground("canplay")
            if (background.pendingPlay || !background.paused) playBackground()
        }
        player.setOnCompletionListener {
            if (disposed.get()) return@setOnCompletionListener
            background.paused = true
            background.durationMs = runCatching { it.duration.toLong() }
                .getOrDefault(background.durationMs)
            publishBackground(ENDED)
        }
        player.setOnErrorListener { _, what, extra ->
            if (!disposed.get()) publishBackground("error", "native audio error $what/$extra")
            true
        }
        player.setOnBufferingUpdateListener { _, percent ->
            background.bufferedMs = background.durationMs * percent / 100
        }
        try {
            player.setDataSource(source)
            player.prepareAsync()
            publishBackground("waiting")
        } catch (_: Exception) {
            releaseBackgroundPlayer()
            publishBackground("error", "Failed to load src ${background.src}")
        }
    }

    private fun operateBackgroundAudio(api: String, args: JSONObject): JSONObject {
        when (args.optString("operationType")) {
            "play" -> playBackground()
            "pause" -> pauseBackground()
            "seek" -> seekBackground(secondsToMilliseconds(args.optDouble("currentTime", 0.0)))
            "stop" -> stopBackground()
            else -> return fail(api, "parameter error")
        }
        return ok(api)
    }

    private fun playBackground() {
        val player = background.player
        if (player == null) {
            background.pendingPlay = true
            return
        }
        if (background.preparing) {
            background.pendingPlay = true
            return
        }
        try {
            player.start()
            background.paused = false
            background.pendingPlay = false
            publishBackground("play")
        } catch (_: Exception) {
            publishBackground("error", "playback failed")
        }
    }

    private fun pauseBackground() {
        background.paused = true
        background.pendingPlay = false
        try {
            background.player?.pause()
        } catch (_: Exception) {
            // Already stopped or released.
        }
        publishBackground("pause")
    }

    private fun seekBackground(positionMs: Long) {
        try {
            background.player?.seekTo(positionMs.coerceAtLeast(0L).toInt())
        } catch (_: Exception) {
            publishBackground("error", "seek failed")
        }
    }

    private fun stopBackground() {
        background.paused = true
        background.pendingPlay = false
        background.active = false
        try {
            val player = background.player
            if (player != null) {
                player.pause()
                player.seekTo(0)
            }
        } catch (_: Exception) {
            // Already stopped or released.
        }
        publishBackground("stop")
    }

    private fun publishBackground(state: String, error: String? = null) {
        if (disposed.get()) return
        val payload = backgroundState()
            .put("state", state)
        if (error != null) payload.put("errMsg", error)
        publish("onBackgroundAudioStateChange", payload)
    }

    private fun releaseBackground() {
        background.active = false
        background.pendingPlay = false
        releaseBackgroundPlayer()
    }

    private fun releaseBackgroundPlayer() {
        background.preparing = false
        val player = background.player ?: return
        background.player = null
        try {
            player.reset()
            player.release()
        } catch (_: Exception) {
            // Already released.
        }
    }

    // ---- legacy background player ------------------------------------------

    private fun operateMusicPlayer(api: String, args: JSONObject): JSONObject {
        when (args.optString("operationType")) {
            "play" -> {
                val url = firstNonEmpty(
                    args.optString("dataUrl"),
                    args.optString("serverUrl"),
                    args.optString("src"),
                )
                if (url.isEmpty()) return fail(api, "parameter error")
                background.src = url
                background.title = firstNonEmpty(
                    args.optString("name"),
                    args.optString("title"),
                )
                background.singer = args.optString("singer")
                background.coverImgUrl = args.optString("coverImgUrl")
                background.startMs = secondsToMilliseconds(args.optDouble("startTime", 0.0))
                background.paused = false
                background.pendingPlay = true
                loadBackground()
            }
            "pause" -> pauseBackground()
            "seek" -> seekBackground(
                secondsToMilliseconds(args.optDouble("position", args.optDouble("currentTime", 0.0))),
            )
            "stop" -> stopBackground()
            else -> return fail(api, "parameter error")
        }
        return ok(api)
    }

    private fun getMusicPlayerState(api: String): JSONObject {
        val player = background.player
        val position = player?.let { runCatching { it.currentPosition.toLong() }.getOrNull() }
            ?: 0L
        val duration = player?.let { runCatching { it.duration.toLong() }.getOrNull() }
            ?.takeIf { it > 0 } ?: background.durationMs
        val status = when {
            player == null || !background.active -> 0
            background.paused -> 1
            else -> 2
        }
        return ok(api)
            .put("currentPosition", position / 1000)
            .put("duration", duration / 1000)
            .put("status", status)
    }

    // ---- recorder -----------------------------------------------------------

    private inner class Recorder {
        var output: File? = null
        var displayPath = ""
        var durationMs = 0L
        var startedAt = 0L
        var format = "aac"
        var maxMs = DEFAULT_DURATION_MS
        var pcm: PcmCapture? = null
        var media: MediaRecorder? = null
        var stopping = false

        fun cancel() {
            main.removeCallbacks(autoStop)
            stopping = true
            try {
                media?.reset()
                media?.release()
            } catch (_: Exception) {
                // Already released.
            }
            media = null
            pcm?.stop()
            pcm = null
            output = null
            displayPath = ""
            durationMs = 0L
        }

        val autoStop = Runnable {
            if (media != null || pcm != null) {
                finishRecorder { }
            }
        }
    }

    /**
     * `operateRecorder` is asynchronous only for the first permission prompt.
     * Once the microphone is granted the start, pause, resume and stop paths
     * answer immediately and the state changes go through
     * `onRecorderStateChange`.
     */
    private fun operateRecorder(
        api: String,
        args: JSONObject,
        answer: (JSONObject) -> Unit,
    ): JSONObject? {
        return when (args.optString("operationType")) {
            "start" -> {
                withMicrophone(api, answer) {
                    answer(startRecorder(args))
                }
                null
            }
            "pause" -> {
                pauseRecorder()
                ok(api)
            }
            "resume" -> {
                resumeRecorder()
                ok(api)
            }
            "stop" -> {
                finishRecorder { result -> answer(result) }
                null
            }
            else -> fail(api, "parameter error")
        }
    }

    private fun startRecorder(args: JSONObject): JSONObject {
        if (recorder.media != null || recorder.pcm != null) {
            return fail("operateRecorder", "recorder busy")
        }
        val format = args.optString("format", "aac").lowercase()
        val sampleRate = args.optInt("sampleRate", 8000).coerceIn(8000, 48000)
        val channels = args.optInt("numberOfChannels", 2).coerceIn(1, 2)
        val bitRate = args.optInt("encodeBitRate", 48000).coerceIn(8000, 320_000)
        val duration = args.optLong("duration", DEFAULT_DURATION_MS)
            .coerceIn(1_000L, 600_000L)
        val audioSource = args.optString("audioSource", "auto")
        val name = "wx_audio_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(8)}"
        val temp = WechatRuntimeAssets.tempDir(context)

        recorder.format = format
        recorder.maxMs = duration
        when (format) {
            "aac" -> {
                val file = File(temp, "$name.m4a")
                if (startMediaRecorder(
                        file = file,
                        format = MediaRecorder.OutputFormat.MPEG_4,
                        encoder = MediaRecorder.AudioEncoder.AAC,
                        sampleRate = sampleRate,
                        bitRate = bitRate,
                        channels = channels,
                        source = audioSource,
                    ) == null
                ) {
                    return fail("operateRecorder", "recorder unavailable")
                }
                recorder.output = file
                recorder.displayPath = "wxfile://tmp/${file.name}"
                recorder.startedAt = System.currentTimeMillis()
                main.postDelayed(recorder.autoStop, duration)
                publishRecorder("start")
                return ok("operateRecorder")
            }
            "amr" -> {
                val file = File(temp, "$name.amr")
                if (startMediaRecorder(
                        file = file,
                        format = MediaRecorder.OutputFormat.AMR_NB,
                        encoder = MediaRecorder.AudioEncoder.AMR_NB,
                        sampleRate = 8000,
                        bitRate = 12200,
                        channels = 1,
                        source = audioSource,
                    ) == null
                ) {
                    return fail("operateRecorder", "recorder unavailable")
                }
                recorder.output = file
                recorder.displayPath = "wxfile://tmp/${file.name}"
                recorder.startedAt = System.currentTimeMillis()
                main.postDelayed(recorder.autoStop, duration)
                publishRecorder("start")
                return ok("operateRecorder")
            }
            "wav", "pcm" -> {
                val file = File(temp, if (format == "wav") "$name.wav" else "$name.pcm")
                val capture = PcmCapture(
                    file = file,
                    sampleRate = sampleRate,
                    channels = channels,
                    wave = format == "wav",
                )
                val started = capture.start()
                if (!started) return fail("operateRecorder", "recorder unavailable")
                recorder.pcm = capture
                recorder.output = file
                recorder.displayPath = "wxfile://tmp/${file.name}"
                recorder.startedAt = System.currentTimeMillis()
                main.postDelayed(recorder.autoStop, duration)
                publishRecorder("start")
                return ok("operateRecorder")
            }
            else -> return fail("operateRecorder", "format not supported")
        }
    }

    private fun startMediaRecorder(
        file: File,
        format: Int,
        encoder: Int,
        sampleRate: Int,
        bitRate: Int,
        channels: Int,
        source: String,
    ): Unit? {
        val audioSource = when (source) {
            "camcorder" -> MediaRecorder.AudioSource.CAMCORDER
            "voice_recognition" -> MediaRecorder.AudioSource.VOICE_RECOGNITION
            "voice_communication" -> MediaRecorder.AudioSource.VOICE_COMMUNICATION
            else -> MediaRecorder.AudioSource.MIC
        }
        fun build(rate: Int, quality: Int): MediaRecorder {
            val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(context)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }
            recorder.setAudioSource(audioSource)
            recorder.setOutputFormat(format)
            recorder.setAudioEncoder(encoder)
            recorder.setAudioChannels(channels)
            recorder.setAudioSamplingRate(rate)
            recorder.setAudioEncodingBitRate(quality)
            recorder.setOutputFile(file.absolutePath)
            return recorder
        }
        val attempts = if (format == MediaRecorder.OutputFormat.AMR_NB) {
            listOf(sampleRate to bitRate)
        } else {
            listOf(sampleRate to bitRate, 44_100 to bitRate.coerceAtLeast(64_000))
        }
        for ((rate, quality) in attempts.distinct()) {
            val candidate = try {
                build(rate, quality)
            } catch (_: Exception) {
                continue
            }
            try {
                candidate.prepare()
                candidate.start()
                recorder.media = candidate
                return Unit
            } catch (_: Exception) {
                try {
                    candidate.reset()
                    candidate.release()
                } catch (_: Exception) {
                    // Nothing to release.
                }
            }
        }
        file.delete()
        return null
    }

    private fun pauseRecorder() {
        try {
            recorder.media?.pause()
        } catch (_: Exception) {
            // Some encoders cannot pause; the PCM capture has its own flag.
        }
        recorder.pcm?.paused = true
        publishRecorder("pause")
    }

    private fun resumeRecorder() {
        try {
            recorder.media?.resume()
        } catch (_: Exception) {
            // The recorder was stopped in the meantime.
        }
        recorder.pcm?.paused = false
        publishRecorder("resume")
    }

    private fun finishRecorder(answer: (JSONObject) -> Unit) {
        if (recorder.stopping) {
            answer(fail("operateRecorder", "recorder busy"))
            return
        }
        main.removeCallbacks(recorder.autoStop)
        recorder.stopping = true
        val file = recorder.output
        val displayPath = recorder.displayPath
        val started = recorder.startedAt
        val media = recorder.media
        val capture = recorder.pcm
        recorder.media = null
        recorder.pcm = null
        recorder.output = null
        recorder.displayPath = ""
        recorder.startedAt = 0L
        val stoppedAt = System.currentTimeMillis()

        fun complete() {
            recorder.stopping = false
            if (file == null || !file.isFile || file.length() == 0L) {
                failRecorder("record too short", answer)
                return
            }
            val duration = (stoppedAt - started).coerceIn(0L, recorder.maxMs)
            recorder.durationMs = duration
            val size = file.length()
            val payload = JSONObject()
                .put("state", "stop")
                .put("tempFilePath", displayPath)
                .put("duration", duration)
                .put("fileSize", size)
            publish("onRecorderStateChange", payload)
            val result = ok("operateRecorder")
                .put("tempFilePath", displayPath)
                .put("duration", duration)
                .put("fileSize", size)
            answer(result)
            val legacyAnswer = legacyRecordAnswer
            legacyRecordAnswer = null
            legacyAnswer?.invoke(
                ok(legacyRecordApi)
                    .put("tempFilePath", displayPath)
                    .put("duration", duration)
                    .put("fileSize", size),
            )
        }

        if (capture != null) {
            capture.stop()
            main.post { complete() }
        } else if (media != null) {
            try {
                media.stop()
            } catch (_: Exception) {
                // Too short or already stopped; the file size decides.
            }
            try {
                media.reset()
                media.release()
            } catch (_: Exception) {
                // Already released.
            }
            main.post { complete() }
        } else {
            complete()
        }
    }

    private fun failRecorder(reason: String, answer: (JSONObject) -> Unit) {
        publish(
            "onRecorderStateChange",
            JSONObject().put("state", "error").put("errMsg", reason),
        )
        val result = fail("operateRecorder", reason)
        answer(result)
        val legacyAnswer = legacyRecordAnswer
        legacyRecordAnswer = null
        legacyAnswer?.invoke(fail(legacyRecordApi, reason))
    }

    private fun publishRecorder(state: String) {
        if (disposed.get()) return
        publish("onRecorderStateChange", JSONObject().put("state", state))
    }

    private fun withMicrophone(
        api: String,
        answer: (JSONObject) -> Unit,
        work: () -> Unit,
    ) {
        if (hasMicrophone()) {
            work()
            return
        }
        val handler = permissions
        if (handler == null) {
            answer(fail(api, "no permission handler"))
            return
        }
        handler.request(WechatPermissionHandler.MICROPHONE) { granted ->
            main.post {
                if (disposed.get()) return@post
                if (granted) {
                    work()
                } else {
                    answer(fail(api, "auth deny"))
                }
            }
        }
    }

    private fun hasMicrophone(): Boolean = try {
        androidx.core.content.ContextCompat.checkSelfPermission(
            context,
            android.Manifest.permission.RECORD_AUDIO,
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED
    } catch (_: Exception) {
        false
    }

    // ---- legacy wx.startRecord / wx.stopRecord ------------------------------

    private fun startLegacyRecord(
        api: String,
        args: JSONObject,
        answer: (JSONObject) -> Unit,
    ): JSONObject? {
        if (recorder.media != null || recorder.pcm != null) {
            return fail(api, "recorder busy")
        }
        legacyRecordAnswer = null
        legacyRecordApi = api
        val request = JSONObject()
            .put("format", "aac")
            .put("duration", args.optLong("duration", DEFAULT_DURATION_MS))
            .put("sampleRate", 8000)
            .put("encodeBitRate", 48000)
            .put("numberOfChannels", 1)
        withMicrophone(api, answer) {
            val result = startRecorder(request)
            if (result.optString("errMsg").startsWith("operateRecorder:ok")) {
                // `wx.startRecord` answers only when the recording stops, with
                // the `tempFilePath`; the bridge keeps this callback until then.
                legacyRecordAnswer = answer
            } else {
                legacyRecordAnswer = null
                answer(fail(api, result.optString("errMsg").removePrefix("operateRecorder:fail ")))
            }
        }
        return null
    }

    private fun stopLegacyRecord(api: String, answer: (JSONObject) -> Unit): JSONObject? {
        if (recorder.media == null && recorder.pcm == null) {
            return fail(api, "not recording")
        }
        finishRecorder { result ->
            val payload = if (result.optString("errMsg").startsWith("operateRecorder:ok")) {
                ok(api)
                    .put("tempFilePath", result.optString("tempFilePath"))
                    .put("duration", result.optLong("duration", 0L))
                    .put("fileSize", result.optLong("fileSize", 0L))
            } else {
                fail(api, result.optString("errMsg").removePrefix("operateRecorder:fail "))
            }
            answer(payload)
        }
        return null
    }

    // ---- voice player (legacy wx.playVoice) ---------------------------------

    private inner class Voice {
        var player: MediaPlayer? = null
        var path = ""
    }

    private fun playVoice(api: String, args: JSONObject): JSONObject {
        val raw = firstNonEmpty(args.optString("filePath"), args.optString("src"))
        if (raw.isEmpty()) return fail(api, "parameter error")
        val source = resolve(raw) ?: return fail(api, "no such file")
        releaseVoice()
        val player = MediaPlayer()
        voice.player = player
        voice.path = raw
        player.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        player.setOnCompletionListener {
            if (disposed.get()) return@setOnCompletionListener
            publish("onVoicePlayEnd", JSONObject())
        }
        player.setOnErrorListener { _, _, _ -> true }
        return try {
            player.setDataSource(source)
            player.prepare()
            player.start()
            ok(api)
        } catch (_: Exception) {
            releaseVoice()
            fail(api, "play failed")
        }
    }

    private fun pauseVoice(api: String): JSONObject {
        try {
            voice.player?.takeIf { it.isPlaying }?.pause()
        } catch (_: Exception) {
            // Already released.
        }
        return ok(api)
    }

    private fun stopVoice(api: String): JSONObject {
        releaseVoice()
        return ok(api)
    }

    private fun releaseVoice() {
        val player = voice.player ?: return
        voice.player = null
        try {
            player.reset()
            player.release()
        } catch (_: Exception) {
            // Already released.
        }
    }

    // ---- PCM / WAV capture --------------------------------------------------

    /**
     * `MediaRecorder` cannot write WAV, so `format:"wav"` and `format:"pcm"`
     * capture 16-bit PCM with [AudioRecord] and write the samples directly.
     * A WAV header is reserved at the front and patched when the capture stops.
     */
    private inner class PcmCapture(
        private val file: File,
        private val sampleRate: Int,
        private val channels: Int,
        private val wave: Boolean,
    ) {
        @Volatile
        var paused = false
        private var record: AudioRecord? = null
        private var thread: Thread? = null
        private val running = AtomicBoolean(false)
        private var bytesWritten = 0L
        private var failed = false

        fun start(): Boolean {
            val channelConfig = if (channels == 2) {
                AudioFormat.CHANNEL_IN_STEREO
            } else {
                AudioFormat.CHANNEL_IN_MONO
            }
            val minimum = AudioRecord.getMinBufferSize(
                sampleRate,
                channelConfig,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            if (minimum <= 0) return false
            val bufferSize = minimum.coerceAtLeast(sampleRate / 2)
            val capture = try {
                AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    sampleRate,
                    channelConfig,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize,
                )
            } catch (_: Exception) {
                return false
            }
            if (capture.state != AudioRecord.STATE_INITIALIZED) {
                capture.release()
                return false
            }
            record = capture
            running.set(true)
            try {
                capture.startRecording()
            } catch (_: Exception) {
                capture.release()
                record = null
                return false
            }
            thread = Thread {
                write(capture, bufferSize)
            }.apply {
                name = "qchat-wechat-recorder"
                isDaemon = true
                start()
            }
            return true
        }

        private fun write(capture: AudioRecord, bufferSize: Int) {
            val buffer = ByteArray(bufferSize)
            try {
                FileOutputStream(file).use { output ->
                    if (wave) output.write(ByteArray(44))
                    while (running.get()) {
                        val count = capture.read(buffer, 0, buffer.size)
                        if (count <= 0) continue
                        if (paused) continue
                        output.write(buffer, 0, count)
                        bytesWritten += count
                    }
                    output.flush()
                    if (wave) patchHeader(file, bytesWritten)
                }
            } catch (_: Exception) {
                failed = true
            }
        }

        fun stop() {
            if (!running.compareAndSet(true, false)) return
            try {
                record?.stop()
            } catch (_: Exception) {
                // The device was released with the process.
            }
            thread?.join(2_000)
            thread = null
            record?.release()
            record = null
            if (failed) file.delete()
        }

        private fun patchHeader(file: File, dataSize: Long) {
            try {
                RandomAccessFile(file, "rw").use { out ->
                    val header = waveHeader(dataSize, sampleRate, channels)
                    out.seek(0)
                    out.write(header)
                }
            } catch (_: Exception) {
                // The file keeps a zeroed header; the samples are still there.
            }
        }
    }

    private fun waveHeader(dataSize: Long, sampleRate: Int, channels: Int): ByteArray {
        val byteRate = sampleRate * channels * 2
        val size = 36 + dataSize
        val header = ByteArray(44)
        fun putAscii(offset: Int, text: String) {
            text.toByteArray(Charsets.US_ASCII).copyInto(header, offset)
        }
        fun putInt(offset: Int, value: Long) {
            header[offset] = (value and 0xFF).toByte()
            header[offset + 1] = (value shr 8 and 0xFF).toByte()
            header[offset + 2] = (value shr 16 and 0xFF).toByte()
            header[offset + 3] = (value shr 24 and 0xFF).toByte()
        }
        putAscii(0, "RIFF")
        putInt(4, size)
        putAscii(8, "WAVE")
        putAscii(12, "fmt ")
        putInt(16, 16)
        putInt(20, 1)
        putInt(22, channels.toLong())
        putInt(24, sampleRate.toLong())
        putInt(28, byteRate.toLong())
        putInt(32, (channels * 2).toLong())
        putInt(34, 16)
        putAscii(36, "data")
        putInt(40, dataSize)
        return header
    }

    // ---- helpers ------------------------------------------------------------

    private fun resolve(raw: String): String? {
        val text = raw.trim()
        if (text.isEmpty()) return null
        if (text.startsWith("http://wxfile.open.weixin.qq.com/") || text.startsWith("wxfile://")) {
            return WechatFileSystem.resolveForServing(text, context, appId)?.path
        }
        if (text.startsWith("http://") || text.startsWith("https://")) return text
        return File(text).takeIf { it.isFile }?.path
    }

    private fun firstNonEmpty(vararg values: String): String =
        values.firstOrNull { it.isNotEmpty() } ?: ""

    private fun secondsToMilliseconds(value: Double): Long =
        (value * 1000.0).toLong().coerceAtLeast(0L)

    private fun ok(api: String): JSONObject = JSONObject().put("errMsg", "$api:ok")

    private fun fail(api: String, reason: String): JSONObject =
        JSONObject().put("errMsg", "$api:fail $reason")
}
