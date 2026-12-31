import AVFoundation
import AVKit
import Capacitor
import DanaKit
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// 아픈 곳 사진 · 동영상(IOS-MED-01). 화면 쪽: apps/mobile/web/src/bridge/media.ts, 안드로이드: DanaMediaPlugin.kt
/// 서버에도 사진첩에도 넣지 않고 앱 안 폴더(MediaBox)에만 둔다. 밖으로는 사람이 공유 창에서 고른 앱으로만.
@objc(DanaMediaPlugin)
final class DanaMediaPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "DanaMediaPlugin"
    let jsName = "DanaMedia"
    let pluginMethods: [CAPPluginMethod] = [
        "capture", "photoKeep", "photos", "photoGet", "photoDelete", "photosShare", "videoKeep", "videoDraftDrop", "videos",
        "videoOpen", "videoShare", "videoDelete", "albumStats", "albumShare", "albumDeleteAll"
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private static let sentKey = "albumSent"
    private let box = DanaPhone.shared.media
    private let io = DispatchQueue(label: "dana.media", qos: .userInitiated)
    /// 고르는 중(아직 기록하지 않은) 영상 하나와 그 길이
    private let draft = URL.temporaryDirectory.appending(path: "symptom_video.mp4")
    private var draftMs = 0
    private var picking: Picking?

    override func load() { try? FileManager.default.removeItem(at: draft) }

    /// source: photo(사진 찍기) · video(동영상 찍기, seconds까지) · gallery(사진첩의 사진이나 동영상)
    @objc func capture(_ call: CAPPluginCall) {
        let seconds = MediaBox.seconds(call.getInt("seconds"))
        guard let source = call.getString("source"), ["photo", "video", "gallery"].contains(source) else {
            return call.reject("source 필요")
        }
        let open = {
            DispatchQueue.main.async {
                guard let host = self.bridge?.viewController else { return call.reject("카메라를 열 수 없어요", "NO_CAMERA") }
                let picking = Picking { self.took(call, $0, seconds) }
                self.picking = picking
                if source == "gallery" {
                    picking.gallery(on: host)
                } else if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    picking.camera(on: host, video: source == "video" ? seconds : nil)
                } else {
                    call.reject("카메라를 열 수 없어요", "NO_CAMERA")
                }
            }
        }
        if source == "gallery" { return open() }
        AVCaptureDevice.requestAccess(for: .video) { ok in
            if ok { open() } else { call.reject("카메라를 쓰도록 허락해 주세요", "NO_CAMERA_PERMISSION") }
        }
    }

    private func took(_ call: CAPPluginCall, _ got: Picking.Got, _ seconds: Int) {
        picking = nil
        switch got {
        case .cancelled: call.resolve(["cancelled": true])
        case .failed: call.reject("사진을 열 수 없어요")
        case .photo(let data):
            io.async {
                guard let jpeg = Shrink.photo(data) else { return call.reject("사진을 열 수 없어요") }
                call.resolve(["kind": "photo", "jpeg": jpeg.base64EncodedString()])
            }
        case .video(let raw):
            Task {
                defer { try? FileManager.default.removeItem(at: raw) }
                do {
                    let out = try await Shrink.video(raw, to: draft, seconds: seconds)
                    draftMs = out.ms
                    let bytes = try draft.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                    call.resolve(["kind": "video", "ms": out.ms, "bytes": bytes, "cut": out.cut])
                } catch {
                    call.reject("영상을 줄이지 못했어요. 다시 찍어 주세요")
                }
            }
        }
    }

    // MARK: 사진

    @objc func photoKeep(_ call: CAPPluginCall) {
        run(call) {
            guard let jpeg = call.getString("jpeg").flatMap({ Data(base64Encoded: $0) }) else { throw DanaError("jpeg 필요") }
            try $0.keepPhoto(id: call.getString("id"), record: call.getString("recordId"), jpeg: jpeg)
            return ["ok": true]
        }
    }

    @objc func photos(_ call: CAPPluginCall) { run(call) { $0.photos } }

    @objc func photoGet(_ call: CAPPluginCall) {
        run(call) { ["jpeg": JSON(try $0.photo(call.getString("id"))?.base64EncodedString())] }
    }

    @objc func photoDelete(_ call: CAPPluginCall) {
        run(call) {
            try $0.deletePhoto(call.getString("id"))
            return ["ok": true]
        }
    }

    /// 가족에게 보내기: 이 기록의 사진 모두를 공유 창으로
    @objc func photosShare(_ call: CAPPluginCall) { share(call) { try $0.photos(of: call.getString("recordId")) } }

    // MARK: 동영상

    /// 기록하기를 누름: 고르는 중이던 영상을 들여놓는다
    @objc func videoKeep(_ call: CAPPluginCall) {
        run(call) { [draft, draftMs] in
            guard FileManager.default.fileExists(atPath: draft.path) else { throw DanaError("영상이 없어요") }
            try $0.keepVideo(draft, record: call.getString("recordId"), ms: draftMs)
            return ["ok": true]
        }
    }

    @objc func videoDraftDrop(_ call: CAPPluginCall) {
        run(call) { [draft] _ in
            try? FileManager.default.removeItem(at: draft)
            return ["ok": true]
        }
    }

    @objc func videos(_ call: CAPPluginCall) { run(call) { $0.videos } }

    @objc func videoOpen(_ call: CAPPluginCall) {
        guard let url = try? box.video(of: call.getString("recordId")) else { return call.resolve(["gone": true]) }
        DispatchQueue.main.async {
            let player = AVPlayerViewController()
            player.player = AVPlayer(url: url)
            // 무음 스위치가 켜져 있어도 사람이 눌러 본 영상의 소리는 들리게
            try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
            self.bridge?.viewController?.present(player, animated: true) { player.player?.play() }
            call.resolve(["gone": false])
        }
    }

    @objc func videoShare(_ call: CAPPluginCall) {
        share(call) { try $0.video(of: call.getString("recordId")).map { [$0] } ?? [] }
    }

    @objc func videoDelete(_ call: CAPPluginCall) {
        run(call) {
            try $0.deleteVideo(of: call.getString("recordId"))
            return ["ok": true]
        }
    }

    // MARK: 모두(X7d · O00r)

    @objc func albumStats(_ call: CAPPluginCall) {
        run(call) { $0.stats(sent: UserDefaults.standard.bool(forKey: Self.sentKey)) }
    }

    /// 새 폰으로 옮길 때: 모두 담아 공유 창(AirDrop 등)으로. 받을 곳을 고르면 보냈다고 적는다(어디인지는 적지 않음)
    @objc func albumShare(_ call: CAPPluginCall) {
        share(call, sent: { UserDefaults.standard.set(true, forKey: Self.sentKey) }) { $0.all }
    }

    @objc func albumDeleteAll(_ call: CAPPluginCall) {
        run(call) {
            try $0.deleteAll()
            return ["ok": true]
        }
    }

    // MARK: 함께 쓰는 것

    private func run(_ call: CAPPluginCall, _ work: @escaping (MediaBox) throws -> JSON) {
        io.async { [box] in
            do {
                call.resolve(try work(box).plain as? [String: Any] ?? [:])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    private func share(_ call: CAPPluginCall, sent: (() -> Void)? = nil, _ pick: @escaping (MediaBox) throws -> [URL]) {
        io.async { [box] in
            guard let files = try? pick(box) else { return call.reject("공유하지 못했어요") }
            if files.isEmpty { return call.resolve(["gone": true]) }
            DispatchQueue.main.async {
                guard let host = self.bridge?.viewController else { return call.reject("공유하지 못했어요") }
                let sheet = UIActivityViewController(activityItems: files, applicationActivities: nil)
                sheet.completionWithItemsHandler = { _, completed, _, _ in if completed { sent?() } }
                host.present(sheet, animated: true) { call.resolve(["gone": false]) }
            }
        }
    }
}

/// 사진첩 · 카메라 창 하나. 답은 꼭 한 번
@MainActor
final class Picking: NSObject, UINavigationControllerDelegate, UIImagePickerControllerDelegate, PHPickerViewControllerDelegate,
    UIAdaptivePresentationControllerDelegate {
    enum Got { case cancelled, failed, photo(Data), video(URL) }

    private var done: ((Got) -> Void)?
    init(_ done: @escaping (Got) -> Void) { self.done = done }

    private func end(_ got: Got) {
        done?(got)
        done = nil
    }

    func gallery(on host: UIViewController) {
        var config = PHPickerConfiguration()
        config.filter = .any(of: [.images, .videos])
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = self
        picker.presentationController?.delegate = self
        host.present(picker, animated: true)
    }

    /// video: 몇 초까지. nil이면 사진
    func camera(on host: UIViewController, video: Int?) {
        let camera = UIImagePickerController()
        camera.sourceType = .camera
        camera.mediaTypes = [(video == nil ? UTType.image : .movie).identifier]
        if let video {
            camera.cameraCaptureMode = .video
            camera.videoQuality = .typeHigh
            camera.videoMaximumDuration = TimeInterval(video)
        }
        camera.delegate = self
        host.present(camera, animated: true)
    }

    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        if let url = info[.mediaURL] as? URL {
            end(Self.hold(url).map(Got.video) ?? .failed)
        } else if let jpeg = (info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.95) {
            end(.photo(jpeg))
        } else {
            end(.failed)
        }
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
        end(.cancelled)
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let item = results.first?.itemProvider else { return end(.cancelled) }
        if item.hasItemConformingToTypeIdentifier(UTType.movie.identifier) {
            item.loadFileRepresentation(forTypeIdentifier: UTType.movie.identifier) { url, _ in
                // 이 자리는 곧 지워지므로 여기서 바로 옮겨 둔다
                let kept = url.flatMap(Picking.hold)
                DispatchQueue.main.async { self.end(kept.map(Got.video) ?? .failed) }
            }
        } else {
            item.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
                DispatchQueue.main.async { self.end(data.map(Got.photo) ?? .failed) }
            }
        }
    }

    /// 아래로 끌어 닫음
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { end(.cancelled) }

    nonisolated private static func hold(_ url: URL) -> URL? {
        let to = URL.temporaryDirectory.appending(path: "symptom_video_raw.\(url.pathExtension)")
        try? FileManager.default.removeItem(at: to)
        return (try? FileManager.default.copyItem(at: url, to: to)).map { to }
    }
}

