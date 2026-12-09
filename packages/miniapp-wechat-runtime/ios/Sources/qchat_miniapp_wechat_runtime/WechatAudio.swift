import AVFoundation
import Foundation

/// The native audio APIs behind the Base Library's audio wrappers.
///
/// `wx.createInnerAudioContext`, `wx.getBackgroundAudioManager`,
/// `wx.getRecorderManager`, `wx.playBackgroundAudio` and the legacy
/// `wx.playVoice` family all serialise an invoke and wait for the client process
/// to drive the platform player or recorder; the page WebView cannot. This class
/// answers those invokes with the real AVFoundation stack:
///
/// - every `InnerAudioContext` is one `AVPlayer`
///   (`createAudioInstance`, `setAudioState`, `operateAudio`, `getAudioState`,
///   `destroyAudioInstance`) and publishes `onAudioStateChange` events;
/// - `BackgroundAudioManager` owns a separate `AVPlayer` on a playback audio
///   session and publishes `onBackgroundAudioStateChange`; the legacy
///   `playBackgroundAudio` calls (`operateMusicPlayer`, `getMusicPlayerState`)
///   use the same player;
/// - `RecorderManager` (`operateRecorder`) records AAC (`.m4a`) and PCM
///   (`.wav`) with `AVAudioRecorder` and publishes `onRecorderStateChange` with
///   the real `tempFilePath`, duration and file size;
/// - `wx.startRecord` / `wx.stopRecord` and `wx.playVoice` are the legacy
///   aliases of the same recorder and a dedicated voice player.
///
/// Recording asks the embedder for the microphone through
/// ``WechatPermissionHandler`` before it opens the device, so QChat's sheet and
/// the iOS prompt run first. The background player uses the `playback` audio
/// session category, which keeps playing while the app is in the background
/// because the app declares the `audio` background mode.
final class WechatAudio {
    /// Every invoke name answered by `handle(api:args:complete:)`.
    static let apis: Set<String> = [
        "createAudioInstance",
        "createAudioInstanceAsync",
        "destroyAudioInstance",
        "getAudioState",
        "setAudioState",
        "operateAudio",
        "setBackgroundAudioState",
        "getBackgroundAudioState",
        "operateBackgroundAudio",
        "operateMusicPlayer",
        "getMusicPlayerState",
        "operateRecorder",
        "startRecord",
        "stopRecord",
        "playVoice",
        "pauseVoice",
        "stopVoice"
    ]

    private let appId: String
    private let permission: WechatPermissionHandler?
    private let publish: (String, Any) -> Void
    private let main = DispatchQueue.main
    private var disposed = false

    private var instances: [String: Instance] = [:]
    private var nextInstance = 0

    private lazy var background = Background(appId: appId, audio: self)
    private let voice = Voice()
    private let recorder = Recorder()

    /// The pending `wx.startRecord` callback, answered by `wx.stopRecord`.
    private var legacyRecordCompletion: (([String: Any]) -> Void)?
    private var legacyRecordApi = "startRecord"

    init(
        appId: String,
        permission: WechatPermissionHandler?,
        publish: @escaping (String, Any) -> Void
    ) {
        self.appId = appId
        self.permission = permission
        self.publish = publish
    }

