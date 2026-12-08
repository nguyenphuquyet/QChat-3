import AVFoundation
import CoreMedia
import Foundation
import ImageIO
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// The media APIs on iOS.
///
/// `chooseImage`, `chooseMedia`, `chooseVideo` and `chooseMessageFile` cannot
/// answer inside the bridge call: the user first leaves the Mini Program for a
/// system picker. The dispatcher therefore answers `nil` (pending) and the
/// callback is resolved later from here, through the service or view host.
///
/// Only out-of-process system surfaces are used: `PHPickerViewController` for
/// the library (no photo-library permission), `UIImagePickerController` for the
/// camera and `UIDocumentPickerViewController` (`asCopy`) for files. Every
/// answer is copied into the app's `wechat-tmp` cache directory and returned as
/// a `qchat-wechat://host/wechat-tmp/<name>` URL, which the page's scheme
/// handler serves like the Android `WebViewAssetLoader` does.
final class WechatMediaPicker: NSObject {
    enum Mode: Equatable {
        case image
        case video
        case mix
        case file
    }

    struct Request {
        let api: String
        let mode: Mode
        let count: Int
        let album: Bool
        let camera: Bool
        let maxDuration: Int
        let fileType: String
        let extensions: [String]
    }

    private struct Chosen {
        let file: URL
        let name: String
    }

    static let shared = WechatMediaPicker()

    /// Main thread only. One pick at a time; a second call is answered with
    /// `cancel` instead of stacking a second controller.
    private var active = false
    private var finished = true
    private var request: Request?
    private var completion: (([String: Any]) -> Void)?
    private weak var presenter: UIViewController?
    private weak var presented: UIViewController?
    private var actionSheet: UIAlertController?

    // MARK: - Entry point

    func pick(
        request: Request,
        presenter: UIViewController,
        complete: @escaping ([String: Any]) -> Void
    ) {
        let begin: () -> Void = { [weak self] in
            self?.begin(request: request, presenter: presenter, complete: complete)
        }
        if Thread.isMainThread {
            begin()
        } else {
            DispatchQueue.main.async(execute: begin)
        }
    }

    private func begin(
        request: Request,
        presenter: UIViewController,
        complete: @escaping ([String: Any]) -> Void
    ) {
        guard !active else {
            complete(Self.failure(request.api, "cancel"))
            return
        }
        active = true
        finished = false
        self.request = request
        self.completion = complete
        self.presenter = presenter

        if request.camera && !request.album {
            openCamera(request)
        } else if request.album && !request.camera {
            openAlbum(request)
        } else {
            askSource(request)
        }
    }

    /// WeChat shows a sheet when `sourceType` carries both values.
    private func askSource(_ request: Request) {
        let sheet = UIAlertController(title: nil, message: nil, preferredStyle: .actionSheet)
        sheet.addAction(UIAlertAction(title: "拍摄", style: .default) { [weak self] _ in
            guard let self else { return }
            self.actionSheet = nil
            self.afterDismiss { self.openCamera(request) }
        })
        sheet.addAction(UIAlertAction(title: "从相册选择", style: .default) { [weak self] _ in
            guard let self else { return }
            self.actionSheet = nil
            self.afterDismiss { self.openAlbum(request) }
        })
        sheet.addAction(UIAlertAction(title: "取消", style: .cancel) { [weak self] _ in
            self?.actionSheet = nil
            self?.cancelNow()
        })
        // An action sheet is a popover on iPad and needs an anchor.
        if let popover = sheet.popoverPresentationController, let view = presenter?.view {
            popover.sourceView = view
            popover.sourceRect = CGRect(
                x: view.bounds.midX,
                y: view.bounds.midY,
                width: 1,
                height: 1
            )
            popover.permittedArrowDirections = []
        }
        actionSheet = sheet
        presenter?.present(sheet, animated: true)
    }

