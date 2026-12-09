import XCTest
@testable import qchat_miniapp_wechat_runtime

/// The parameter contract between the WeChat base library and the iOS
/// `chooseLocation` picker.
///
/// WeChat treats `latitude` and `longitude` as one optional pair; a partial pair
/// must not centre the map on half a coordinate. The result must carry the exact
/// keys the base library reads, and the failure/cancel shapes must match the
/// media pickers so the same routing applies.
final class WechatLocationTests: XCTestCase {
    func testCoordinatesAreOptionalAndStringsAreAccepted() {
        let empty = WechatLocationPicker.fromArgs(api: "chooseLocation", args: [:]) { _ in }
        XCTAssertNil(empty.latitude)
        XCTAssertNil(empty.longitude)

        let numbers = WechatLocationPicker.fromArgs(
            api: "chooseLocation",
            args: ["latitude": 21.0278, "longitude": 105.8342]
        ) { _ in }
        XCTAssertEqual(numbers.latitude, 21.0278)
        XCTAssertEqual(numbers.longitude, 105.8342)

        // The base library passes the page's numbers through, but a string pair
        // is common in the wild and WeChat accepts it.
        let strings = WechatLocationPicker.fromArgs(
            api: "chooseLocation",
            args: ["latitude": "21.0278", "longitude": "105.8342"]
        ) { _ in }
        XCTAssertEqual(strings.latitude, 21.0278)
        XCTAssertEqual(strings.longitude, 105.8342)
    }

    func testAHalfPairIsIgnored() {
        let latitudeOnly = WechatLocationPicker.fromArgs(
            api: "chooseLocation",
            args: ["latitude": 21.0278]
        ) { _ in }
        XCTAssertNil(latitudeOnly.latitude)
        XCTAssertNil(latitudeOnly.longitude)

        let longitudeOnly = WechatLocationPicker.fromArgs(
            api: "chooseLocation",
            args: ["longitude": 105.8342]
        ) { _ in }
        XCTAssertNil(longitudeOnly.latitude)
        XCTAssertNil(longitudeOnly.longitude)
    }

    func testZeroIsARealCoordinate() {
        let request = WechatLocationPicker.fromArgs(
            api: "chooseLocation",
            args: ["latitude": 0, "longitude": 0]
        ) { _ in }
        XCTAssertEqual(request.latitude, 0)
        XCTAssertEqual(request.longitude, 0)
    }

    func testAnswersUseWeChatsChooseLocationShape() {
        let ok = WechatLocationPicker.success(
            latitude: 21.0278,
            longitude: 105.8342,
            name: "Hoan Kiem",
            address: "Ha Noi"
        )
        XCTAssertEqual(ok["errMsg"] as? String, "chooseLocation:ok")
        XCTAssertEqual(ok["name"] as? String, "Hoan Kiem")
        XCTAssertEqual(ok["address"] as? String, "Ha Noi")
        XCTAssertEqual(ok["latitude"] as? Double, 21.0278)
        XCTAssertEqual(ok["longitude"] as? Double, 105.8342)

        XCTAssertEqual(
            WechatLocationPicker.cancel("chooseLocation")["errMsg"] as? String,
            "chooseLocation:fail cancel"
        )
        XCTAssertEqual(
            WechatLocationPicker.failure("chooseLocation", "no map")["errMsg"] as? String,
            "chooseLocation:fail no map"
        )
    }

    func testAutoLocateOnlyWithoutCoordinates() {
        let empty = WechatLocationPicker.fromArgs(
            api: "chooseLocation",
            args: [:],
            locate: { _ in },
            autoLocate: true
        )
        XCTAssertTrue(empty.autoLocate)

        let withCoordinates = WechatLocationPicker.fromArgs(
            api: "chooseLocation",
            args: ["latitude": 21.0278, "longitude": 105.8342],
            locate: { _ in },
            autoLocate: true
        )
        XCTAssertFalse(withCoordinates.autoLocate)

        let denied = WechatLocationPicker.fromArgs(
            api: "chooseLocation",
            args: [:]
        ) { _ in }
        XCTAssertFalse(denied.autoLocate)
    }

    func testLabelsFollowTheSystemLanguage() {
        XCTAssertEqual(
            WechatLocationPicker.labels(language: "vi")["title"],
            "Chọn vị trí"
        )
        XCTAssertEqual(
            WechatLocationPicker.labels(language: "zh-Hans")["title"],
            "选择位置"
        )
        XCTAssertEqual(
            WechatLocationPicker.labels(language: "en")["title"],
            "Choose location"
        )
    }
}