    /// Answer one invoke. A `nil` result means the answer arrives later through
    /// `complete` (the recorder permission prompt is the asynchronous path).
    func handle(
        api: String,
        args: [String: Any],
        complete: @escaping ([String: Any]) -> Void
    ) -> [String: Any]? {
        switch api {
        case "createAudioInstance", "createAudioInstanceAsync":
            let id = "audio-\(nextInstance + 1)"
            nextInstance += 1
            instances[id] = Instance(id: id, audio: self)
            return ["errMsg": "\(api):ok", "audioId": id]

        case "destroyAudioInstance":
            guard let instance = instance(args) else { return fail(api, "no such audio") }
            instance.player.teardown()
            instances.removeValue(forKey: instance.id)
            return ok(api)

        case "getAudioState":
            guard let instance = instance(args) else { return fail(api, "no such audio") }
            return instance.player.state().merging(["errMsg": "\(api):ok"]) { _, new in new }

        case "setAudioState":
            guard let instance = instance(args) else { return fail(api, "no such audio") }
            return instance.player.setState(args, api: api)

        case "operateAudio":
            guard let instance = instance(args) else { return fail(api, "no such audio") }
            return instance.player.operate(args, api: api)

        case "setBackgroundAudioState":
            return background.setState(args, api: api)

        case "getBackgroundAudioState":
            return background.statePayload().merging(["errMsg": "\(api):ok"]) { _, new in new }

        case "operateBackgroundAudio":
            return background.operate(args, api: api)

        case "operateMusicPlayer":
            return background.operateMusicPlayer(args, api: api)

        case "getMusicPlayerState":
            return background.musicPlayerState(api: api)

        case "operateRecorder":
            return operateRecorder(args: args, complete: complete)

        case "startRecord":
            return startLegacyRecord(api: api, args: args, complete: complete)

        case "stopRecord":
            return stopLegacyRecord(api: api, complete: complete)

        case "playVoice":
            return playVoice(api: api, args: args)

        case "pauseVoice":
            return pauseVoice(api: api)

        case "stopVoice":
            return stopVoice(api: api)

        default:
            return fail(api, "not supported")
        }
    }

    func dispose() {
        guard !disposed else { return }
        disposed = true
        let block = {
            self.instances.values.forEach { $0.player.teardown() }
            self.instances.removeAll()
            self.background.player.teardown()
            self.voice.teardown()
            self.recorder.cancel()
        }
        if Thread.isMainThread {
            block()
        } else {
            main.sync(execute: block)
        }
    }

    // MARK: - Shared player

    /// One `AVPlayer` plus the state the Base Library's `InnerAudioContext`
    /// reads back through `getAudioState`.
    private final class Player {
        let onEvent: (String, String?) -> Void
        let prepareSession: () -> Void
        let resolveSource: (String) -> URL?

        var source = ""
        var startMs: Double = 0
        var paused = true
        var volume: Double = 1
        var autoplay = false
        var loop = false
        var playbackRate: Double = 1
        var durationMs: Double = 0
        var bufferedMs: Double = 0
        var pendingPlay = false

        private var avPlayer: AVPlayer?
        private var item: AVPlayerItem?
        private var statusObservation: NSKeyValueObservation?
        private var endObserver: NSObjectProtocol?

        init(
            onEvent: @escaping (String, String?) -> Void,
            prepareSession: @escaping () -> Void,
            resolveSource: @escaping (String) -> URL?
        ) {
            self.onEvent = onEvent
            self.prepareSession = prepareSession
            self.resolveSource = resolveSource
        }

        deinit {
            teardown()
        }

        func load(url: URL) {
            teardown()
            durationMs = 0
            bufferedMs = 0
            let item = AVPlayerItem(url: url)
            self.item = item
            let player = AVPlayer(playerItem: item)
            avPlayer = player
            player.volume = Float(volume)
            player.actionAtItemEnd = loop ? .none : .pause
            statusObservation = item.observe(\.status, options: [.new, .initial]) {
                [weak self] item, _ in
                guard let self else { return }
                switch item.status {
                case .readyToPlay:
                    let seconds = item.duration.seconds
                    self.durationMs = seconds.isFinite ? seconds * 1000 : 0
                    if self.startMs > 0, self.durationMs > 0, self.startMs < self.durationMs {
                        self.seekSilently(self.startMs)
                    }
                    self.onEvent("canplay", nil)
                    if self.pendingPlay || self.autoplay || !self.paused {
                        self.play()
                    }
                case .failed:
                    self.onEvent("error", item.error?.localizedDescription ?? "load failed")
                default:
                    break
                }
            }
            endObserver = NotificationCenter.default.addObserver(
                forName: .AVPlayerItemDidPlayToEndTime,
                object: item,
                queue: .main
            ) { [weak self] _ in
                guard let self else { return }
                if self.loop {
                    self.avPlayer?.seek(to: .zero)
                    self.play()
                } else {
                    self.paused = true
                    self.onEvent("ended", nil)
                }
            }
            onEvent("waiting", nil)
        }

        func play() {
            guard let player = avPlayer else { return }
            if item?.status != .readyToPlay {
                pendingPlay = true
                return
            }
            prepareSession()
            player.play()
            if playbackRate != 1 {
                player.rate = Float(playbackRate)
            }
            paused = false
            pendingPlay = false
            onEvent("play", nil)
        }

