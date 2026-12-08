import Foundation

/// The embedder's answer to a page permission request.
///
/// A Mini Program camera (`<camera>`, `wx.createCameraContext`, a live preview)
/// runs on `navigator.mediaDevices.getUserMedia` inside the page `WKWebView`, so
/// WebKit asks its `WKUIDelegate` for permission instead of a native component.
/// WeChat shows its own "allow this Mini Program to use the camera" dialog
/// before the operating-system one, and so does QChat: `request` must show that
/// dialog and then resolve the operating-system authorization.
///
/// `permission` is one of ``WechatPermission/camera``,
/// ``WechatPermission/microphone`` or ``WechatPermission/location``. The
/// completion may run on any thread and must be called exactly once with `true`
/// to grant the request and `false` to deny it. A handler that never answers
/// leaves the page's `getUserMedia` promise pending, which is what WeChat does
/// while its dialog is up; do not swallow it after the dialog closes.
///
/// Location is not a WebView capture: `wx.getLocation` reaches
/// `WechatLocation`, which asks this handler for `scope.userLocation` before it
/// starts `CLLocationManager`. The handler shows QChat's sheet and then the
/// system prompt, exactly like the camera and microphone.
public protocol WechatPermissionHandler: AnyObject {
    func request(permission: String, completion: @escaping (Bool) -> Void)
}

/// The scopes this runtime can actually grant.
public enum WechatPermission {
    public static let camera = "camera"
    public static let microphone = "microphone"
    public static let location = "location"
}
