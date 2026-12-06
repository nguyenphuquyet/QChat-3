package com.qchat.miniapp.wechat

import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.security.MessageDigest

/**
 * The vendored `runtime/2.25.3/runtime-manifest.json` contract, verified on
 * device before the host boots.
 *
 * The manifest is what makes "the official runtime, unmodified" checkable rather
 * than a claim: every listed file is hashed and compared before its bytes are
 * handed to a WebView. A mismatch refuses to boot.
 */
internal object WechatRuntimeManifest {
    const val FORMAT = "qchat-wechat-runtime"
    const val VERSION = "2.25.3"

    data class Entry(
        val name: String,
        val role: String,
        val bytes: Long,
        val sha256: String,
    )

    data class Manifest(
        val format: String,
        val version: String,
        val updateTime: String,
        val files: List<Entry>,
    )

    data class Verification(
        val ok: Boolean,
        val code: String,
        val message: String,
    ) {
        companion object {
            fun success() = Verification(true, "ok", "runtime verified")
            fun failure(code: String, message: String) = Verification(false, code, message)
        }
    }

    fun read(text: String?): Manifest? {
        if (text.isNullOrEmpty()) return null
        return try {
            val json = JSONObject(text)
            val format = json.optString("format")
            val version = json.optString("version")
            val files = json.optJSONArray("files") ?: return null
            val entries = ArrayList<Entry>(files.length())
            for (index in 0 until files.length()) {
                val file = files.optJSONObject(index) ?: return null
                val name = file.optString("name")
                if (!isSafeName(name)) return null
                val bytes = file.optLong("bytes", -1L)
                if (bytes < 0L) return null
                val sha = file.optString("sha256")
                if (!SHA256.matches(sha)) return null
                entries.add(Entry(name, file.optString("role"), bytes, sha))
            }
            if (entries.isEmpty()) return null
            Manifest(
                format = format,
                version = version,
                updateTime = json.optString("updateTime"),
                files = entries,
            )
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Hash every entry and compare both size and digest.
     *
     * [open] returns a fresh stream for a file name, or null when it is missing.
     */
    fun verify(manifest: Manifest, open: (String) -> InputStream?): Verification {
        if (manifest.format != FORMAT) {
            return Verification.failure(
                "runtime-manifest-format",
                "unsupported runtime format \"${manifest.format}\"",
            )
        }
        for (entry in manifest.files) {
            val stream = open(entry.name)
                ?: return Verification.failure("runtime-file-missing", "${entry.name} is missing")
            val digest = digest(stream)
            if (digest.bytes != entry.bytes) {
                return Verification.failure(
                    "runtime-file-size",
                    "${entry.name} is ${digest.bytes} bytes, expected ${entry.bytes}",
                )
            }
            if (digest.sha256 != entry.sha256) {
                return Verification.failure(
                    "runtime-file-sha256",
                    "${entry.name} has SHA-256 ${digest.sha256}, expected ${entry.sha256}",
                )
            }
        }
        return Verification.success()
    }

    private data class Digest(val bytes: Long, val sha256: String)

    private fun digest(stream: InputStream): Digest {
        val md = MessageDigest.getInstance("SHA-256")
        var total = 0L
        stream.use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                md.update(buffer, 0, read)
                total += read
            }
        }
        val hex = md.digest().joinToString("") { "%02x".format(it) }
        return Digest(total, hex)
    }

    private fun isSafeName(name: String): Boolean =
        name.isNotEmpty() &&
            !name.startsWith(".") &&
            !name.contains('/') &&
            !name.contains('\\') &&
            File(name).name == name

    private val SHA256 = Regex("^[a-f0-9]{64}$")
}