        func pause(publish: Bool = true) {
            paused = true
            pendingPlay = false
            avPlayer?.pause()
            if publish { onEvent("pause", nil) }
        }

        func stop() {
            paused = true
            pendingPlay = false
            avPlayer?.pause()
            seekSilently(0)
            onEvent("stop", nil)
        }

        func seek(_ milliseconds: Double) {
            onEvent("seeking", nil)
            seekSilently(max(0, milliseconds))
            onEvent("seeked", nil)
        }

        private func seekSilently(_ milliseconds: Double) {
            let time = CMTime(seconds: milliseconds / 1000, preferredTimescale: 1000)
            avPlayer?.seek(
                to: time,
                toleranceBefore: .zero,
                toleranceAfter: .zero
            ) { _ in }
        }

        func applyRate() {
            guard let player = avPlayer, player.timeControlStatus == .playing else { return }
            player.rate = Float(playbackRate)
        }

        func setVolume(_ value: Double) {
            volume = min(max(value, 0), 1)
            avPlayer?.volume = Float(volume)
        }

        func setLoop(_ value: Bool) {
            loop = value
            avPlayer?.actionAtItemEnd = value ? .none : .pause
        }

        func setState(_ args: [String: Any], api: String) -> [String: Any] {
            var reload: URL?
            if let raw = args["src"] as? String, raw != source {
                source = raw
                paused = true
                reload = resolveSource(raw)
                if reload == nil {
                    onEvent("error", "Failed to set src, the src \(raw) is invalid.")
                }
            }
            if let number = number(args["startTime"]) {
                startMs = max(0, number)
            }
            if let number = number(args["volume"]) {
                setVolume(number)
            }
            if let value = args["autoplay"] as? Bool {
                autoplay = value
            }
            if let value = args["loop"] as? Bool {
                setLoop(value)
            }
            if let number = number(args["playbackRate"]) {
                playbackRate = min(max(number, 0.5), 2)
                applyRate()
            }
            if let url = reload {
                load(url: url)
            }
            if let value = args["paused"] as? Bool {
                if value {
                    pause(publish: false)
                } else {
                    play()
                }
            }
            return ok(api)
        }

        func operate(_ args: [String: Any], api: String) -> [String: Any] {
            switch args["operationType"] as? String ?? "" {
            case "play": play()
            case "pause": pause()
            case "stop": stop()
            case "seek": seek(number(args["currentTime"]) ?? 0)
            default: return fail(api, "parameter error")
            }
            return ok(api)
        }

        func state() -> [String: Any] {
            var result: [String: Any] = [
                "src": source,
                "startTime": startMs,
                "paused": paused,
                "volume": volume,
                "autoplay": autoplay,
                "loop": loop,
                "buffered": buffered()
            ]
            result["currentTime"] = position()
            result["duration"] = duration()
            return result
        }

        func position() -> Double {
            guard let seconds = avPlayer?.currentTime().seconds, seconds.isFinite else {
                return 0
            }
            return max(0, seconds * 1000)
        }

        func duration() -> Double {
            if let seconds = item?.duration.seconds, seconds.isFinite, seconds > 0 {
                durationMs = seconds * 1000
            }
            return durationMs
        }

        func buffered() -> Double {
            guard let range = item?.loadedTimeRanges.last?.timeRangeValue else {
                return bufferedMs
            }
            let end = CMTimeGetSeconds(range.start) + CMTimeGetSeconds(range.duration)
            if end.isFinite {
                bufferedMs = max(0, end * 1000)
            }
            return bufferedMs
        }

        func teardown() {
            statusObservation?.invalidate()
            statusObservation = nil
            if let endObserver {
                NotificationCenter.default.removeObserver(endObserver)
            }
            endObserver = nil
            avPlayer?.pause()
            avPlayer = nil
            item = nil
            pendingPlay = false
        }

        /// Report a source or session failure through the same event channel the
        /// platform player uses.
        func report(_ message: String) {
            onEvent("error", message)
        }
    }

    // MARK: - Inner audio instances

    private final class Instance {
        let id: String
        let player: Player

