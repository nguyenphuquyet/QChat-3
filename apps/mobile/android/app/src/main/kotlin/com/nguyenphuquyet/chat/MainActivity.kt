package com.nguyenphuquyet.chat

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "qchat/miniapp/system")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "openAppAuthorizeSetting" -> {
                        // The app's own page in system settings: permissions the
                        // user has granted or denied for QChat.
                        val intent = Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", packageName, null),
                        )
                        openSettings(intent, result)
                    }
                    "openSystemBluetoothSetting" -> {
                        openSettings(Intent(Settings.ACTION_BLUETOOTH_SETTINGS), result)
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun openSettings(intent: Intent, result: MethodChannel.Result) {
        try {
            startActivity(intent)
            result.success(null)
        } catch (_: ActivityNotFoundException) {
            // A device without that settings activity must not look like success.
            result.error(
                "API_UNSUPPORTED",
                "This device has no settings screen for that request.",
                null,
            )
        } catch (_: SecurityException) {
            result.error(
                "API_FAILED",
                "The system refused to open the settings screen.",
                null,
            )
        }
    }
}
