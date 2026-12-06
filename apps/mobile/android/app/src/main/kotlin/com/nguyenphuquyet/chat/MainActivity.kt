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
            WechatRuntimeViewFactory(flutterEngine.dartExecutor.binaryMessenger),
        )
    }
}