        init(id: String, audio: WechatAudio) {
            self.id = id
            player = Player(
                onEvent: { [weak audio] state, error in
                    guard let audio else { return }
                    audio.publishAudioState(id: id, state: state, error: error)
                },
                prepareSession: { [weak audio] in audio?.prepareInnerSession() },
                resolveSource: { [weak audio] raw in audio?.resolve(raw) }
            )
        }
    }

    private func instance(_ args: [String: Any]) -> Instance? {
        guard let id = args["audioId"] as? String else { return nil }
        return instances[id]
    }

    private func publishAudioState(id: String, state: String, error: String?) {
        var payload: [String: Any] = ["audioId": id, "state": state]
        if let instance = instances[id] {
            payload["currentTime"] = instance.player.position()
            payload["duration"] = instance.player.duration()
            payload["buffered"] = instance.player.buffered()
        }
        if let error {
            payload["errMsg"] = error
            payload["errCode"] = -1
        }
        send("onAudioStateChange", payload)
    }

    // MARK: - Background audio

    private final class Background {
        let player: Player
        let appId: String
        var title = ""
        var epname = ""
        var singer = ""
        var coverImgUrl = ""
        var description = ""
        var referrerPolicy = ""
        var active = false

        init(appId: String, audio: WechatAudio) {
            self.appId = appId
            player = Player(
                onEvent: { [weak audio] state, error in
                    audio?.publishBackgroundState(state: state, error: error)
                },
                prepareSession: { [weak audio] in audio?.prepareBackgroundSession() },
                resolveSource: { raw in wechatAudioResolve(raw, appId: appId) }
            )
        }

        func setState(_ args: [String: Any], api: String) -> [String: Any] {
            var reload: URL?
            if let raw = args["src"] as? String, raw != player.source {
                player.source = raw
                player.paused = true
                reload = wechatAudioResolve(raw, appId: appId)
                if reload == nil {
                    player.report("Failed to set src, the src \(raw) is invalid.")
                }
            }
            if let value = args["title"] as? String { title = value }
            if let value = args["epname"] as? String { epname = value }
            if let value = args["singer"] as? String { singer = value }
            if let value = args["coverImgUrl"] as? String { coverImgUrl = value }
            if let value = args["description"] as? String { description = value }
            if let value = args["referrerPolicy"] as? String { referrerPolicy = value }
            if let number = number(args["startTime"]) { player.startMs = max(0, number * 1000) }
            if let number = number(args["playbackRate"]) {
                player.playbackRate = min(max(number, 0.5), 2)
            }
            if let url = reload {
                active = true
                player.load(url: url)
            }
            return ok(api)
        }

        func operate(_ args: [String: Any], api: String) -> [String: Any] {
            switch args["operationType"] as? String ?? "" {
            case "play":
                active = true
                player.play()
            case "pause":
                player.pause()
            case "seek":
                player.seek(max(0, number(args["currentTime"]) ?? 0) * 1000)
            case "stop":
                active = false
                player.stop()
            default:
                return fail(api, "parameter error")
            }
            return ok(api)
        }

        func operateMusicPlayer(_ args: [String: Any], api: String) -> [String: Any] {
            switch args["operationType"] as? String ?? "" {
            case "play":
                let raw = firstNonEmpty(
                    args["dataUrl"] as? String,
                    args["serverUrl"] as? String,
                    args["src"] as? String
                )
                guard !raw.isEmpty, let url = wechatAudioResolve(raw, appId: appId) else {
                    return fail(api, "parameter error")
                }
                player.source = raw
                title = firstNonEmpty(args["name"] as? String, args["title"] as? String)
                singer = args["singer"] as? String ?? ""
                coverImgUrl = args["coverImgUrl"] as? String ?? ""
                player.startMs = max(0, number(args["startTime"]) ?? 0) * 1000
                player.paused = false
                player.pendingPlay = true
                active = true
                player.load(url: url)
            case "pause":
                player.pause()
            case "seek":
                let seconds = number(args["position"]) ?? number(args["currentTime"]) ?? 0
                player.seek(max(0, seconds) * 1000)
            case "stop":
                active = false
                player.stop()
            default:
                return fail(api, "parameter error")
            }
            return ok(api)
        }

