package com.nguyenphuquyet.chat

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import com.qchat.miniapp.wechat.WechatPermissionHandler
import io.flutter.plugin.common.MethodChannel
import java.util.ArrayDeque
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * The Android side of the Mini Program permission flow.
 *
 * A page's `<camera>` (and `wx.authorize` for `scope.camera`/`scope.record`)
 * reaches this class through [WechatPermissionHandler]. Two prompts run in
 * order, like WeChat:
 *
 * 1. QChat's own allow sheet, drawn in Dart, because WeChat asks the user for
 *    the Mini Program before Android asks for the app;
 * 2. the Android runtime permission, which is what actually lets
 *    `getUserMedia` open the device.
 *
 * The Android result arrives later on
 * [MainActivity.onRequestPermissionsResult], which forwards it to [deliver].
 * The WebView's `PermissionRequest` waits for that answer, so a granted camera
 * starts without the component having to retry.
 */
class WechatRuntimePermissionBridge(
    private val activity: Activity,
    private val channel: MethodChannel,
) : WechatPermissionHandler {
    private val main = Handler(Looper.getMainLooper())
    // A `<camera mode="scanCode">` can ask for video and audio in one request.
    // The dialogs are queued so each prompt is answered before the next opens.
    private val queue = ArrayDeque<Pair<String, (Boolean) -> Unit>>()
    // Once the user allowed the Mini Program this session, a later
    // `wx.authorize` or a second `<camera>` must not ask again; only the
    // operating-system check is repeated, because it can be revoked from the
    // system settings at any time.
    private val granted = HashSet<String>()
    private var busy = false

    override fun request(permission: String, callback: (Boolean) -> Unit) {
        main.post {
            queue.addLast(permission to callback)
            drain()
        }
    }

    private fun drain() {
        if (busy) return
        val next = queue.pollFirst() ?: return
        busy = true
        val (permission, callback) = next
        if (granted.contains(permission)) {
            requestSystemPermission(permission, callback)
            return
        }
        channel.invokeMethod(
            "requestPermission",
            permission,
            object : MethodChannel.Result {
                override fun success(result: Any?) {
                    if (result == true) {
                        granted.add(permission)
                        requestSystemPermission(permission, callback)
                    } else {
                        finish(callback, false)
                    }
                }

                override fun error(code: String, message: String?, details: Any?) =
                    finish(callback, false)

                override fun notImplemented() = finish(callback, false)
            },
        )
    }

    private fun requestSystemPermission(permission: String, callback: (Boolean) -> Unit) {
        val name = when (permission) {
            WechatPermissionHandler.CAMERA -> Manifest.permission.CAMERA
            WechatPermissionHandler.MICROPHONE -> Manifest.permission.RECORD_AUDIO
            else -> return finish(callback, false)
        }
        if (activity.checkSelfPermission(name) == PackageManager.PERMISSION_GRANTED) {
            finish(callback, true)
            return
        }
        val code = nextRequestCode.incrementAndGet()
        pending[code] = { granted -> finish(callback, granted) }
        activity.requestPermissions(arrayOf(name), code)
    }

    private fun finish(callback: (Boolean) -> Unit, granted: Boolean) {
        busy = false
        callback(granted)
        main.post { drain() }
    }

    companion object {
        /** Above the small codes AndroidX plugins use for their own requests. */
        private const val FIRST_REQUEST_CODE = 0x5100

        private val nextRequestCode = AtomicInteger(FIRST_REQUEST_CODE)
        private val pending = ConcurrentHashMap<Int, (Boolean) -> Unit>()

        /**
         * Routes an operating-system permission result back to the Mini
         * Program that asked for it. Returns `true` when [requestCode] belongs
         * to this bridge, so [MainActivity] can skip the Flutter default.
         */
        fun deliver(requestCode: Int, grantResults: IntArray): Boolean {
            val callback = pending.remove(requestCode) ?: return false
            callback(
                grantResults.isNotEmpty() &&
                    grantResults[0] == PackageManager.PERMISSION_GRANTED,
            )
            return true
        }
    }
}