    /// Presenting immediately from an action handler races the sheet's own
    /// dismissal, so wait one run loop turn plus the animation.
    private func afterDismiss(_ body: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3, execute: body)
    }

    // MARK: - Album / camera / files

    private func openAlbum(_ request: Request) {
        switch request.mode {
        case .image, .video, .mix:
            var configuration = PHPickerConfiguration()
            switch request.mode {
            case .image:
                configuration.filter = .images
            case .video:
                configuration.filter = .videos
            default:
                configuration.filter = .any(of: [.images, .videos])
            }
            configuration.selectionLimit = max(1, request.count)
            let picker = PHPickerViewController(configuration: configuration)
            picker.delegate = self
            present(picker)

        case .file:
            let picker = UIDocumentPickerViewController(
                forOpeningContentTypes: [.item],
                asCopy: true
            )
            picker.allowsMultipleSelection = request.count > 1
            picker.delegate = self
            present(picker)
        }
    }

    private func openCamera(_ request: Request) {
        guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
            fail("camera unavailable")
            return
        }
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = self
        // WeChat's camera has a photo/video switch that the system controller
        // cannot express: only a video-only request records video, a mixed
        // `chooseMedia` takes a photo and leaves video to the album.
        let video = request.mode == .video
        picker.mediaTypes = [video ? UTType.movie.identifier : UTType.image.identifier]
        if video {
            picker.videoMaximumDuration = TimeInterval(request.maxDuration)
            picker.videoQuality = .typeHigh
        }
        present(picker)
    }

    private func present(_ controller: UIViewController) {
        guard let presenter, presenter.view.window != nil else {
            fail("no presenter")
            return
        }
        presented = controller
        presenter.present(controller, animated: true)
    }

    // MARK: - Results

    private func load(
        _ results: [PHPickerResult],
        into chosen: [Chosen],
        request: Request
    ) {
        guard let result = results.first else {
            if chosen.isEmpty {
                fail("read file failed")
                return
            }
            finish(Self.result(request: request, chosen: chosen))
            return
        }
        let rest = Array(results.dropFirst())
        guard let type = Self.typeIdentifier(for: result.itemProvider, mode: request.mode) else {
            load(rest, into: chosen, request: request)
            return
        }
        result.itemProvider.loadFileRepresentation(
            forTypeIdentifier: type.identifier
        ) { [weak self] url, _ in
            guard let self else { return }
            var next = chosen
            // The URL is only valid inside this callback; copy before returning.
            if let url,
               let item = Self.copyIntoTemp(url: url, preferredExtension: type.preferredFilenameExtension) {
                next.append(item)
            }
            DispatchQueue.main.async {
                self.load(rest, into: next, request: request)
            }
        }
    }

    private func finish(_ result: [String: Any]) {
        guard !finished else { return }
        finished = true
        active = false
        let complete = completion
        completion = nil
        request = nil
        let controller = presented
        presented = nil
        actionSheet = nil
        let deliver = {
            if let controller, controller.presentingViewController != nil {
                controller.dismiss(animated: false)
            }
            complete?(result)
        }
        if Thread.isMainThread {
            deliver()
        } else {
            DispatchQueue.main.async(execute: deliver)
        }
    }

    private func cancelNow() {
        let api = request?.api ?? "chooseImage"
        finish(Self.cancel(api))
    }

    private func fail(_ reason: String) {
        let api = request?.api ?? "chooseImage"
        finish(Self.failure(api, reason))
    }

    /// Called when the runtime is disposed: the picker may outlive its page, so
    /// drop the callback without answering anyone.
    func cancelAll() {
        let clear = { [weak self] in
            guard let self else { return }
            self.finished = true
            self.active = false
            self.completion = nil
            self.request = nil
            let controller = self.presented
            self.presented = nil
            self.actionSheet = nil
            if let controller, controller.presentingViewController != nil {
                controller.dismiss(animated: false)
            }
        }
        if Thread.isMainThread {
            clear()
        } else {
            DispatchQueue.main.async(execute: clear)
        }
    }

    // MARK: - File plumbing

    private static func copyIntoTemp(url: URL, preferredExtension: String?) -> Chosen? {
        let manager = FileManager.default
        let ext = url.pathExtension.isEmpty
            ? (preferredExtension ?? "bin")
            : url.pathExtension
        let name = UUID().uuidString + "." + ext
        let target = WechatRuntimeAssets.tempDirectory().appendingPathComponent(name)
        do {
            try manager.copyItem(at: url, to: target)
        } catch {
            return nil
        }
        guard manager.fileExists(atPath: target.path) else { return nil }
        return Chosen(file: target, name: url.lastPathComponent)
    }

    private static func copyDocument(_ url: URL) -> Chosen? {
        copyIntoTemp(
            url: url,
            preferredExtension: url.pathExtension.isEmpty ? nil : url.pathExtension
        )
    }

    private static func typeIdentifier(for provider: NSItemProvider, mode: Mode) -> UTType? {
        let types = provider.registeredTypeIdentifiers.compactMap { UTType($0) }
        let preferred: [UTType]
        switch mode {
        case .image:
            preferred = [.image]
        case .video:
            preferred = [.movie, .video]
        default:
            preferred = [.image, .movie, .video]
        }
        for type in types where preferred.contains(where: { type.conforms(to: $0) }) {
            return type
        }
        return types.first { $0.conforms(to: .image) || $0.conforms(to: .video) }
    }

    private static func kind(of item: Chosen) -> String {
        guard let type = UTType(filenameExtension: item.file.pathExtension.lowercased()) else {
            return "file"
        }
        if type.conforms(to: .image) {
            return "image"
        }
        if type.conforms(to: .video) {
            return "video"
        }
        return "file"
    }

    private static func accepts(_ item: Chosen, request: Request) -> Bool {
        let mediaKind = kind(of: item)
        switch request.mode {
        case .image:
            return mediaKind == "image"
        case .video:
            return mediaKind == "video"
        case .mix:
            return mediaKind != "file"
        case .file:
            let kindOK: Bool
            switch request.fileType {
            case "image": kindOK = mediaKind == "image"
            case "video": kindOK = mediaKind == "video"
            case "file": kindOK = mediaKind == "file"
            default: kindOK = true
            }
            let extensionOK = request.extensions.isEmpty || request.extensions.contains(where: { ext in
                let suffix = ext.hasPrefix(".") ? ext : ".\(ext)"
                return item.name.lowercased().hasSuffix(suffix.lowercased())
            })
            return kindOK && extensionOK
        }
    }

    // MARK: - Result shapes

    private static func result(request: Request, chosen: [Chosen]) -> [String: Any] {
        switch request.api {
        case "chooseImage":
            return chooseImageResult(request: request, chosen: chosen)
        case "chooseMedia":
            return chooseMediaResult(request: request, chosen: chosen)
        case "chooseVideo":
            return chooseVideoResult(request: request, item: chosen[0])
        case "chooseMessageFile":
            return messageFileResult(request: request, chosen: chosen)
        default:
            return ["errMsg": "\(request.api):fail unsupported"]
        }
    }

    private static func chooseImageResult(
        request: Request,
        chosen: [Chosen]
    ) -> [String: Any] {
        let paths = chosen.map { url(for: $0.file) }
        let files = chosen.map { item -> [String: Any] in
            [
                "path": url(for: item.file),
                "size": size(of: item.file)
            ]
        }
        return [
            "errMsg": "\(request.api):ok",
            "tempFilePaths": paths,
            "tempFiles": files
        ]
    }

    private static func chooseMediaResult(
        request: Request,
        chosen: [Chosen]
    ) -> [String: Any] {
        var hasImage = false
        var hasVideo = false
        let files = chosen.map { item -> [String: Any] in
            let mediaKind = kind(of: item)
            if mediaKind == "video" {
                hasVideo = true
            } else {
                hasImage = true
            }
            var entry: [String: Any] = [
                "tempFilePath": url(for: item.file),
                "size": size(of: item.file),
                "fileType": mediaKind
            ]
            if mediaKind == "video" {
                let meta = videoMeta(item.file)
                entry["duration"] = meta.duration
                entry["width"] = meta.width
                entry["height"] = meta.height
            } else {
                let bounds = imageBounds(item.file)
                entry["duration"] = 0
                entry["width"] = bounds.width
                entry["height"] = bounds.height
            }
            return entry
        }
        let type = hasImage && hasVideo ? "mix" : (hasVideo ? "video" : "image")
        return [
            "errMsg": "\(request.api):ok",
            "type": type,
            "tempFiles": files
        ]
    }

    private static func chooseVideoResult(
        request: Request,
        item: Chosen
    ) -> [String: Any] {
        let meta = videoMeta(item.file)
        return [
            "errMsg": "\(request.api):ok",
            "tempFilePath": url(for: item.file),
            "duration": meta.duration,
            "size": size(of: item.file),
            "width": meta.width,
            "height": meta.height
        ]
    }

    private static func messageFileResult(
        request: Request,
        chosen: [Chosen]
    ) -> [String: Any] {
        let files = chosen.map { item -> [String: Any] in
            [
                "path": url(for: item.file),
                "name": item.name,
                "size": size(of: item.file),
                "type": kind(of: item),
                "time": Int(Date().timeIntervalSince1970)
            ]
        }
        return [
            "errMsg": "\(request.api):ok",
            "tempFiles": files
        ]
    }

    // MARK: - Metadata

    private static func url(for file: URL) -> String {
        WechatRuntimeAssets.tempURL(file.lastPathComponent)?.absoluteString ?? ""
    }

    private static func size(of file: URL) -> Int {
        (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
    }

    private static func videoMeta(_ file: URL) -> (duration: Double, width: Int, height: Int) {
        let asset = AVURLAsset(url: file)
        let seconds = CMTimeGetSeconds(asset.duration)
        var width = 0
        var height = 0
        if let track = asset.tracks(withMediaType: .video).first {
            let size = track.naturalSize.applying(track.preferredTransform)
            width = Int(abs(size.width).rounded())
            height = Int(abs(size.height).rounded())
        }
        return (seconds.isFinite && seconds > 0 ? seconds : 0, width, height)
    }

    private static func imageBounds(_ file: URL) -> (width: Int, height: Int) {
        guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
              let raw = CGImageSourceCopyPropertiesAtIndex(source, 0, nil),
              let properties = raw as? [String: Any],
              let width = properties[kCGImagePropertyPixelWidth as String] as? Int,
              let height = properties[kCGImagePropertyPixelHeight as String] as? Int else {
            return (0, 0)
        }
        return (width, height)
    }

    // MARK: - Argument parsing

    static func fromArgs(api: String, args: [String: Any]) -> Request? {
        switch api {
        case "chooseImage":
            let sources = sourceTypes(args)
            return Request(
                api: api,
                mode: .image,
                count: countValue(args["count"], fallback: 9),
                album: sources.contains("album"),
                camera: sources.contains("camera"),
                maxDuration: 60,
                fileType: "all",
                extensions: []
            )

        case "chooseVideo":
            let sources = sourceTypes(args)
            return Request(
                api: api,
                mode: .video,
                count: 1,
                album: sources.contains("album"),
                camera: sources.contains("camera"),
                maxDuration: duration(args["maxDuration"], fallback: 60),
                fileType: "all",
                extensions: []
            )

        case "chooseMedia":
            let types = mediaTypes(args)
            let hasImage = types.contains("image")
            let hasVideo = types.contains("video")
            let mode: Mode = hasImage && hasVideo ? .mix : (hasVideo ? .video : .image)
            let sources = sourceTypes(args)
            return Request(
                api: api,
                mode: mode,
                // WeChat only allows one video per call.
                count: hasVideo ? 1 : countValue(args["count"], fallback: 9),
                album: sources.contains("album"),
                camera: sources.contains("camera"),
                maxDuration: duration(args["maxDuration"], fallback: 10),
                fileType: "all",
                extensions: []
            )

        case "chooseMessageFile":
            let type = (args["type"] as? String) ?? "all"
            return Request(
                api: api,
                mode: .file,
                count: countValue(args["count"], fallback: 100, upper: 100),
                album: true,
                camera: false,
                maxDuration: 60,
                fileType: type.isEmpty ? "all" : type,
                extensions: strings(args["extension"])
            )

        default:
            return nil
        }
    }

    static func failure(_ api: String, _ reason: String) -> [String: Any] {
        ["errMsg": "\(api):fail \(reason)"]
    }

    static func cancel(_ api: String) -> [String: Any] {
        ["errMsg": "\(api):fail cancel"]
    }

    private static func sourceTypes(_ args: [String: Any]) -> Set<String> {
        let values = strings(args["sourceType"]).filter { $0 == "album" || $0 == "camera" }
        return values.isEmpty ? Set(["album", "camera"]) : Set(values)
    }

    private static func mediaTypes(_ args: [String: Any]) -> Set<String> {
        let values = strings(args["mediaType"]).flatMap { type -> [String] in
            switch type {
            case "image": return ["image"]
            case "video": return ["video"]
            case "mix": return ["image", "video"]
            default: return []
            }
        }
        return values.isEmpty ? Set(["image", "video"]) : Set(values)
    }

    private static func countValue(
        _ value: Any?,
        fallback: Int,
        upper: Int = 9
    ) -> Int {
        guard let number = intValue(value), number > 0 else { return fallback }
        return min(max(number, 1), upper)
    }

    private static func duration(_ value: Any?, fallback: Int) -> Int {
        guard let number = intValue(value) else { return fallback }
        return min(max(number, 1), 60)
    }

    private static func intValue(_ value: Any?) -> Int? {
        switch value {
        case let number as NSNumber:
            return number.intValue
        case let text as String:
            return Int(text)
        default:
            return nil
        }
    }

    private static func strings(_ value: Any?) -> [String] {
        if let list = value as? [Any] {
            return list.compactMap { $0 as? String }.filter { !$0.isEmpty }
        }
        if let text = value as? String, !text.isEmpty {
            return [text]
        }
        return []
    }
}