        func statePayload() -> [String: Any] {
            // The Base Library exposes background audio in seconds, while the
            // shared player stores milliseconds; convert at this boundary.
            var result = player.state()
            for key in ["startTime", "currentTime", "duration", "buffered"] {
                if let value = result[key] as? Double {
                    result[key] = value / 1000
                }
            }
            result["title"] = title
            result["epname"] = epname
            result["singer"] = singer
            result["coverImgUrl"] = coverImgUrl
            result["description"] = description
            result["referrerPolicy"] = referrerPolicy
            return result
        }

        func musicPlayerState(api: String) -> [String: Any] {
            let position = player.position() / 1000
            let duration = player.duration() / 1000
            let status: Int
            if !active || player.source.isEmpty {
                status = 0
            } else if player.paused {
                status = 1
            } else {
                status = 2
            }
            return ok(api)
                .merging([
                    "currentPosition": position,
                    "duration": duration,
                    "status": status
                ]) { _, new in new }
        }
    }

    private func publishBackgroundState(state: String, error: String?) {
        var payload = background.statePayload()
        payload["state"] = state
        if let error { payload["errMsg"] = error }
        send("onBackgroundAudioStateChange", payload)
    }

    // MARK: - Recorder

    private final class Recorder {
        var recorder: AVAudioRecorder?
        var fileURL: URL?
        var displayPath = ""
        var startedAt: Date?
        var maxMs: Double = 60_000
        var timer: DispatchWorkItem?
        var stopping = false

        func cancel() {
            timer?.cancel()
            timer = nil
            stopping = true
            recorder?.stop()
            recorder = nil
            fileURL = nil
            displayPath = ""
            startedAt = nil
        }
    }

    private func operateRecorder(
        args: [String: Any],
        complete: @escaping ([String: Any]) -> Void
    ) -> [String: Any]? {
        switch args["operationType"] as? String ?? "" {
        case "start":
            withMicrophone(api: "operateRecorder", complete: complete) {
                complete(self.startRecorder(args))
            }
            return nil
        case "pause":
            recorder.recorder?.pause()
            publishRecorder("pause")
            return ok("operateRecorder")
        case "resume":
            recorder.recorder?.record()
            publishRecorder("resume")
            return ok("operateRecorder")
        case "stop":
            finishRecorder { complete($0) }
            return nil
        default:
            return fail("operateRecorder", "parameter error")
        }
    }

    private func startRecorder(_ args: [String: Any]) -> [String: Any] {
        if recorder.recorder != nil {
            return fail("operateRecorder", "recorder busy")
        }
        let format = (args["format"] as? String ?? "aac").lowercased()
        let sampleRate = Int(number(args["sampleRate"]) ?? 8000)
        let channels = max(1, min(Int(number(args["numberOfChannels"]) ?? 2), 2))
        let bitRate = Int(number(args["encodeBitRate"]) ?? 48000)
        let duration = min(max(number(args["duration"]) ?? 60_000, 1000), 600_000)
        let name = "wx_audio_\(Int(Date().timeIntervalSince1970 * 1000))_\(UUID().uuidString.prefix(8))"
        let folder = WechatRuntimeAssets.tempDirectory()

        let settings: [String: Any]
        let file: URL
        switch format {
        case "aac":
            file = folder.appendingPathComponent("\(name).m4a")
            settings = [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: max(8000, min(sampleRate, 48000)),
                AVNumberOfChannelsKey: channels,
                AVEncoderBitRateKey: max(8000, min(bitRate, 320_000)),
                AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue
            ]
        case "wav":
            file = folder.appendingPathComponent("\(name).wav")
            settings = [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVSampleRateKey: max(8000, min(sampleRate, 48000)),
                AVNumberOfChannelsKey: channels,
                AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsFloatKey: false,
                AVLinearPCMIsBigEndianKey: false
            ]
        default:
            return fail("operateRecorder", "format not supported")
        }

        do {
            prepareRecordSession()
            let recorder = try AVAudioRecorder(url: file, settings: settings)
            guard recorder.record() else {
                return fail("operateRecorder", "recorder unavailable")
            }
            self.recorder.recorder = recorder
            self.recorder.fileURL = file
            self.recorder.displayPath = "wxfile://tmp/\(file.lastPathComponent)"
            self.recorder.startedAt = Date()
            self.recorder.maxMs = duration
            self.recorder.stopping = false
            let timer = DispatchWorkItem { [weak self] in
                self?.finishRecorder { _ in }
            }
            self.recorder.timer = timer
            main.asyncAfter(deadline: .now() + duration / 1000, execute: timer)
            publishRecorder("start")
            return ok("operateRecorder")
        } catch {
            return fail("operateRecorder", "recorder unavailable")
        }
    }

