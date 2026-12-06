// The Android half of the WeChat-native Mini Program tier.
//
// It is a separate Gradle library, not a Flutter plugin yet: the host is exercised
// from the app once the Flutter launcher learns to pick the `qchat-miniapp-bundle`
// runtime type. The existing `qchat_miniapp_webview` / `qchat_miniapp_quickjs`
// modules are untouched.
//
// The versioned Base Library is staged into generated assets so the app never
// depends on a desktop DevTools install at build or run time. Only the four
// runtime files are copied; `wcc.exe` / `wcsc.exe` stay on the build machine and
// are never packaged.

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

val wechatRuntimeVersion = "2.25.3"
val wechatRuntimeSource = layout.projectDirectory.dir("../runtime/$wechatRuntimeVersion")
val wechatRuntimeAssets = layout.buildDirectory.dir("generated/wechatRuntimeAssets")

val syncWechatRuntimeAssets = tasks.register<Sync>("syncWechatRuntimeAssets") {
    from(wechatRuntimeSource) {
        include("WAService.js", "WAWebview.js", "WAVersion.json", "runtime-manifest.json")
        into("qchat-wechat-runtime/$wechatRuntimeVersion")
    }
    into(wechatRuntimeAssets)
    doFirst {
        val required = listOf("WAService.js", "WAWebview.js", "WAVersion.json", "runtime-manifest.json")
        required.forEach { name ->
            require(wechatRuntimeSource.file(name).asFile.isFile) {
                "Missing vendored WeChat runtime file $name. Run the runtime packaging step first."
            }
        }
    }
}

android {
    namespace = "com.qchat.miniapp.wechat"
    compileSdk = 36

    defaultConfig {
        minSdk = 26
    }

    sourceSets {
        getByName("main") {
            assets.srcDir(wechatRuntimeAssets)
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

tasks.named("preBuild") {
    dependsOn(syncWechatRuntimeAssets)
}

// `preBuild` alone does not guarantee every variant's asset merge has run the
// sync. Wire the merge tasks explicitly so a clean build cannot see an empty
// generated asset directory.
tasks.configureEach {
    if (name.startsWith("merge") && name.endsWith("Assets")) {
        dependsOn(syncWechatRuntimeAssets)
    }
}

dependencies {
    // WebViewAssetLoader serves the vendored runtime and the installed bundle from
    // one https origin, so no file:// URL is ever loaded.
    implementation("androidx.webkit:webkit:1.14.0")

    testImplementation("junit:junit:4.13.2")
    // android.jar's org.json stub throws in JVM tests; the real implementation is
    // on the test classpath only.
    testImplementation("org.json:json:20240303")
}
