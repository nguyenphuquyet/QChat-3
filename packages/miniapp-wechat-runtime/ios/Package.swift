// swift-tools-version: 5.9
//
// The iOS half of the official WeChat runtime tier.
//
// The sources live in `ios/Sources`; the package manifest is here because the
// vendored Base Library sits at `../runtime/2.25.3` relative to this folder and
// SwiftPM only bundles resources that live inside the package. `scripts/
// sync-ios-runtime.mjs` copies those bytes into the target's `Resources`
// directory without modifying them, and a package test compares the copy back to
// the canonical `runtime/2.25.3` hashes.
//
// The module is deliberately not a Flutter plugin yet: the app links it through
// a local Swift package reference, but the Flutter launcher still opens the
// existing independent runtime.

import PackageDescription

let package = Package(
    name: "qchat-miniapp-wechat-runtime",
    platforms: [
        .iOS(.v15)
    ],
    products: [
        .library(
            name: "qchat-miniapp-wechat-runtime",
            targets: ["qchat_miniapp_wechat_runtime"]
        )
    ],
    dependencies: [],
    targets: [
        .target(
            name: "qchat_miniapp_wechat_runtime",
            path: "Sources/qchat_miniapp_wechat_runtime",
            resources: [
                .copy("Resources/WechatRuntime")
            ],
            linkerSettings: [
                .linkedFramework("AudioToolbox"),
                .linkedFramework("CoreBluetooth"),
                .linkedFramework("CoreLocation"),
                .linkedFramework("MapKit"),
                .linkedFramework("Network"),
                .linkedFramework("UserNotifications")
            ]
        ),
        .testTarget(
            name: "qchat_miniapp_wechat_runtimeTests",
            dependencies: ["qchat_miniapp_wechat_runtime"],
            path: "Tests/qchat_miniapp_wechat_runtimeTests"
        )
    ]
)