    private func finishRecorder(_ complete: @escaping ([String: Any]) -> Void) {
        if recorder.stopping {
            complete(fail("operateRecorder", "recorder busy"))
            return
        }
        recorder.stopping = true
        recorder.timer?.cancel()
        recorder.timer = nil
        let active = recorder.recorder
        let file = recorder.fileURL
        let displayPath = recorder.displayPath
        let started = recorder.startedAt
        let durationMs = min(
            max((active?.currentTime ?? 0) * 1000, 0),
            recorder.maxMs
        )
        active?.stop()
        recorder.recorder = nil
        recorder.fileURL = nil
        recorder.displayPath = ""
        recorder.startedAt = nil

        let size = file
            .flatMap { try? FileManager.default.attributesOfItem(atPath: $0.path)[.size] as? NSNumber }
            .map { $0.int64Value } ?? 0
        guard let file, size > 0, started != nil else {
            recorder.stopping = false
            return failRecorder("record too short", complete: complete)
        }
        let duration = max(durationMs, 0)
        let payload: [String: Any] = [
            "state": "stop",
            "tempFilePath": displayPath,
            "duration": Int(duration),
            "fileSize": size
        ]
        send("onRecorderStateChange", payload)
        let result = ok("operateRecorder").merging(payload.filter { $0.key != "state" }) {
            _, new in new
        }
        complete(result)
        let legacy = legacyRecordCompletion
        legacyRecordCompletion = nil
        if let legacy {
            legacy(
                ok(legacyRecordApi).merging([
                    "tempFilePath": displayPath,
                    "duration": Int(duration),
                    "fileSize": size
                ]) { _, new in new }
            )
        }
        recorder.stopping = false
    }

    private func failRecorder(
        _ reason: String,
        complete: @escaping ([String: Any]) -> Void
    ) {
        send("onRecorderStateChange", ["state": "error", "errMsg": reason])
        complete(fail("operateRecorder", reason))
        let legacy = legacyRecordCompletion
        legacyRecordCompletion = nil
        legacy?(fail(legacyRecordApi, reason))
    }

    private func publishRecorder(_ state: String) {
        send("onRecorderStateChange", ["state": state])
    }

    private func withMicrophone(
        api: String,
        complete: @escaping ([String: Any]) -> Void,
        work: @escaping () -> Void
    ) {
        guard let permission else {
            complete(fail(api, "no permission handler"))
            return
        }
        permission.request(permission: WechatPermission.microphone) { [weak self] granted in
            guard let self else { return }
            self.main.async {
                guard !self.disposed else { return }
                if granted {
                    work()
                } else {
                    complete(fail(api, "auth deny"))
                }
            }
        }
    }

    // MARK: - Legacy wx.startRecord / wx.stopRecord

    private func startLegacyRecord(
        api: String,
        args: [String: Any],
        complete: @escaping ([String: Any]) -> Void
    ) -> [String: Any]? {
        if recorder.recorder != nil {
            return fail(api, "recorder busy")
        }
        legacyRecordCompletion = nil
        legacyRecordApi = api
        var request: [String: Any] = [
            "format": "aac",
            "duration": number(args["duration"]) ?? 60_000,
            "sampleRate": 8000,
            "encodeBitRate": 48000,
            "numberOfChannels": 1
        ]
        if let duration = args["duration"] {
            request["duration"] = duration
        }
        withMicrophone(api: api, complete: complete) {
            let result = self.startRecorder(request)
            if (result["errMsg"] as? String ?? "").hasPrefix("operateRecorder:ok") {
                // `wx.startRecord` answers only when the recording stops, with
                // the `tempFilePath`; the bridge keeps this callback until then.
                self.legacyRecordCompletion = complete
            } else {
                self.legacyRecordCompletion = nil
                complete(fail(api, "recorder unavailable"))
            }
        }
        return nil
    }

