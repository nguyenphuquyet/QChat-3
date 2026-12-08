Pod::Spec.new do |spec|
  spec.name = "qchat_miniapp_wechat_runtime"
  spec.version = "0.1.0"
  spec.summary = "Official WeChat Base Library 2.25.3 host for QChat Mini Programs."
  spec.description = <<-DESC
    The iOS half of the QChat official-runtime tier: a JavaScriptCore service
    host and a WKWebView page host for the unmodified WeChat Base Library
    2.25.3. It is separate from the existing independent Mini App runtime and
    is not yet wired into the live Flutter launcher.

    The QChat app itself uses Swift Package Manager (there is no ios/Podfile in
    this repository); this podspec exists for CocoaPods consumers and is not
    part of the current app build.
  DESC
  spec.homepage = "https://github.com/nguyenphuquyet/QChat-3"
  spec.license = {
    :type => "Proprietary",
    :text => "QChat code is proprietary. The vendored WeChat Base Library is " \
             "redistributed unmodified for compatibility testing and is not open source."
  }
  spec.author = { "QChat" => "qchat@example.invalid" }
  spec.source = {
    :git => "https://github.com/nguyenphuquyet/QChat-3.git",
    :tag => "v#{spec.version}"
  }

  spec.platform = :ios, "15.0"
  spec.swift_version = "5.0"
  spec.requires_arc = true

  spec.source_files = "Sources/qchat_miniapp_wechat_runtime/**/*.swift"
  spec.resources = [
    "Sources/qchat_miniapp_wechat_runtime/Resources/WechatRuntime/2.25.3/WAService.js",
    "Sources/qchat_miniapp_wechat_runtime/Resources/WechatRuntime/2.25.3/WAWebview.js",
    "Sources/qchat_miniapp_wechat_runtime/Resources/WechatRuntime/2.25.3/WAVersion.json",
    "Sources/qchat_miniapp_wechat_runtime/Resources/WechatRuntime/2.25.3/runtime-manifest.json"
  ]
  spec.frameworks = "AudioToolbox", "AVFoundation", "CoreBluetooth", "CoreLocation", "CryptoKit", "ImageIO", "JavaScriptCore", "MapKit", "Network", "Photos", "PhotosUI", "UIKit", "UniformTypeIdentifiers", "UserNotifications", "WebKit"
end
