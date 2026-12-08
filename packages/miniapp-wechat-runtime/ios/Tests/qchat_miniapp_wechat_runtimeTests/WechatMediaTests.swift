import XCTest
@testable import qchat_miniapp_wechat_runtime

/// The parameter contract between the WeChat base library and the iOS media
/// picker, plus the temp-path rules the scheme handler relies on.
///
/// These mirror `WechatMediaPickerTest` on Android: a wrong mode opens the
/// wrong picker, and a path that escapes `wechat-tmp` must never be served.
final class WechatMediaTests: XCTestCase {
    func testChooseImageDefaultsToBothSourcesAndNineFiles() throws {
        let request = try XCTUnwrap(
            WechatMediaPicker.fromArgs(api: "chooseImage", args: [:])
        )
        XCTAssertEqual(request.mode, .image)
        XCTAssertEqual(request.count, 9)
        XCTAssertTrue(request.album)
        XCTAssertTrue(request.camera)
    }

    func testChooseImageClampsTheCount() throws {
        XCTAssertEqual(
            try XCTUnwrap(
                WechatMediaPicker.fromArgs(api: "chooseImage", args: ["count": 20])
            ).count,
            9
        )
        XCTAssertEqual(
            try XCTUnwrap(
                WechatMediaPicker.fromArgs(api: "chooseImage", args: ["count": 0])
            ).count,
            9
        )
        XCTAssertEqual(
            try XCTUnwrap(
                WechatMediaPicker.fromArgs(api: "chooseImage", args: ["count": 3])
            ).count,
            3
        )
    }

    func testSourceTypeSelectsOneSource() throws {
        let cameraOnly = try XCTUnwrap(
            WechatMediaPicker.fromArgs(api: "chooseImage", args: ["sourceType": ["camera"]])
        )
        XCTAssertFalse(cameraOnly.album)
        XCTAssertTrue(cameraOnly.camera)

        // WeChat documents an array; a bare string reaches the bridge too.
        let albumOnly = try XCTUnwrap(
            WechatMediaPicker.fromArgs(api: "chooseImage", args: ["sourceType": "album"])
        )
        XCTAssertTrue(albumOnly.album)
        XCTAssertFalse(albumOnly.camera)
    }

    func testChooseMediaDerivesTheMode() throws {
        let image = try XCTUnwrap(
            WechatMediaPicker.fromArgs(
                api: "chooseMedia",
                args: ["mediaType": ["image"], "count": 4]
            )
        )
        XCTAssertEqual(image.mode, .image)
        XCTAssertEqual(image.count, 4)

        let video = try XCTUnwrap(
            WechatMediaPicker.fromArgs(api: "chooseMedia", args: ["mediaType": ["video"]])
        )
        XCTAssertEqual(video.mode, .video)
        XCTAssertEqual(video.count, 1)

        // `mix` is a documented value and allows both kinds.
        let mix = try XCTUnwrap(
            WechatMediaPicker.fromArgs(api: "chooseMedia", args: ["mediaType": ["mix"]])
        )
        XCTAssertEqual(mix.mode, .mix)
        XCTAssertEqual(mix.count, 1)
    }

    func testChooseVideoIsOneFileWithAClampedDuration() throws {
        let request = try XCTUnwrap(
            WechatMediaPicker.fromArgs(
                api: "chooseVideo",
                args: ["count": 9, "maxDuration": 600]
            )
        )
        XCTAssertEqual(request.mode, .video)
        XCTAssertEqual(request.count, 1)
        XCTAssertEqual(request.maxDuration, 60)
        XCTAssertEqual(
            try XCTUnwrap(
                WechatMediaPicker.fromArgs(api: "chooseVideo", args: ["maxDuration": 0])
            ).maxDuration,
            1
        )
    }

    func testChooseMessageFileKeepsTypeAndExtensions() throws {
        let request = try XCTUnwrap(
            WechatMediaPicker.fromArgs(
                api: "chooseMessageFile",
                args: [
                    "count": 500,
                    "type": "file",
                    "extension": [".pdf", ".docx"]
                ]
            )
        )
        XCTAssertEqual(request.mode, .file)
        XCTAssertEqual(request.count, 100)
        XCTAssertEqual(request.fileType, "file")
        XCTAssertEqual(request.extensions, [".pdf", ".docx"])
        XCTAssertTrue(request.album)
        XCTAssertFalse(request.camera)
    }

    func testChooseMessageFileDefaultsMatchWeChat() throws {
        let request = try XCTUnwrap(
            WechatMediaPicker.fromArgs(api: "chooseMessageFile", args: [:])
        )
        XCTAssertEqual(request.fileType, "all")
        XCTAssertEqual(request.count, 100)
        XCTAssertTrue(request.extensions.isEmpty)
    }

    func testUnknownApisAreAbsent() {
        XCTAssertNil(WechatMediaPicker.fromArgs(api: "getSystemInfo", args: [:]))
    }

    func testResultsCarryTheErrMsgTheBaseLibraryRoutesOn() {
        XCTAssertEqual(
            WechatMediaPicker.cancel("chooseImage")["errMsg"] as? String,
            "chooseImage:fail cancel"
        )
        XCTAssertEqual(
            WechatMediaPicker.failure("chooseMedia", "no picker")["errMsg"] as? String,
            "chooseMedia:fail no picker"
        )
    }

    func testTempNamesStayFlat() {
        XCTAssertEqual(
            WechatRuntimeAssets.decodeTempName("2f1c-4a.jpg"),
            "2f1c-4a.jpg"
        )
        XCTAssertNil(WechatRuntimeAssets.decodeTempName("../manifest.json"))
        XCTAssertNil(WechatRuntimeAssets.decodeTempName("a/b.jpg"))
        XCTAssertNil(WechatRuntimeAssets.decodeTempName("%2e%2e/secret.jpg"))
        XCTAssertNil(WechatRuntimeAssets.decodeTempName("/etc/passwd"))
        XCTAssertNil(WechatRuntimeAssets.decodeTempName(".hidden"))
        XCTAssertNil(WechatRuntimeAssets.decodeTempName("C:file.jpg"))
        XCTAssertNil(WechatRuntimeAssets.decodeTempName("a\\b.jpg"))
    }

    func testTempURLsLiveOnThePageOrigin() {
        XCTAssertEqual(
            WechatRuntimeAssets.tempURL("clip.mp4")?.absoluteString,
            "qchat-wechat://host/wechat-tmp/clip.mp4"
        )
    }

    func testTempMimeTypesCoverPickedMedia() {
        XCTAssertEqual(WechatRuntimeAssets.mimeType("IMG_0001.HEIC"), "image/heic")
        XCTAssertEqual(WechatRuntimeAssets.mimeType("clip.m4v"), "video/mp4")
        XCTAssertEqual(WechatRuntimeAssets.mimeType("voice.flac"), "audio/flac")
        XCTAssertEqual(WechatRuntimeAssets.mimeType("report.pdf"), "application/pdf")
    }
}