// MARK: - PHPickerViewControllerDelegate

extension WechatMediaPicker: PHPickerViewControllerDelegate {
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        guard let request else { return }
        if results.isEmpty {
            cancelNow()
            return
        }
        load(results, into: [], request: request)
    }
}

// MARK: - UIImagePickerControllerDelegate

extension WechatMediaPicker: UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    func imagePickerController(
        _ picker: UIImagePickerController,
        didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
    ) {
        guard let request else { return }
        if let mediaURL = info[.mediaURL] as? URL,
           let item = Self.copyIntoTemp(url: mediaURL, preferredExtension: "mov") {
            finish(Self.result(request: request, chosen: [item]))
            return
        }
        if let image = info[.originalImage] as? UIImage,
           let data = image.jpegData(compressionQuality: 0.85) {
            let name = UUID().uuidString + ".jpg"
            let target = WechatRuntimeAssets.tempDirectory().appendingPathComponent(name)
            if (try? data.write(to: target)) != nil {
                return finish(
                    Self.result(request: request, chosen: [Chosen(file: target, name: name)])
                )
            }
        }
        fail("camera failed")
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        cancelNow()
    }
}

// MARK: - UIDocumentPickerDelegate

extension WechatMediaPicker: UIDocumentPickerDelegate {
    func documentPicker(
        _ controller: UIDocumentPickerViewController,
        didPickDocumentsAt urls: [URL]
    ) {
        guard let request else { return }
        var chosen: [Chosen] = []
        for url in urls.prefix(request.count) {
            guard let item = Self.copyDocument(url) else { continue }
            if Self.accepts(item, request: request) {
                chosen.append(item)
            } else {
                try? FileManager.default.removeItem(at: item.file)
            }
        }
        if chosen.isEmpty {
            fail("read file failed")
            return
        }
        finish(Self.result(request: request, chosen: chosen))
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        cancelNow()
    }
}