    private func stopLegacyRecord(
        api: String,
        complete: @escaping ([String: Any]) -> Void
    ) -> [String: Any]? {
        if recorder.recorder == nil {
            return fail(api, "not recording")
        }
        finishRecorder { result in
            if (result["errMsg"] as? String ?? "").hasPrefix("operateRecorder:ok") {
                complete(
                    ok(api).merging([
                        "tempFilePath": result["tempFilePath"] ?? "",
                        "duration": result["duration"] ?? 0,
                        "fileSize": result["fileSize"] ?? 0
                    ]) { _, new in new }
                )
            } else {
                complete(fail(api, "record too short"))
            }
        }
        return nil
    }

    // MARK: - Voice player (legacy wx.playVoice)

    private final class Voice {
        var player: AVPlayer?
        var observer: NSObjectProtocol?

        func teardown() {
            if let observer {
                NotificationCenter.default.removeObserver(observer)
            }
            observer = nil
            player?.pause()
            player = nil
        }
    }

    private func playVoice(api: String, args: [String: Any]) -> [String: Any] {
        let raw = firstNonEmpty(args["filePath"] as? String, args["src"] as? String)
        guard !raw.isEmpty, let url = resolve(raw) else {
            return fail(api, "no such file")
        }
        voice.teardown()
        prepareVoiceSession()
        let player = AVPlayer(url: url)
        voice.player = player
        voice.observer = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: player.currentItem,
            queue: .main
        ) { [weak self] _ in
            self?.send("onVoicePlayEnd", [:])
        }
        player.play()
        return ok(api)
    }

    private func pauseVoice(api: String) -> [String: Any] {
        voice.player?.pause()
        return ok(api)
    }

    private func stopVoice(api: String) -> [String: Any] {
        voice.teardown()
        return ok(api)
    }

    // MARK: - Audio session

    private func prepareInnerSession() {
        // `obeyMuteSwitch` defaults to true, so inner audio uses the ambient
        // category and respects the ring switch, like WeChat. A background
        // player keeps the playback category alive.
        if !background.active {
            activate(.ambient)
        }
    }

    private func prepareBackgroundSession() {
        activate(.playback)
    }

    private func prepareRecordSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
        try? session.setActive(true)
    }

    private func prepareVoiceSession() {
        activate(.ambient)
    }

    private func activate(_ category: AVAudioSession.Category) {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(category, mode: .default)
        try? session.setActive(true)
    }

    // MARK: - Helpers

    private func resolve(_ raw: String) -> URL? {
        wechatAudioResolve(raw, appId: appId)
    }

    private func send(_ event: String, _ payload: [String: Any]) {
        let block = { [weak self] in
            guard let self, !self.disposed else { return }
            self.publish(event, payload)
        }
        if Thread.isMainThread {
            block()
        } else {
            main.async(execute: block)
        }
    }
}

// MARK: - File-scope helpers

/// `AVPlayer` state is serialised onto the caller's dictionary; these helpers
/// keep the JSON parsing in one place.
private func number(_ value: Any?) -> Double? {
    switch value {
    case let number as NSNumber:
        return number.doubleValue
    case let text as String:
        return Double(text)
    default:
        return nil
    }
}

private func firstNonEmpty(_ values: String?...) -> String {
    for value in values {
        if let value, !value.isEmpty { return value }
    }
    return ""
}

private func ok(_ api: String) -> [String: Any] {
    ["errMsg": "\(api):ok"]
}

private func fail(_ api: String, _ reason: String) -> [String: Any] {
    ["errMsg": "\(api):fail \(reason)"]
}

/// Resolve a media source without an audio instance; used by the background
/// manager before it creates its player.
private func wechatAudioResolve(_ raw: String, appId: String) -> URL? {
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { return nil }
    if text.hasPrefix("wxfile://") ||
        text.hasPrefix("http://wxfile.open.weixin.qq.com/") {
        guard let url = URL(string: text) else { return nil }
        return WechatFileSystem.resolveForServing(url, appId: appId)
    }
    if text.hasPrefix("http://") || text.hasPrefix("https://") {
        return URL(string: text)
    }
    let file = URL(fileURLWithPath: text)
    return FileManager.default.fileExists(atPath: file.path) ? file : nil
}
