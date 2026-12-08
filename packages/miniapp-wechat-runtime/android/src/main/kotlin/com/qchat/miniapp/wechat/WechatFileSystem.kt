package com.qchat.miniapp.wechat

import android.content.Context
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.UUID

/**
 * The real file system behind `wx.getFileSystemManager()` and the
 * `wx.saveFile` family.
 *
 * The Base Library keeps the API shape and the permission checks in JS and
 * calls a native method per operation (`readFileSync`, `mkdirSync`, ...). Every
 * method answers with an object whose `errMsg` starts with `<api>:ok` or
 * `<api>:fail`, which is the completion funnel (`Z()`) the runtime reads.
 *
 * Layout of the per-app sandbox:
 *
 * ```
 * <filesDir>/wechat-fs/<appId>/usr/          -> wxfile://usr   (USER_DATA_PATH)
 * <filesDir>/wechat-fs/<appId>/usr/saved/    -> wx.saveFile destination
 * <cacheDir>/wechat-tmp/                     -> wxfile://tmp   (shared with media)
 * ```
 *
 * `wx.downloadFile`/`wx.chooseImage` hand out page-origin URLs
 * (`https://appassets.androidplatform.net/wechat-tmp/<name>`); those are
 * accepted as temp paths too so a picked file can be saved or read without a
 * translation step.
 */
