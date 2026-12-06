import Foundation

/// Per-app `wx.setStorage*` storage.
///
/// Values are stored as `{ "data": ..., "dataType": ... }` JSON so an object or
/// array survives a round trip unchanged, matching the Node host and the
/// Android `WechatStorage.kt`. Keys are namespaced by app id in
/// `UserDefaults.standard`, so two Mini Apps never share keys and `clear` can
/// remove exactly this app's entries without touching the rest of the app.
final class WechatStorage {
    private let defaults: UserDefaults
    private let prefix: String
    private let lock = NSLock()

    init(appId: String) {
        self.defaults = .standard
        self.prefix = "qchat-wechat:" + Self.safeName(appId) + ":"
    }

    func set(
        api: String,
        key: String,
        data: Any?,
        dataType: String?
    ) -> [String: Any] {
        var wrapper: [String: Any] = ["data": data ?? NSNull()]
        if let dataType, !dataType.isEmpty {
            wrapper["dataType"] = dataType
        }
        guard JSONSerialization.isValidJSONObject(wrapper),
              let encoded = try? JSONSerialization.data(withJSONObject: wrapper),
              let text = String(data: encoded, encoding: .utf8) else {
            return ["errMsg": "\(api):fail invalid data"]
        }
        lock.lock()
        defaults.set(text, forKey: storageKey(key))
        lock.unlock()
        return ["errMsg": "\(api):ok"]
    }

    func get(api: String, key: String) -> [String: Any] {
        lock.lock()
        let raw = defaults.string(forKey: storageKey(key))
        lock.unlock()

        guard let raw,
              let data = raw.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data),
              let wrapper = object as? [String: Any] else {
            return ["errMsg": "\(api):fail data not found"]
        }

        var result: [String: Any] = [
            "errMsg": "\(api):ok",
            "data": wrapper["data"] ?? NSNull()
        ]
        if let dataType = wrapper["dataType"] {
            result["dataType"] = dataType
        }
        return result
    }

    func remove(api: String, key: String) -> [String: Any] {
        lock.lock()
        defaults.removeObject(forKey: storageKey(key))
        lock.unlock()
        return ["errMsg": "\(api):ok"]
    }

    func clear(api: String) -> [String: Any] {
        lock.lock()
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix(prefix) {
            defaults.removeObject(forKey: key)
        }
        lock.unlock()
        return ["errMsg": "\(api):ok"]
    }

    func info() -> [String: Any] {
        lock.lock()
        let all = defaults.dictionaryRepresentation()
        lock.unlock()

        var keys: [String] = []
        var size = 0
        for (key, value) in all where key.hasPrefix(prefix) {
            guard let text = value as? String else { continue }
            let stored = String(key.dropFirst(prefix.count))
            keys.append(stored)
            size += stored.utf8.count
            size += text.utf8.count
        }
        keys.sort()

        return [
            "errMsg": "getStorageInfo:ok",
            "keys": keys,
            "currentSize": size,
            "limitSize": 10240
        ]
    }

    private func storageKey(_ key: String) -> String {
        prefix + key
    }

    private static func safeName(_ value: String) -> String {
        let allowed = CharacterSet(
            charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-"
        )
        let mapped = value.unicodeScalars.map { scalar -> Character in
            allowed.contains(scalar) ? Character(scalar) : "_"
        }
        return String(mapped.prefix(96))
    }
}
