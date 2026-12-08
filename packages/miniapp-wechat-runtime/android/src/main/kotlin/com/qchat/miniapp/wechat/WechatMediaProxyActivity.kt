package com.qchat.miniapp.wechat

import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/**
 * The transparent activity that hosts one media pick.
 *
 * A Mini Program's `chooseImage` and friends arrive while the page WebView owns
 * the screen, so the picker cannot be launched with `onActivityResult` on the
 * Flutter activity. This library-owned activity is the caller instead: it shows
 * WeChat's album/camera choice when both sources are allowed, launches the
 * system picker or camera, copies the answer into the app temp dir and resolves
 * the pending bridge callback.
 *
 * Only the system pickers are used: no storage permission is requested, and the
 * camera app writes through a [FileProvider] URI, so no runtime permission is
 * needed on any supported API level.
 */
class WechatMediaProxyActivity : Activity() {
    private var request: WechatMediaPicker.Request? = null
    private var callback: ((JSONObject) -> Unit)? = null
    private var cameraFile: File? = null
    private var answered = false
    private var dialog: AlertDialog? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val id = intent.getStringExtra(EXTRA_REQUEST_ID) ?: return finishNow()
        val taken = WechatMediaPicker.take(id)
        if (taken == null) return finishNow()
        request = taken.first
        callback = taken.second
        // The manifest freezes the activity across rotation, so a non-null
        // state only means the process was recreated with a dead WebView.
        if (savedInstanceState != null) return cancelNow()

