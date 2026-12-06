import Foundation

/// JSON helpers shared by the service realm, the view shells and the bridge.
///
/// Values cross the JavaScript boundary as strings because neither `JSExport`
/// nor `WKScriptMessageHandler` carries a typed JSON object across in both
/// directions. The encoder mirrors the Android host (`WechatJson.kt`):
/// `<` is escaped so a payload can be embedded in a host page script without
/// closing the tag, and `nil` becomes `null`.
enum WechatJson {
    private static let maxWebviewIds = 64

    /// Parse any JSON value, or nil when the text is absent/invalid/`null`.
    static func parseValue(_ text: String?) -> Any? {
        guard let text, !text.isEmpty, text != "null" else { return nil }
        guard let data = text.data(using: .utf8) else { return nil }
        let value = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
        if value is NSNull { return nil }
        return value
    }

    static func parseObject(_ text: String?) -> [String: Any]? {
        parseValue(text) as? [String: Any]
    }

    /// Normalise `webviewIds`: WeChat accepts a number or an array and the
    /// service drops id 0, so the host does too.
    static func parseIds(_ value: Any?) -> [Int] {
        var order: [Int] = []
        var seen = Set<Int>()
        func add(_ raw: Int) {
            guard raw >= 1, !seen.contains(raw) else { return }
            seen.insert(raw)
            order.append(raw)
        }

        switch value {
        case let number as NSNumber:
            add(number.intValue)
        case let array as [Any]:
            for item in array {
                if let number = item as? NSNumber {
                    add(number.intValue)
                } else if let text = item as? String, let number = Int(text) {
                    add(number)
                }
            }
        case let text as String:
            return parseIds(parseValue(text))
        default:
            break
        }

        return Array(order.prefix(maxWebviewIds))
    }

    /// Serialise a value as a JavaScript expression.
    static func scriptJson(_ value: Any?) -> String {
        guard let data = try? JSONSerialization.data(
            withJSONObject: value ?? NSNull(),
            options: [.fragmentsAllowed]
        ), let text = String(data: data, encoding: .utf8) else {
            return "null"
        }
        return text.replacingOccurrences(of: "<", with: "\\u003c")
    }

    /// Quote a string for embedding in a JavaScript expression.
    static func quote(_ value: String) -> String {
        guard let data = try? JSONSerialization.data(
            withJSONObject: value,
            options: [.fragmentsAllowed]
        ), let text = String(data: data, encoding: .utf8) else {
            return "\"\""
        }
        return text.replacingOccurrences(of: "<", with: "\\u003c")
    }
}
