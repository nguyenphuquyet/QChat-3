package com.nguyenphuquyet.chat

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine

class MainActivity : FlutterActivity() {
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
}