/// 폰 안에서만 줄인다
enum Shrink {
    /// 방향을 바로 세워 긴 변 1600 JPEG로. 다시 그리므로 찍은 곳 같은 사진 속 정보는 남지 않는다
    static func photo(_ data: Data) -> Data? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 1600
        ]
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return UIImage(cgImage: image).jpegData(compressionQuality: 0.85)
    }

    /// 720p H.264로, 정한 길이까지만. 찍은 곳 정보는 뺀다
    static func video(_ raw: URL, to out: URL, seconds: Int) async throws -> (ms: Int, cut: Bool) {
        let asset = AVURLAsset(url: raw)
        let length = try await asset.load(.duration)
        let most = CMTime(seconds: Double(seconds), preferredTimescale: 600)
        guard let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPreset1280x720) else {
            throw DanaError("영상을 열 수 없어요")
        }
        export.timeRange = CMTimeRange(start: .zero, duration: min(length, most))
        export.metadataItemFilter = .forSharing()
        try? FileManager.default.removeItem(at: out)
        try await export.export(to: out, as: .mp4)
        // 카메라가 1분을 조금 넘겨 멈추는 만큼은 자른 것으로 보지 않는다
        return (Int(min(length, most).seconds * 1000), length.seconds > most.seconds + 1.5)
    }
}
