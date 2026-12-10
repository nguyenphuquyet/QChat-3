package com.nguyenphuquyet.chat

import android.content.Intent
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    /// The link that launched this activity, kept until Dart asks for it once.
    /// `configureFlutterEngine` runs inside `onCreate`, so the intent is read
    /// before the channel exists and handed over on the first `initialLink`.
    private var initialLink: String? = null

    /// Null until the engine is configured; a link that arrives before Dart
    /// asked for the launch link is kept in [initialLink] instead, so the
    /// cold-start window cannot lose it.
    private var links: MethodChannel? = null

    /// Dart consumed the launch link, so later links go straight to the
    /// channel. Until then they belong to `initialLink`.
    private var handedOver = false

    override fun onCreate(savedInstanceState: Bundle?) {
        initialLink = intent?.dataString
        super.onCreate(savedInstanceState)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // The official WeChat runtime is a platform view; Dart creates it from
        // `wechat_runtime_view.dart` after installing a `qchat-miniapp-bundle`.
        flutterEngine.platformViewsController.registry.registerViewFactory(
            "qchat/miniapp/wechat",
            WechatRuntimeViewFactory(
                flutterEngine.dartExecutor.binaryMessenger,
                this,
            ),
        )
        // Deep links: the cold-start intent is answered once, and every later
        // one arrives through `onNewIntent` because the activity is singleTop.
        // `main.dart` decides which links are QChat's; this half only forwards.
        links = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, LINK_CHANNEL).also {
            it.setMethodCallHandler { call, result ->
                when (call.method) {
                    "initialLink" -> {
                        handedOver = true
                        result.success(initialLink)
                        initialLink = null
                    }
                    else -> result.notImplemented()
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val link = intent.dataString ?: return
        if (!handedOver) {
            initialLink = link
            return
        }
        links?.invokeMethod("link", link)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        // A Mini Program's camera or microphone prompt resolves here. Other
        // request codes belong to Flutter plugins and keep the default path.
        if (WechatRuntimePermissionBridge.deliver(requestCode, grantResults)) return
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    }

    private companion object {
        /// Must match `qchatLinkChannel` in `lib/core/links/link_gateway.dart`.
        const val LINK_CHANNEL = "qchat/links"
    }
}