internal class WechatFileSystem(
    context: Context,
    appId: String,
) {
    private val lock = Any()
    private val userRoot = userDirectory(context, appId)
    private val savedRoot = File(userRoot, SAVED_DIR).apply { mkdirs() }
    private val tempRoot = WechatRuntimeAssets.tempDir(context)

    private class Handle(
        val file: File,
        val stream: RandomAccessFile,
        val append: Boolean,
    )

    private val handles = LinkedHashMap<String, Handle>()
    private var nextFd = 1L

    private data class Located(val root: File, val relative: String)

    init {
        userRoot.mkdirs()
        tempRoot.mkdirs()
    }

    /** Close every descriptor this app left open. */
    fun dispose() {
        synchronized(lock) {
            for (handle in handles.values) {
                runCatching { handle.stream.close() }
            }
            handles.clear()
        }
    }

    /**
     * Answer one file-system invoke, or nil when [api] is not a file-system
     * API. Called from both the service and the view dispatchers.
     */
    fun handle(api: String, args: JSONObject): JSONObject? {
        if (api !in APIS) return null
        // ArrayBuffers arrive packed as `__nativeBuffers__`; pull them out
        // before the JSON shape is inspected.
        val buffers = WechatBuffers.unpack(args)
        synchronized(lock) {
            return when (api) {
                "readFile", "readFileSync" -> readFile(api, args)
                "writeFile", "writeFileSync" -> writeFile(api, args, buffers, append = false)
                "appendFile", "appendFileSync",
                "fs_appendFile", "fs_appendFileSync" ->
                    writeFile(api, args, buffers, append = true)

                "mkdir", "mkdirSync" -> mkdir(api, args)
                "rmdir", "rmdirSync" -> rmdir(api, args)
                "readdir", "readdirSync" -> readdir(api, args)
                "access", "accessSync" -> access(api, args)
                "unlink", "unlinkSync" -> unlink(api, args)
                "stat", "statSync" -> stat(api, args)
                "copyFile", "copyFileSync", "fs_copyFile", "fs_copyFileSync" ->
                    copyFile(api, args)
                "rename", "renameSync", "fs_rename", "fs_renameSync" ->
                    rename(api, args)
                "saveFile", "saveFileSync" -> saveFile(api, args)
                "getSavedFileList" -> savedFileList(api)
                "getSavedFileInfo" -> savedFileInfo(api, args)
                "removeSavedFile" -> removeSavedFile(api, args)
                "getFileInfo" -> fileInfo(api, args)
                "open", "openSync" -> open(api, args)
                "close", "closeSync" -> close(api, args)
                "fstat", "fstatSync" -> fstat(api, args)
                "truncate", "truncateSync" -> truncate(api, args)
                "ftruncate", "ftruncateSync" -> ftruncate(api, args)
                "read", "readSync" -> read(api, args)
                "write", "writeSync" -> write(api, args, buffers)
                "qchatFsRead" -> shimRead(api, args)
                else -> null
            }
        }
    }

    // ---- read / write -------------------------------------------------------

    private fun readFile(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("filePath")) ?: return fail(api, NO_FILE)
        if (!file.isFile) return fail(api, NO_FILE)
        val position = number(args, "position") ?: 0L
        val length = number(args, "length") ?: -1L
        val bytes = try {
            readBytes(file, position, length)
        } catch (_: Exception) {
            return fail(api, "read failed")
        }
        val encoding = args.optString("encoding")
        return if (encoding.isEmpty()) {
            JSONObject()
                .put("errMsg", "$api:ok")
                .put("__nativeBuffers__", buffer("data", bytes))
        } else {
            JSONObject()
                .put("errMsg", "$api:ok")
                .put("data", decode(bytes, encoding))
        }
    }

    private fun writeFile(
        api: String,
        args: JSONObject,
        buffers: Map<String, ByteArray>,
        append: Boolean,
    ): JSONObject {
        val (_, file) = resolve(api, args.optString("filePath")) ?: return fail(api, NO_FILE)
        if (file.isDirectory) return fail(api, "is a directory")
        val parent = file.parentFile
        if (parent == null || !parent.isDirectory) return fail(api, NO_FILE)
        val data = buffers["data"] ?: encode(args.opt("data"), args.optString("encoding"))
            ?: return fail(api, "parameter error")
        return try {
            if (append) {
                FileOutputStream(file, true).use { it.write(data) }
            } else {
                file.writeBytes(data)
            }
            ok(api)
        } catch (_: Exception) {
            fail(api, "write failed")
        }
    }

    // ---- directories --------------------------------------------------------

    private fun mkdir(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("dirPath")) ?: return fail(api, NO_FILE)
        if (file.isDirectory) {
            return if (args.optBoolean("recursive")) ok(api) else fail(api, "file already exists")
        }
        if (file.exists()) return fail(api, "file already exists")
        val created = if (args.optBoolean("recursive")) file.mkdirs() else file.mkdir()
        return if (created) ok(api) else fail(api, NO_FILE)
    }

    private fun rmdir(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("dirPath")) ?: return fail(api, NO_FILE)
        if (!file.exists()) return fail(api, NO_FILE)
        if (!file.isDirectory) return fail(api, "not a directory")
        if (file == userRoot) return fail(api, "permission denied")
        val deleted = if (args.optBoolean("recursive")) file.deleteRecursively() else file.delete()
        return if (deleted) ok(api) else fail(api, "directory not empty")
    }

    private fun readdir(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("dirPath")) ?: return fail(api, NO_FILE)
        if (!file.isDirectory) return fail(api, NO_FILE)
        val names = file.list()?.sorted() ?: emptyArray()
        val files = JSONArray()
        for (name in names) files.put(name)
        return JSONObject().put("errMsg", "$api:ok").put("files", files)
    }

    // ---- metadata ------------------------------------------------------------

    private fun access(api: String, args: JSONObject): JSONObject {
        val path = args.optString("path").ifEmpty { args.optString("filePath") }
        val resolved = resolve(api, path) ?: return fail(api, NO_FILE)
        return if (resolved.second.exists()) ok(api) else fail(api, NO_FILE)
    }

    private fun unlink(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("filePath")) ?: return fail(api, NO_FILE)
        if (!file.exists()) return fail(api, NO_FILE)
        if (file.isDirectory) return fail(api, "is a directory")
        return if (file.delete()) ok(api) else fail(api, "delete failed")
    }

    private fun stat(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("path")) ?: return fail(api, NO_FILE)
        if (!file.exists()) return fail(api, NO_FILE)
        return ok(api).withStats(file)
    }

    private fun copyFile(api: String, args: JSONObject): JSONObject {
        val (_, source) = resolve(api, args.optString("srcPath")) ?: return fail(api, NO_FILE)
        val (_, destination) = resolve(api, args.optString("destPath"))
            ?: return fail(api, NO_FILE)
        if (!source.isFile) return fail(api, NO_FILE)
        if (destination.isDirectory) return fail(api, "is a directory")
        val parent = destination.parentFile
        if (parent == null || !parent.isDirectory) return fail(api, NO_FILE)
        return try {
            source.copyTo(destination, overwrite = true)
            ok(api)
        } catch (_: Exception) {
            fail(api, "copy failed")
        }
    }

    private fun rename(api: String, args: JSONObject): JSONObject {
        val (_, source) = resolve(api, args.optString("oldPath")) ?: return fail(api, NO_FILE)
        val (_, destination) = resolve(api, args.optString("newPath"))
            ?: return fail(api, NO_FILE)
        if (!source.exists()) return fail(api, NO_FILE)
        val parent = destination.parentFile
        if (parent == null || !parent.isDirectory) return fail(api, NO_FILE)
        if (source.renameTo(destination)) return ok(api)
        return try {
            source.copyTo(destination, overwrite = true)
            if (source.delete()) ok(api) else fail(api, "rename failed")
        } catch (_: Exception) {
            fail(api, "rename failed")
        }
    }

    private fun fileInfo(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("filePath")) ?: return fail(api, NO_FILE)
        if (!file.isFile) return fail(api, NO_FILE)
        val algorithm = args.optString("digestAlgorithm")
        val result = JSONObject().put("errMsg", "$api:ok").put("size", file.length())
        if (algorithm.isNotEmpty()) {
            val digest = try {
                MessageDigest.getInstance(
                    when (algorithm.lowercase()) {
                        "sha1" -> "SHA-1"
                        else -> "MD5"
                    },
                )
            } catch (_: Exception) {
                return fail(api, "invalid digest algorithm")
            }
            file.inputStream().use { input ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    digest.update(buffer, 0, count)
                }
            }
            result.put("digest", digest.digest().joinToString("") { "%02x".format(it) })
        }
        return result
    }

    // ---- saved files ---------------------------------------------------------

    private fun saveFile(api: String, args: JSONObject): JSONObject {
        val (_, source) = resolve(api, args.optString("tempFilePath"))
            ?: return fail(api, NO_FILE)
        if (!source.isFile) return fail(api, NO_FILE)
        val requested = args.optString("filePath")
        val destination = if (requested.isNotEmpty()) {
            val (_, file) = resolve(api, requested) ?: return fail(api, NO_FILE)
            file
        } else {
            val extension = source.name.substringAfterLast('.', "")
            val suffix = if (extension.isEmpty()) "" else "." + extension
            File(savedRoot, "saved-${UUID.randomUUID()}$suffix")
        }
        val parent = destination.parentFile
        if (parent == null || !parent.isDirectory) return fail(api, NO_FILE)
        return try {
            source.copyTo(destination, overwrite = true)
            JSONObject()
                .put("errMsg", "$api:ok")
                .put("savedFilePath", display(destination))
        } catch (_: Exception) {
            fail(api, "save failed")
        }
    }

    private fun savedFileList(api: String): JSONObject {
        val list = JSONArray()
        for (file in savedRoot.listFiles()?.sortedBy { it.name }.orEmpty()) {
            if (!file.isFile) continue
            list.put(
                JSONObject()
                    .put("filePath", display(file))
                    .put("createTime", file.lastModified() / 1000)
                    .put("size", file.length()),
            )
        }
        return JSONObject().put("errMsg", "$api:ok").put("fileList", list)
    }

    private fun savedFileInfo(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("filePath")) ?: return fail(api, NO_FILE)
        if (!file.isFile || !inside(savedRoot, file)) return fail(api, NO_FILE)
        return JSONObject()
            .put("errMsg", "$api:ok")
            .put("size", file.length())
            .put("createTime", file.lastModified() / 1000)
    }

    private fun removeSavedFile(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("filePath")) ?: return fail(api, NO_FILE)
        if (!file.isFile || !inside(savedRoot, file)) return fail(api, NO_FILE)
        return if (file.delete()) ok(api) else fail(api, "delete failed")
    }

    // ---- descriptors ---------------------------------------------------------

    private fun open(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("filePath")) ?: return fail(api, NO_FILE)
        val flag = args.optString("flag").ifEmpty { "r" }
        if (flag !in FLAGS) return fail(api, "invalid flag")
        if (file.isDirectory) return fail(api, "is a directory")
        val create = flag.contains('w') || flag.contains('a')
        val truncate = flag.startsWith("w")
        val exclusive = flag.contains('x')
        val append = flag.startsWith("a")
        if (!file.exists()) {
            if (!create) return fail(api, NO_FILE)
            val parent = file.parentFile
            if (parent == null || !parent.isDirectory) return fail(api, NO_FILE)
            try {
                if (!file.createNewFile()) return fail(api, NO_FILE)
            } catch (_: Exception) {
                return fail(api, "permission denied")
            }
        } else if (exclusive) {
            return fail(api, "file already exists")
        }
        val mode = if (flag.startsWith("r") && !flag.contains('+')) "r" else "rw"
        val stream = try {
            RandomAccessFile(file, mode)
        } catch (_: Exception) {
            return fail(api, "permission denied")
        }
        try {
            if (truncate) stream.setLength(0)
            if (append) stream.seek(stream.length())
        } catch (_: Exception) {
            runCatching { stream.close() }
            return fail(api, "open failed")
        }
        val fd = "qchat-${nextFd++}"
        handles[fd] = Handle(file, stream, append)
        return JSONObject().put("errMsg", "$api:ok").put("fd", fd)
    }

    private fun close(api: String, args: JSONObject): JSONObject {
        val fd = args.opt("fd")?.toString().orEmpty()
        val handle = handles.remove(fd) ?: return fail(api, "invalid fd")
        runCatching { handle.stream.close() }
        return ok(api)
    }

    private fun fstat(api: String, args: JSONObject): JSONObject {
        val handle = handles[args.opt("fd")?.toString().orEmpty()]
            ?: return fail(api, "invalid fd")
        return ok(api).withStats(handle.file)
    }

    private fun truncate(api: String, args: JSONObject): JSONObject {
        val (_, file) = resolve(api, args.optString("filePath")) ?: return fail(api, NO_FILE)
        if (!file.isFile) return fail(api, NO_FILE)
        return try {
            RandomAccessFile(file, "rw").use { it.setLength(nonNegative(args, "length")) }
            ok(api)
        } catch (_: Exception) {
            fail(api, "truncate failed")
        }
    }

    private fun ftruncate(api: String, args: JSONObject): JSONObject {
        val handle = handles[args.opt("fd")?.toString().orEmpty()]
            ?: return fail(api, "invalid fd")
        return try {
            handle.stream.setLength(nonNegative(args, "length"))
            ok(api)
        } catch (_: Exception) {
            fail(api, "truncate failed")
        }
    }

    private fun read(api: String, args: JSONObject): JSONObject {
        val handle = handles[args.opt("fd")?.toString().orEmpty()]
            ?: return fail(api, "invalid fd")
        val position = number(args, "position")
        val length = (number(args, "length") ?: 0L).coerceAtLeast(0L)
        return try {
            if (position != null && position >= 0) handle.stream.seek(position)
            val size = handle.stream.length()
            val start = handle.stream.filePointer
            val count = minOf(length, (size - start).coerceAtLeast(0L)).toInt()
            val bytes = ByteArray(count)
            handle.stream.readFully(bytes)
            JSONObject()
                .put("errMsg", "$api:ok")
                .put("bytesRead", count)
                .put("__nativeBuffers__", buffer("data", bytes))
        } catch (_: Exception) {
            fail(api, "read failed")
        }
    }

    /**
     * Small native read used by the service shim that fills the caller's
     * `ArrayBuffer`. `WAService.js` throws the payload away for `readSync`, so
     * the shim asks for the bytes directly and copies them into the typed array
     * the page already owns.
     */
    private fun shimRead(api: String, args: JSONObject): JSONObject {
        val handle = handles[args.opt("fd")?.toString().orEmpty()]
            ?: return fail(api, "invalid fd")
        val position = number(args, "position")
        val length = (number(args, "length") ?: 0L).coerceAtLeast(0L)
        return try {
            if (position != null && position >= 0) handle.stream.seek(position)
            val size = handle.stream.length()
            val start = handle.stream.filePointer
            val count = minOf(length, (size - start).coerceAtLeast(0L)).toInt()
            val bytes = ByteArray(count)
            handle.stream.readFully(bytes)
            JSONObject()
                .put("errMsg", "$api:ok")
                .put("bytesRead", count)
                .put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
        } catch (_: Exception) {
            fail(api, "read failed")
        }
    }

    private fun write(
        api: String,
        args: JSONObject,
        buffers: Map<String, ByteArray>,
    ): JSONObject {
        val handle = handles[args.opt("fd")?.toString().orEmpty()]
            ?: return fail(api, "invalid fd")
        val bytes = buffers["data"] ?: encode(args.opt("data"), args.optString("encoding"))
            ?: return fail(api, "parameter error")
        val offset = (number(args, "offset") ?: 0L).coerceAtLeast(0L)
        if (offset > bytes.size) return fail(api, "invalid parameter")
        val requested = number(args, "length") ?: (bytes.size - offset)
        val count = minOf(requested.coerceAtLeast(0L), (bytes.size - offset).toLong()).toInt()
        val position = number(args, "position")
        return try {
            if (position != null && position >= 0) {
                handle.stream.seek(position)
            } else if (handle.append) {
                handle.stream.seek(handle.stream.length())
            }
            handle.stream.write(bytes, offset.toInt(), count)
            JSONObject().put("errMsg", "$api:ok").put("bytesWritten", count)
        } catch (_: Exception) {
            fail(api, "write failed")
        }
    }

    // ---- helpers -------------------------------------------------------------

    private fun ok(api: String): JSONObject = JSONObject().put("errMsg", "$api:ok")

    private fun fail(api: String, message: String): JSONObject =
        JSONObject().put("errMsg", "$api:fail $message")

    private fun JSONObject.withStats(file: File): JSONObject {
        val directory = file.isDirectory
        return put("mode", if (directory) 0x41ED else 0x81A4)
            .put("size", if (directory) 0 else file.length())
            .put("lastAccessedTime", file.lastModified() / 1000)
            .put("lastModifiedTime", file.lastModified() / 1000)
            .put("isDirectory", directory)
            .put("isFile", file.isFile)
    }

    private fun buffer(key: String, bytes: ByteArray): JSONArray = JSONArray().put(
        JSONObject()
            .put("key", key)
            .put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP)),
    )

    private fun number(args: JSONObject, key: String): Long? {
        if (!args.has(key) || args.isNull(key)) return null
        return when (val value = args.opt(key)) {
            is Number -> value.toLong()
            is String -> value.toLongOrNull()
            else -> null
        }
    }

    private fun nonNegative(args: JSONObject, key: String): Long =
        (number(args, key) ?: 0L).coerceAtLeast(0L)

    private fun readBytes(file: File, position: Long, length: Long): ByteArray {
        RandomAccessFile(file, "r").use { stream ->
            val size = stream.length()
            val start = position.coerceIn(0, size)
            val count = if (length < 0) size - start else minOf(length, size - start)
            val bytes = ByteArray(count.toInt())
            stream.seek(start)
            stream.readFully(bytes)
            return bytes
        }
    }

    private fun decode(bytes: ByteArray, encoding: String): String =
        when (encoding.lowercase()) {
            "base64" -> Base64.encodeToString(bytes, Base64.NO_WRAP)
            "hex" -> bytes.joinToString("") { "%02x".format(it) }
            "latin1", "binary" -> String(bytes, Charsets.ISO_8859_1)
            "ucs2", "ucs-2", "utf16le", "utf-16le" -> String(bytes, Charsets.UTF_16LE)
            "ascii" -> String(bytes.map { (it.toInt() and 0x7f).toByte() }.toByteArray(), Charsets.US_ASCII)
            else -> String(bytes, Charsets.UTF_8)
        }

    private fun encode(data: Any?, encoding: String): ByteArray? = when (val value = data) {
        null, JSONObject.NULL -> ByteArray(0)
        is String -> when (encoding.lowercase()) {
            "base64" -> runCatching { Base64.decode(value, Base64.DEFAULT) }.getOrNull()
            "hex" -> value.chunked(2).mapNotNull { it.toIntOrNull(16)?.toByte() }
                .toByteArray().takeIf { value.length % 2 == 0 }
            "latin1", "binary" -> value.toByteArray(Charsets.ISO_8859_1)
            "ucs2", "ucs-2", "utf16le", "utf-16le" -> value.toByteArray(Charsets.UTF_16LE)
            "ascii" -> value.toByteArray(Charsets.US_ASCII)
            else -> value.toByteArray(Charsets.UTF_8)
        }
        is ByteArray -> value
        else -> null
    }

    private fun inside(root: File, file: File): Boolean {
        val base = runCatching { root.canonicalFile }.getOrNull() ?: return false
        val candidate = runCatching { file.canonicalFile }.getOrNull() ?: return false
        return candidate.path == base.path ||
            candidate.path.startsWith(base.path + File.separator)
    }

    /**
     * Map `wxfile://usr/...`, `wxfile://tmp/...` and the page-origin equivalents
     * onto the sandbox. `..` and absolute paths are rejected after the path is
     * canonicalised, so no call can address a file outside the app.
     */
    private fun resolve(api: String, raw: String): Pair<Located, File>? {
        val located = locate(raw) ?: run {
            // Report a malformed path as an ordinary missing file, the way the
            // runtime does for a path that does not exist.
            return null
        }
        val file = target(located.root, located.relative) ?: return null
        return located to file
    }

    private fun locate(raw: String): Located? {
        val text = raw.trim()
        if (text.isEmpty()) return null
        return when {
            text == "wxfile://usr" -> Located(userRoot, "")
            text.startsWith("wxfile://usr/") -> Located(userRoot, text.removePrefix("wxfile://usr/"))
            text == "wxfile://tmp" -> Located(tempRoot, "")
            text.startsWith("wxfile://tmp/") -> Located(tempRoot, text.removePrefix("wxfile://tmp/"))

            text.startsWith(USER_URL) -> Located(userRoot, text.removePrefix(USER_URL))
            text.startsWith(TEMP_URL) -> Located(tempRoot, text.removePrefix(TEMP_URL))

            text.startsWith("http://wxfile.open.weixin.qq.com/usr") ->
                Located(userRoot, text.removePrefix("http://wxfile.open.weixin.qq.com/usr").trimStart('/'))
            text.startsWith("http://wxfile.open.weixin.qq.com/tmp") ->
                Located(tempRoot, text.removePrefix("http://wxfile.open.weixin.qq.com/tmp").trimStart('/'))
            else -> null
        }
    }

    private fun target(root: File, relative: String): File? {
        val decoded = try {
            java.net.URLDecoder.decode(relative.replace("+", "%2B"), Charsets.UTF_8.name())
        } catch (_: Exception) {
            return null
        }
        if (decoded.contains('\u0000') || decoded.contains('\\')) return null
        val clean = decoded.trim('/')
        if (clean.startsWith("/")) return null
        if (clean.split('/').any { it == ".." }) return null
        val base = runCatching { root.canonicalFile }.getOrNull() ?: return null
        val file = runCatching {
            if (clean.isEmpty()) base else File(base, clean).canonicalFile
        }.getOrNull() ?: return null
        if (file.path != base.path && !file.path.startsWith(base.path + File.separator)) return null
        return file
    }

    private fun display(file: File): String {
        val path = runCatching { file.canonicalFile.path }.getOrElse { file.path }
        val user = runCatching { userRoot.canonicalFile.path }.getOrNull()
        if (user != null) {
            if (path == user) return "wxfile://usr"
            if (path.startsWith(user + File.separator)) {
                return "wxfile://usr/" +
                    path.substring(user.length + 1).replace(File.separatorChar, '/')
            }
        }
        val temp = runCatching { tempRoot.canonicalFile.path }.getOrNull()
        if (temp != null) {
            if (path == temp) return "wxfile://tmp"
            if (path.startsWith(temp + File.separator)) {
                return "wxfile://tmp/" +
                    path.substring(temp.length + 1).replace(File.separatorChar, '/')
            }
        }
        return path
    }

    companion object {
        /** `wx.env.USER_DATA_PATH`; the base library also uses it verbatim. */
        const val USER_DATA_PATH = "wxfile://usr"

        private const val SAVED_DIR = "saved"
        private const val NO_FILE = "no such file or directory"

        private val USER_URL = WechatRuntimeAssets.userUrl("")
        private val TEMP_URL = WechatRuntimeAssets.tempUrl("")

        private val FLAGS = setOf(
            "r", "r+", "w", "w+", "a", "a+",
            "wx", "wx+", "ax", "ax+", "as", "as+",
        )

        /** Every invoke name this host answers from [handle]. */
        val APIS = setOf(
            "readFile", "readFileSync",
            "writeFile", "writeFileSync",
            "appendFile", "appendFileSync", "fs_appendFile", "fs_appendFileSync",
            "mkdir", "mkdirSync",
            "rmdir", "rmdirSync",
            "readdir", "readdirSync",
            "access", "accessSync",
            "unlink", "unlinkSync",
            "stat", "statSync",
            "copyFile", "copyFileSync", "fs_copyFile", "fs_copyFileSync",
            "rename", "renameSync", "fs_rename", "fs_renameSync",
            "saveFile", "saveFileSync",
            "getSavedFileList", "getSavedFileInfo", "removeSavedFile",
            "getFileInfo",
            "open", "openSync", "close", "closeSync",
            "fstat", "fstatSync",
            "truncate", "truncateSync", "ftruncate", "ftruncateSync",
            "read", "readSync", "write", "writeSync",
            "qchatFsRead",
        )

        /** `<filesDir>/wechat-fs/<appId>/usr`, created on first use. */
        fun userDirectory(context: Context, appId: String): File {
            val safe = appId.filter { it.isLetterOrDigit() || it == '-' || it == '_' }
                .ifEmpty { "app" }
            return File(File(File(context.filesDir, "wechat-fs"), safe), "usr")
                .apply { mkdirs() }
        }

        /**
         * Resolve a request the view realm makes for `wxfile://...` (or the
         * `wxfile.open.weixin.qq.com` alias the base library rewrites media
         * sources to). Only read access is needed here.
         */
        fun resolveForServing(url: String, context: Context, appId: String): File? {
            val user = userDirectory(context, appId)
            val temp = WechatRuntimeAssets.tempDir(context)
            val located = when {
                url == "wxfile://usr" -> user to ""
                url.startsWith("wxfile://usr/") -> user to url.removePrefix("wxfile://usr/")
                url == "wxfile://tmp" -> temp to ""
                url.startsWith("wxfile://tmp/") -> temp to url.removePrefix("wxfile://tmp/")
                url.startsWith("http://wxfile.open.weixin.qq.com/usr") ->
                    user to url.removePrefix("http://wxfile.open.weixin.qq.com/usr")
                url.startsWith("http://wxfile.open.weixin.qq.com/tmp") ->
                    temp to url.removePrefix("http://wxfile.open.weixin.qq.com/tmp")
                else -> return null
            }
            val (root, relative) = located
            val decoded = try {
                java.net.URLDecoder.decode(relative.replace("+", "%2B"), Charsets.UTF_8.name())
            } catch (_: Exception) {
                return null
            }
            if (decoded.contains('\u0000') || decoded.contains('\\')) return null
            val clean = decoded.trim('/')
            if (clean.startsWith("/") || clean.split('/').any { it == ".." }) return null
            val base = runCatching { root.canonicalFile }.getOrNull() ?: return null
            val file = runCatching {
                if (clean.isEmpty()) base else File(base, clean).canonicalFile
            }.getOrNull() ?: return null
            if (file.path != base.path && !file.path.startsWith(base.path + File.separator)) {
                return null
            }
            return file.takeIf { it.isFile }
        }
    }
}

/**
 * `WAService.js` packs ArrayBuffers into `__nativeBuffers__` before every
 * invoke (`u.pack`). The file-system calls (`writeFile`, `writeSync`, ...) are
 * the only host APIs that receive binary arguments, so the payload is pulled
 * out by key: `{key:"data", base64:"..."}` becomes `buffers["data"]`.
 */
internal object WechatBuffers {
    fun unpack(args: JSONObject): Map<String, ByteArray> {
        val array = args.optJSONArray("__nativeBuffers__") ?: return emptyMap()
        args.remove("__nativeBuffers__")
        val out = HashMap<String, ByteArray>()
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            val key = item.optString("key")
            if (key.isEmpty()) continue
            val bytes = runCatching {
                Base64.decode(item.optString("base64"), Base64.DEFAULT)
            }.getOrNull() ?: continue
            out[key] = bytes
        }
        return out
    }
}
