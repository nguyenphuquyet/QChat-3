package com.qchat.miniapp.wechat

/**
 * The embedder's answer to a page permission request.
 *
 * A Mini Program camera (`<camera>`, `wx.createCameraContext`, a live preview)
 * runs on `navigator.mediaDevices.getUserMedia` inside the page WebView, so the
 * platform asks the embedder through `WebChromeClient.onPermissionRequest`
 * instead of a native component. WeChat shows its own "allow this Mini Program
 * to use the camera" dialog before the operating system one, and so does QChat:
 * [request] must show that dialog and then resolve the operating-system request.
 *
 * [permission] is one of [CAMERA], [MICROPHONE] or [LOCATION]. The callback may
 * run on any thread and must be called exactly once with `true` to grant the
 * request and `false` to deny it. A handler that never answers leaves the
 * WebView's `getUserMedia` promise pending, which is what WeChat does while its
 * dialog is up; do not swallow it after the dialog closes.
 *
 * [LOCATION] is not a WebView capture: `wx.getLocation` reaches the native
 * location module, which asks this handler for `scope.userLocation` before it
 * reads the device. The handler shows QChat's sheet and then the operating
 * system prompt, exactly like the camera and microphone.
 */
interface WechatPermissionHandler {
    fun request(permission: String, callback: (Boolean) -> Unit)

    companion object {
        const val CAMERA = "camera"
        const val MICROPHONE = "microphone"
        const val LOCATION = "location"
    }
}