        val current = taken.first
        when {
            current.camera && !current.album -> openCamera(current)
            current.album && !current.camera -> openAlbum(current)
            else -> askSource(current)
        }
    }

    /** WeChat shows a source sheet when `sourceType` carries both values. */
    private fun askSource(current: WechatMediaPicker.Request) {
        // The activity theme is translucent and has no dialog theme of its own,
        // so an explicit one is required or the framework dialog throws while
        // resolving `alertDialogTheme`.
        dialog = AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setItems(arrayOf("拍摄", "从相册选择")) { _, which ->
                dialog = null
                if (which == 0) openCamera(current) else openAlbum(current)
            }
            .setOnCancelListener {
                dialog = null
                cancelNow()
            }
            .show()
    }

    private fun openAlbum(current: WechatMediaPicker.Request) {
        // API 33's photo picker is WeChat-like (a grid with multi-select) and
        // needs no permission. It can be missing on minimal ROMs, so a failed
        // launch falls back to the document picker.
        if (current.mode == WechatMediaPicker.Mode.IMAGE &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            tryLaunch(
                Intent(MediaStore.ACTION_PICK_IMAGES).apply {
                    putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, current.count)
                },
                REQ_PICK,
            )
        ) {
            return
        }
        launch(albumIntent(current), REQ_PICK)
    }

    private fun albumIntent(current: WechatMediaPicker.Request): Intent =
        when (current.mode) {
            WechatMediaPicker.Mode.IMAGE -> documentIntent("image/*", current.count)

            WechatMediaPicker.Mode.VIDEO -> documentIntent("video/*", current.count)

            WechatMediaPicker.Mode.MIX -> documentIntent("*/*", current.count).apply {
                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
            }

            WechatMediaPicker.Mode.FILE -> {
                val type = when (current.fileType) {
                    "image" -> "image/*"
                    "video" -> "video/*"
                    else -> "*/*"
                }
                documentIntent(type, current.count).apply {
                    val mimes = current.extensions.mapNotNull { extension ->
                        MimeTypeMap.getSingleton().getMimeTypeFromExtension(
                            extension.removePrefix(".").lowercase(),
                        )
                    }
                    if (mimes.isNotEmpty()) {
                        putExtra(Intent.EXTRA_MIME_TYPES, mimes.toTypedArray())
                    }
                }
            }
        }

    private fun documentIntent(type: String, count: Int): Intent =
        Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            this.type = type
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, count > 1)
        }

    private fun openCamera(current: WechatMediaPicker.Request) {
        // WeChat's camera has a photo/video switch that a system camera intent
        // cannot express, so only a video-only request records video; a mixed
        // `chooseMedia` takes a photo and leaves video to the album.
        val video = current.mode == WechatMediaPicker.Mode.VIDEO
        val file = File(tempDir(), "camera-${UUID.randomUUID()}" + if (video) ".mp4" else ".jpg")
        val uri = try {
            FileProvider.getUriForFile(this, mediaAuthority(), file)
        } catch (_: Exception) {
            return fail("camera unavailable")
        }
        val intent = Intent(if (video) MediaStore.ACTION_VIDEO_CAPTURE else MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (video) {
            intent.putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1)
            if (current.maxDuration > 0) {
                intent.putExtra(MediaStore.EXTRA_DURATION_LIMIT, current.maxDuration)
            }
        }
        cameraFile = file
        if (!tryLaunch(intent, REQ_CAMERA)) {
            file.delete()
            cameraFile = null
            fail("no camera")
        }
    }

    /** `startActivityForResult` with the "is there an app for this" answer. */
    private fun tryLaunch(intent: Intent, code: Int): Boolean {
        return try {
            startActivityForResult(intent, code)
            true
        } catch (_: ActivityNotFoundException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    private fun launch(intent: Intent, code: Int) {
        if (!tryLaunch(intent, code)) fail("no picker")
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val current = request ?: return
        if (resultCode != RESULT_OK) return cancelNow()
        if (requestCode == REQ_CAMERA) {
            val file = cameraFile
            if (file != null && file.isFile && file.length() > 0) {
                return complete(result(current, listOf(Chosen(file, file.name))))
            }
            // Some camera apps ignore EXTRA_OUTPUT and return the media URI.
            val uri = data?.data
            val chosen = uri?.let { chosenFromUri(it) }
            if (chosen == null) return fail("camera failed")
            return complete(result(current, listOf(chosen)))
        }

        val uris = collectUris(data)
        if (uris.isEmpty()) return fail("no file chosen")
        val chosen = ArrayList<Chosen>()
        for (uri in uris.take(current.count)) {
            val item = chosenFromUri(uri) ?: continue
            if (accepts(current, item)) chosen.add(item) else item.file.delete()
        }
        if (chosen.isEmpty()) return fail("read file failed")
        complete(result(current, chosen))
    }

    /** A wildcard picker can hand back a document; keep only what was asked for. */
    private fun accepts(current: WechatMediaPicker.Request, item: Chosen): Boolean =
        when (current.mode) {
            WechatMediaPicker.Mode.IMAGE -> kindOf(item) == "image"
            WechatMediaPicker.Mode.VIDEO -> kindOf(item) == "video"
            WechatMediaPicker.Mode.MIX -> kindOf(item) != "file"
            WechatMediaPicker.Mode.FILE -> {
                val kind = kindOf(item)
                val kindOk = when (current.fileType) {
                    "image" -> kind == "image"
                    "video" -> kind == "video"
                    "file" -> kind == "file"
                    else -> true
                }
                val extensionOk = current.extensions.isEmpty() ||
                    current.extensions.any { extension ->
                        val suffix = if (extension.startsWith(".")) extension else ".$extension"
                        item.name.endsWith(suffix, ignoreCase = true)
                    }
                kindOk && extensionOk
            }
        }

    private fun collectUris(data: Intent?): List<Uri> {
        if (data == null) return emptyList()
        val clip = data.clipData
        if (clip != null) {
            return (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
        }
        return listOfNotNull(data.data)
    }

    private fun chosenFromUri(uri: Uri): Chosen? {
        val name = displayName(uri) ?: "file"
        val file = copyToTemp(uri, name) ?: return null
        return Chosen(file, name)
    }

    private fun copyToTemp(uri: Uri, name: String): File? {
        val mime = try {
            contentResolver.getType(uri)
        } catch (_: Exception) {
            null
        }
        val extension = extensionFor(name, mime)
        val out = File(tempDir(), UUID.randomUUID().toString() + extension)
        return try {
            val input = contentResolver.openInputStream(uri) ?: return null
            input.use { source ->
                out.outputStream().use { target -> source.copyTo(target) }
            }
            out.takeIf { it.isFile && it.length() > 0 }
        } catch (_: Exception) {
            out.delete()
            null
        }
    }

    private fun displayName(uri: Uri): String? {
        return try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { cursor ->
                    if (!cursor.moveToFirst()) return null
                    val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (index < 0) null else cursor.getString(index)
                }
        } catch (_: Exception) {
            null
        }
    }

    private fun extensionFor(name: String, mime: String?): String {
        val fromName = name.substringAfterLast('.', "")
            .lowercase()
            .filter { it.isLetterOrDigit() }
        if (fromName.isNotEmpty() && fromName.length <= 5) return ".$fromName"
        val fromMime = mime?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) }
        if (!fromMime.isNullOrEmpty()) return ".$fromMime"
        return ".bin"
    }

    // ---- result shapes ------------------------------------------------------

    private class Chosen(val file: File, val name: String)

    private fun result(
        current: WechatMediaPicker.Request,
        chosen: List<Chosen>,
    ): JSONObject = when (current.api) {
        "chooseImage" -> chooseImageResult(current, chosen)
        "chooseMedia" -> chooseMediaResult(current, chosen)
        "chooseVideo" -> chooseVideoResult(current, chosen.first())
        "chooseMessageFile" -> messageFileResult(current, chosen)
        else -> JSONObject().put("errMsg", "${current.api}:fail unsupported")
    }

    private fun chooseImageResult(
        current: WechatMediaPicker.Request,
        chosen: List<Chosen>,
    ): JSONObject {
        val paths = JSONArray()
        val files = JSONArray()
        for (item in chosen) {
            val url = url(item.file)
            paths.put(url)
            files.put(JSONObject().put("path", url).put("size", item.file.length()))
        }
        return JSONObject()
            .put("errMsg", "${current.api}:ok")
            .put("tempFilePaths", paths)
            .put("tempFiles", files)
    }

    private fun chooseMediaResult(
        current: WechatMediaPicker.Request,
        chosen: List<Chosen>,
    ): JSONObject {
        val files = JSONArray()
        var hasImage = false
        var hasVideo = false
        for (item in chosen) {
            val url = url(item.file)
            val kind = kindOf(item)
            if (kind == "video") hasVideo = true else hasImage = true
            val entry = JSONObject()
                .put("tempFilePath", url)
                .put("size", item.file.length())
                .put("fileType", kind)
            if (kind == "video") {
                val meta = videoMeta(item.file)
                entry.put("duration", meta.duration)
                entry.put("width", meta.width)
                entry.put("height", meta.height)
            } else {
                val bounds = imageBounds(item.file)
                entry.put("duration", 0)
                entry.put("width", bounds.first)
                entry.put("height", bounds.second)
            }
            files.put(entry)
        }
        val type = when {
            hasImage && hasVideo -> "mix"
            hasVideo -> "video"
            else -> "image"
        }
        return JSONObject()
            .put("errMsg", "${current.api}:ok")
            .put("type", type)
            .put("tempFiles", files)
    }

    private fun chooseVideoResult(
        current: WechatMediaPicker.Request,
        item: Chosen,
    ): JSONObject {
        val meta = videoMeta(item.file)
        return JSONObject()
            .put("errMsg", "${current.api}:ok")
            .put("tempFilePath", url(item.file))
            .put("duration", meta.duration)
            .put("size", item.file.length())
            .put("width", meta.width)
            .put("height", meta.height)
    }

    private fun messageFileResult(
        current: WechatMediaPicker.Request,
        chosen: List<Chosen>,
    ): JSONObject {
        val files = JSONArray()
        for (item in chosen) {
            files.put(
                JSONObject()
                    .put("path", url(item.file))
                    .put("name", item.name)
                    .put("size", item.file.length())
                    .put("type", kindOf(item))
                    .put("time", System.currentTimeMillis() / 1000),
            )
        }
        return JSONObject()
            .put("errMsg", "${current.api}:ok")
            .put("tempFiles", files)
    }

    // ---- metadata -----------------------------------------------------------

    private class VideoMeta(val duration: Double, val width: Int, val height: Int)

    private fun videoMeta(file: File): VideoMeta {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(file.absolutePath)
            val duration = retriever
                .extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                ?.toDoubleOrNull() ?: 0.0
            val width = retriever
                .extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
                ?.toIntOrNull() ?: 0
            val height = retriever
                .extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
                ?.toIntOrNull() ?: 0
            VideoMeta(duration / 1000.0, width, height)
        } catch (_: Exception) {
            VideoMeta(0.0, 0, 0)
        } finally {
            try {
                retriever.release()
            } catch (_: Exception) {
                // Already released.
            }
        }
    }

    private fun imageBounds(file: File): Pair<Int, Int> {
        return try {
            val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.absolutePath, options)
            options.outWidth.coerceAtLeast(0) to options.outHeight.coerceAtLeast(0)
        } catch (_: Exception) {
            0 to 0
        }
    }

    private fun kindOf(item: Chosen): String {
        val extension = item.file.extension.lowercase()
        val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension)
            ?: return "file"
        return when {
            mime.startsWith("image/") -> "image"
            mime.startsWith("video/") -> "video"
            else -> "file"
        }
    }

    // ---- plumbing -----------------------------------------------------------

    private fun tempDir(): File = WechatRuntimeAssets.tempDir(this)

    private fun url(file: File): String = WechatRuntimeAssets.tempUrl(file.name)

    private fun mediaAuthority(): String = "$packageName.qchat.media"

    private fun complete(result: JSONObject) {
        if (answered) return
        answered = true
        callback?.invoke(result)
        finishNow()
    }

    private fun cancelNow() = complete(WechatMediaPicker.cancel(api()))

    private fun fail(reason: String) = complete(WechatMediaPicker.failure(api(), reason))

    private fun api(): String = request?.api ?: "chooseImage"

    private fun finishNow() {
        dialog?.dismiss()
        dialog = null
        super.finish()
        overridePendingTransition(0, 0)
    }

    override fun onDestroy() {
        // The proxy was killed (or backed out) before answering: unblock the
        // page instead of leaving the success/fail callbacks pending forever.
        if (!answered) {
            answered = true
            callback?.invoke(WechatMediaPicker.cancel(api()))
        }
        cameraFile = null
        callback = null
        super.onDestroy()
    }

    companion object {
        const val EXTRA_REQUEST_ID = "qchat.miniapp.media.request"

        private const val REQ_PICK = 1001
        private const val REQ_CAMERA = 1002
    }
}
