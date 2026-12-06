pluginManagement {
    val flutterSdkPath =
        run {
            val properties = java.util.Properties()
            file("local.properties").inputStream().use { properties.load(it) }
            val flutterSdkPath = properties.getProperty("flutter.sdk")
            require(flutterSdkPath != null) { "flutter.sdk not set in local.properties" }
            flutterSdkPath
        }

    includeBuild("$flutterSdkPath/packages/flutter_tools/gradle")

    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

plugins {
    id("dev.flutter.flutter-plugin-loader") version "1.0.0"
    id("com.android.application") version "9.1.0" apply false
    id("org.jetbrains.kotlin.android") version "2.4.0" apply false
    // FCM: declared here so the app module can apply it only when a real
    // google-services.json is present. See android/app/build.gradle.kts.
    id("com.google.gms.google-services") version "4.4.3" apply false
}

include(":app")

// The official WeChat Base Library runtime host (Android). It is the only Mini
// Program runtime the app links; packages use the `qchat-miniapp-bundle` format.
include(":miniapp_wechat_runtime")
project(":miniapp_wechat_runtime").projectDir =
    file("../../../packages/miniapp-wechat-runtime/android")
