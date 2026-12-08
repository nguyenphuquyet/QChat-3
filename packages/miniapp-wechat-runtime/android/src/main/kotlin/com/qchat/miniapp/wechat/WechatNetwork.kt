package com.qchat.miniapp.wechat

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * The real network layer behind `wx.request`, `wx.uploadFile` and
 * `wx.downloadFile`.
 *
 * The Base Library never performs a request from JavaScript: `wx.request`
 * serialises the call and invokes `createRequestTask`, then waits for a
 * `onRequestTaskStateChange` publish carrying the task id it received. This
 * class answers that contract with a real `HttpURLConnection` per task:
 *
 * - `create...Task` returns `{errMsg: "create...Task:ok", <type>TaskId}` at
 *   once, before the request runs;
 * - `operate...Task` with `operationType: "abort"` disconnects the socket;
 * - completion publishes `state: "success" | "fail"`, and downloads/uploads
 *   also publish `state: "progressUpdate"`.
 *
 * The create reply's `errMsg` prefix matters: `WAService.js` routes an invoke
 * answer through `Z(result, api, ...)`, which only calls `success` when the
 * message starts with `<api>:ok`. A bare `requestTaskId` would be ignored.
 */
internal class WechatNetwork(
    private val context: Context,
    private val publish: (String, JSONObject) -> Unit,
) {
    enum class Kind(
        val apiName: String,
        val taskKey: String,
        val event: String,
        val successMessage: String,
    ) {
        REQUEST("request", "requestTaskId", "onRequestTaskStateChange", "request:ok"),
        DOWNLOAD(
            "downloadFile",
            "downloadTaskId",
            "onDownloadTaskStateChange",
            "downloadFile:ok",
        ),
        UPLOAD("uploadFile", "uploadTaskId", "onUploadTaskStateChange", "uploadFile:ok"),
    }

    private class Task(val id: String, val kind: Kind) {
        val cancelled = AtomicBoolean(false)
        val settled = AtomicBoolean(false)

        @Volatile
        var connection: HttpURLConnection? = null

        @Volatile
        var future: Future<*>? = null

        @Volatile
        var lastProgressAt = 0L

        @Volatile
        var uploadBody: File? = null

        fun settle(): Boolean = settled.compareAndSet(false, true)
    }

    private val tasks = ConcurrentHashMap<String, Task>()
    private val nextId = AtomicLong(1)
    private val executor: ExecutorService = Executors.newCachedThreadPool()
    private val disposed = AtomicBoolean(false)

    /** `createRequestTask` / `createDownloadTask` / `createUploadTask`. */
    fun create(kind: Kind, api: String, args: JSONObject): JSONObject {
        if (disposed.get()) {
            return JSONObject().put("errMsg", "$api:fail runtime disposed")
        }
        // A missing upload file is a create-time error, like WeChat: the task
        // would only fail after a round trip and the user's fail callback wants
        // to hear about it immediately.
        if (kind == Kind.UPLOAD) {
            val file = resolveUploadFile(args.optString("filePath"))
                ?: return JSONObject().put("errMsg", "$api:fail file not found")
            val multipart = buildMultipart(args, file)
                ?: return JSONObject().put("errMsg", "$api:fail parameter error")
            val id = nextId.getAndIncrement().toString()
            val task = Task(id, kind)
            task.uploadBody = multipart.first
            tasks[id] = task
            task.future = executor.submit {
                runUpload(task, args, multipart.first, multipart.second, multipart.third)
            }
            return JSONObject().put("errMsg", "$api:ok").put(kind.taskKey, id)
        }
        if (!isHttpUrl(args.optString("url"))) {
            return JSONObject().put("errMsg", "$api:fail invalid url")
        }
        val id = nextId.getAndIncrement().toString()
        val task = Task(id, kind)
        tasks[id] = task
        task.future = executor.submit {
            if (kind == Kind.REQUEST) {
                runRequest(task, args)
            } else {
                runDownload(task, args)
            }
        }
        return JSONObject().put("errMsg", "$api:ok").put(kind.taskKey, id)
    }

    /** `operateRequestTask` / `operateDownloadTask` / `operateUploadTask`. */
    fun operate(api: String, args: JSONObject): JSONObject {
        val kind = when (api) {
            "operateRequestTask" -> Kind.REQUEST
            "operateDownloadTask" -> Kind.DOWNLOAD
            "operateUploadTask" -> Kind.UPLOAD
            else -> null
        } ?: return JSONObject().put("errMsg", "$api:fail unsupported task")
        if (args.optString("operationType") != "abort") {
            return JSONObject().put("errMsg", "$api:ok")
        }
        val id = args.opt(kind.taskKey)?.toString().orEmpty()
        val task = tasks[id]
        if (task != null) {
            task.cancelled.set(true)
            try {
                task.connection?.disconnect()
            } catch (_: Exception) {
                // The socket may already be closed.
            }
            task.future?.cancel(true)
        }
        return JSONObject().put("errMsg", "$api:ok")
    }

    fun dispose() {
        if (!disposed.compareAndSet(false, true)) return
        for (task in tasks.values) {
            task.cancelled.set(true)
            try {
                task.connection?.disconnect()
            } catch (_: Exception) {
                // Best effort while tearing the runtime down.
            }
            task.future?.cancel(true)
            task.uploadBody?.delete()
        }
        tasks.clear()
        executor.shutdownNow()
    }

    // ---- request ------------------------------------------------------------

    private fun runRequest(task: Task, args: JSONObject) {
        var connection: HttpURLConnection? = null
        try {
            val method = args.optString("method", "GET").uppercase().ifEmpty { "GET" }
            val body = args.optString("data")
            connection = open(args, method)
            task.connection = connection
            if (task.cancelled.get()) {
                task.fail("abort")
                return
            }
            if (method != "GET" && method != "HEAD" && body.isNotEmpty()) {
                val bytes = body.toByteArray(Charsets.UTF_8)
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.outputStream.use { it.write(bytes) }
            }
            val response = readResponse(connection)
            val payload = JSONObject()
                .put(task.kind.taskKey, task.id)
                .put("state", "success")
                .put("errMsg", task.kind.successMessage)
                .put("statusCode", response.status)
                .put("header", response.headers)
            val responseType = args.optString("responseType").lowercase()
            if (responseType == "arraybuffer") {
                // `WAService.js` unpacks `__nativeBuffers__` back into an
                // ArrayBuffer before the success handler sees it.
                payload.put(
                    "__nativeBuffers__",
                    JSONArray().put(
                        JSONObject()
                            .put("key", "data")
                            .put("base64", base64(response.body)),
                    ),
                )
            } else {
                payload.put("data", String(response.body, Charsets.UTF_8))
            }
            if (task.settle()) publish(task.kind.event, payload)
        } catch (error: Throwable) {
            task.fail(if (task.cancelled.get()) "abort" else failureMessage(error))
        } finally {
            try {
                connection?.disconnect()
            } catch (_: Exception) {
                // Already disconnected.
            }
            tasks.remove(task.id, task)
        }
    }

    // ---- download -----------------------------------------------------------

    private fun runDownload(task: Task, args: JSONObject) {
        var connection: HttpURLConnection? = null
        var partial: File? = null
        try {
            connection = open(args, "GET")
            task.connection = connection
            if (task.cancelled.get()) {
                task.fail("abort")
                return
            }
            val status = connection.responseCode
            val headers = responseHeaders(connection)
            val stream: InputStream =
                (if (status >= 400) connection.errorStream else connection.inputStream)
                    ?: throw IOException("empty response")
            val extension = extensionFor(connection.contentType, args.optString("url"))
            val name = "download-${UUID.randomUUID()}.$extension"
            val file = File(WechatRuntimeAssets.tempDir(context), name)
            partial = file
            val total = connection.contentLength.toLong()
            var written = 0L
            FileOutputStream(file).use { output ->
                stream.use { input ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        if (task.cancelled.get()) throw IOException("abort")
                        val count = input.read(buffer)
                        if (count < 0) break
                        output.write(buffer, 0, count)
                        written += count
                        publishProgress(task, written, total)
                    }
                }
            }
            val payload = JSONObject()
                .put(task.kind.taskKey, task.id)
                .put("state", "success")
                .put("errMsg", task.kind.successMessage)
                .put("statusCode", status)
                .put("header", headers)
                .put("tempFilePath", WechatRuntimeAssets.tempUrl(name))
                .put("dataLength", written)
            if (task.settle()) publish(task.kind.event, payload)
        } catch (error: Throwable) {
            partial?.delete()
            task.fail(if (task.cancelled.get()) "abort" else failureMessage(error))
        } finally {
            try {
                connection?.disconnect()
            } catch (_: Exception) {
                // Already disconnected.
            }
            tasks.remove(task.id, task)
        }
    }

    // ---- upload -------------------------------------------------------------

    private fun runUpload(
        task: Task,
        args: JSONObject,
        body: File,
        length: Long,
        contentType: String,
    ) {
        var connection: HttpURLConnection? = null
        try {
            connection = open(args, "POST")
            task.connection = connection
            connection.setRequestProperty("Content-Type", contentType)
            connection.setFixedLengthStreamingMode(length)
            if (task.cancelled.get()) {
                task.fail("abort")
                return
            }
            var sent = 0L
            connection.outputStream.use { output ->
                FileInputStream(body).use { input ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        if (task.cancelled.get()) throw IOException("abort")
                        val count = input.read(buffer)
                        if (count < 0) break
                        output.write(buffer, 0, count)
                        sent += count
                        publishUploadProgress(task, sent, length)
                    }
                }
            }
            val response = readResponse(connection)
            val payload = JSONObject()
                .put(task.kind.taskKey, task.id)
                .put("state", "success")
                .put("errMsg", task.kind.successMessage)
                .put("statusCode", response.status)
                .put("header", response.headers)
                .put("data", String(response.body, Charsets.UTF_8))
            if (task.settle()) publish(task.kind.event, payload)
        } catch (error: Throwable) {
            task.fail(if (task.cancelled.get()) "abort" else failureMessage(error))
        } finally {
            try {
                connection?.disconnect()
            } catch (_: Exception) {
                // Already disconnected.
            }
            body.delete()
            task.uploadBody = null
            tasks.remove(task.id, task)
        }
    }

    // ---- shared -------------------------------------------------------------

    private data class Response(
        val status: Int,
        val headers: JSONObject,
        val body: ByteArray,
    )

    private fun open(args: JSONObject, method: String): HttpURLConnection {
        val url = args.optString("url")
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.requestMethod = method
        connection.instanceFollowRedirects = true
        connection.useCaches = args.optBoolean("enableCache", false)
        val timeout = args.optInt("timeout", 0)
        if (timeout > 0) {
            connection.connectTimeout = timeout
            connection.readTimeout = timeout
        } else {
            connection.connectTimeout = DEFAULT_TIMEOUT_MS
            connection.readTimeout = DEFAULT_TIMEOUT_MS
        }
        applyHeaders(connection, args.optJSONObject("header"))
        return connection
    }

    private fun readResponse(connection: HttpURLConnection): Response {
        val status = connection.responseCode
        val headers = responseHeaders(connection)
        val stream: InputStream? = if (status >= 400) {
            connection.errorStream
        } else {
            connection.inputStream
        }
        val body = stream?.use { readAll(it) } ?: ByteArray(0)
        return Response(status, headers, body)
    }

    private fun responseHeaders(connection: HttpURLConnection): JSONObject {
        val headers = JSONObject()
        for ((name, values) in connection.headerFields) {
            if (name.isNullOrEmpty() || values.isNullOrEmpty()) continue
            if (values.size == 1) {
                headers.put(name, values[0] ?: "")
            } else {
                val array = JSONArray()
                for (value in values) {
                    if (value != null) array.put(value)
                }
                headers.put(name, array)
            }
        }
        return headers
    }

    private fun applyHeaders(connection: HttpURLConnection, header: JSONObject?) {
        header ?: return
        val keys = header.keys()
        while (keys.hasNext()) {
            val name = keys.next()
            if (name.lowercase() in RESTRICTED_HEADERS) continue
            val value = header.opt(name)
            if (value == null || value === JSONObject.NULL) continue
            connection.setRequestProperty(name, headerValue(value))
        }
    }

    private fun headerValue(value: Any?): String = when (value) {
        is JSONArray -> (0 until value.length())
            .mapNotNull { index -> value.opt(index)?.takeUnless { it === JSONObject.NULL } }
            .joinToString(", ") { it.toString() }
        else -> value?.toString().orEmpty()
    }

    private fun publishProgress(task: Task, written: Long, total: Long) {
        val now = System.currentTimeMillis()
        if (now - task.lastProgressAt < PROGRESS_INTERVAL_MS) return
        task.lastProgressAt = now
        val progress = if (total > 0) ((written * 100) / total).toInt().coerceIn(0, 100) else 0
        publish(
            task.kind.event,
            JSONObject()
                .put(task.kind.taskKey, task.id)
                .put("state", "progressUpdate")
                .put("progress", progress)
                .put("totalBytesWritten", written)
                .put("totalBytesExpectedToWrite", total),
        )
    }

    private fun publishUploadProgress(task: Task, sent: Long, total: Long) {
        val now = System.currentTimeMillis()
        if (now - task.lastProgressAt < PROGRESS_INTERVAL_MS) return
        task.lastProgressAt = now
        val progress = if (total > 0) ((sent * 100) / total).toInt().coerceIn(0, 100) else 0
        publish(
            task.kind.event,
            JSONObject()
                .put(task.kind.taskKey, task.id)
                .put("state", "progressUpdate")
                .put("progress", progress)
                .put("totalBytesSent", sent)
                .put("totalBytesExpectedToSend", total),
        )
    }

    private fun Task.fail(reason: String) {
        if (!settle()) return
        publish(
            kind.event,
            JSONObject()
                .put(kind.taskKey, id)
                .put("state", "fail")
                .put("errMsg", "${kind.apiName}:fail $reason"),
        )
    }

    private fun isHttpUrl(url: String): Boolean = try {
        val scheme = URL(url).protocol.lowercase()
        scheme == "http" || scheme == "https"
    } catch (_: Exception) {
        false
    }

    private fun failureMessage(error: Throwable): String {
        val message = error.message?.trim().orEmpty()
        if (error is java.net.SocketTimeoutException) return "timeout"
        if (message.isEmpty()) return error.javaClass.simpleName
        return message.replace('\n', ' ').take(300)
    }

    private fun readAll(input: InputStream): ByteArray {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(64 * 1024)
        var total = 0
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            total += count
            // A runaway response would otherwise exhaust the service heap.
            if (total > MAX_RESPONSE_BYTES) throw IOException("response too large")
            output.write(buffer, 0, count)
        }
        return output.toByteArray()
    }

    private fun base64(bytes: ByteArray): String =
        android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)

    // ---- multipart ----------------------------------------------------------

    /**
     * Build the multipart body in a temp file so a large upload never sits in
     * the service heap. Returns the body, its length and the Content-Type.
     */
    private fun buildMultipart(
        args: JSONObject,
        file: File,
    ): Triple<File, Long, String>? {
        val boundary = "----QChatBoundary" + UUID.randomUUID().toString().replace("-", "")
        val field = args.optString("name").ifEmpty { "file" }
        val formData = args.optJSONObject("formData")
        val prefix = StringBuilder()
        if (formData != null) {
            val keys = formData.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                val value = fieldText(formData.opt(key)) ?: continue
                prefix.append("--").append(boundary).append("\r\n")
                prefix.append("Content-Disposition: form-data; name=\"")
                    .append(escapeQuotes(key)).append("\"\r\n\r\n")
                prefix.append(value).append("\r\n")
            }
        }
        prefix.append("--").append(boundary).append("\r\n")
        prefix.append("Content-Disposition: form-data; name=\"")
            .append(escapeQuotes(field)).append("\"; filename=\"")
            .append(escapeQuotes(file.name)).append("\"\r\n")
        prefix.append("Content-Type: ").append(mimeType(file.name)).append("\r\n\r\n")
        val suffix = "\r\n--$boundary--\r\n"
        val prefixBytes = prefix.toString().toByteArray(Charsets.UTF_8)
        val suffixBytes = suffix.toByteArray(Charsets.UTF_8)
        val body = File(WechatRuntimeAssets.tempDir(context), "upload-${UUID.randomUUID()}.body")
        return try {
            FileOutputStream(body).use { output ->
                output.write(prefixBytes)
                FileInputStream(file).use { input ->
                    input.copyTo(output, 64 * 1024)
                }
                output.write(suffixBytes)
            }
            Triple(
                body,
                prefixBytes.size.toLong() + file.length() + suffixBytes.size,
                "multipart/form-data; boundary=$boundary",
            )
        } catch (_: Exception) {
            body.delete()
            null
        }
    }

    /**
     * Resolve the page-facing temp URL back to the cache file. The file system
     * manager will add `wxfile://` to this once it exists; today the pickers,
     * camera and downloads all return the same page-origin temp URL.
     */
    private fun resolveUploadFile(path: String): File? {
        if (path.isEmpty()) return null
        val tempPrefix = WechatRuntimeAssets.SCHEME + "://" +
            WechatRuntimeAssets.DOMAIN + WechatRuntimeAssets.TEMP_PREFIX
        if (path.startsWith(tempPrefix)) {
            val name = decodePath(path.removePrefix(tempPrefix)) ?: return null
            if (name.contains('/') || name.contains('\\') || name.startsWith(".")) return null
            return File(WechatRuntimeAssets.tempDir(context), name).takeIf { it.isFile }
        }
        if (path.startsWith("file://")) {
            return try {
                File(URL(path).toURI()).takeIf { it.isFile }
            } catch (_: Exception) {
                null
            }
        }
        return if (path.startsWith("/")) {
            File(path).takeIf { it.isFile }
        } else {
            null
        }
    }

    private fun decodePath(value: String): String? = try {
        java.net.URLDecoder.decode(value.replace("+", "%2B"), Charsets.UTF_8.name())
    } catch (_: IllegalArgumentException) {
        null
    }

    private fun fieldText(value: Any?): String? = when (value) {
        null, JSONObject.NULL -> null
        is String -> value
        else -> value.toString()
    }

    private fun escapeQuotes(value: String): String =
        value.replace("\\", "\\\\").replace("\"", "\\\"")

    private fun extensionFor(contentType: String?, url: String): String {
        val type = contentType?.substringBefore(';')?.trim()?.lowercase()
        val fromType = when (type) {
            "image/jpeg" -> "jpg"
            "image/png" -> "png"
            "image/gif" -> "gif"
            "image/webp" -> "webp"
            "image/svg+xml" -> "svg"
            "audio/mpeg" -> "mp3"
            "audio/wav", "audio/x-wav" -> "wav"
            "audio/mp4", "audio/aac" -> "m4a"
            "video/mp4" -> "mp4"
            "video/webm" -> "webm"
            "application/pdf" -> "pdf"
            "application/json" -> "json"
            "text/plain" -> "txt"
            else -> null
        }
        if (fromType != null) return fromType
        val name = url.substringBefore('?').substringAfterLast('/')
        val extension = name.substringAfterLast('.', "").lowercase()
        return if (extension.length in 1..5 && extension.all { it.isLetterOrDigit() }) {
            extension
        } else {
            "bin"
        }
    }

    private fun mimeType(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "gif" -> "image/gif"
        "webp" -> "image/webp"
        "svg" -> "image/svg+xml"
        "bmp" -> "image/bmp"
        "ico" -> "image/x-icon"
        "heic" -> "image/heic"
        "heif" -> "image/heif"
        "avif" -> "image/avif"
        "mp3" -> "audio/mpeg"
        "wav" -> "audio/wav"
        "m4a" -> "audio/mp4"
        "aac" -> "audio/aac"
        "ogg" -> "audio/ogg"
        "flac" -> "audio/flac"
        "mp4" -> "video/mp4"
        "webm" -> "video/webm"
        "mov" -> "video/quicktime"
        "json" -> "application/json"
        "txt" -> "text/plain"
        "pdf" -> "application/pdf"
        else -> "application/octet-stream"
    }

    private companion object {
        const val DEFAULT_TIMEOUT_MS = 60_000
        const val PROGRESS_INTERVAL_MS = 150L
        // 32 MiB is far above any Mini Program JSON payload; an unbounded
        // response would risk the service WebView's heap.
        const val MAX_RESPONSE_BYTES = 32 * 1024 * 1024
        val RESTRICTED_HEADERS = setOf(
            "content-length",
            "connection",
            "host",
            "transfer-encoding",
            "upgrade",
        )
    }
}
