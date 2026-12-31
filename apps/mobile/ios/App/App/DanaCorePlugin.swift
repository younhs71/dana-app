import AVFoundation
import Capacitor
import DanaKit
import LocalAuthentication
import UIKit
import VisionKit

/// 폰 기능 플러그인(IOS-BRG-01). 화면 쪽: apps/mobile/web/src/bridge/core.ts, 안드로이드: DanaCorePlugin.kt
/// 이름과 답의 모양은 안드로이드와 같다. 폰 DB · 서버만 쓰는 말은 DanaKit의 Calls가 맡고, 여기는 아이폰 화면이 필요한 것만.
/// 잠금 화면 위 전체 화면 알람은 아이폰이 스스로 띄우므로(AlarmKit) appInfo()에 fullscreen · lockAlarm을 표시하지 않는다.
@objc(DanaCorePlugin)
final class DanaCorePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "DanaCorePlugin"
    let jsName = "DanaCore"
    let pluginMethods: [CAPPluginMethod] = Calls.names.map { name in
        let method: CAPPluginMethod = CAPPluginMethod(name: name, returnType: CAPPluginReturnPromise)
        method.selector = #selector(DanaCorePlugin.phone(_:))
        return method
    } + [
        "appInfo", "restart", "webReady", "pendingLink", "shareText", "shareFile", "pdfFile", "speak", "unlock", "scanQr",
        "readImage", "askNano", "dropPhoto", "accountSignIn", "accountSilent", "accountSignOut", "kakaoSignIn", "kakaoReauth",
        "kakaoUnlink", "appleSignIn", "requestAlarmPermission", "playRing", "lockAlarm", "leaveLock"
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private let voice = AVSpeechSynthesizer()

    /// DanaKit이 맡는 말
    @objc func phone(_ call: CAPPluginCall) {
        guard let name = call.methodName, let options = call.options,
              let data = try? JSONSerialization.data(withJSONObject: options), let args = try? JSON.parse(data)
        else { return call.reject("값을 읽을 수 없어요") }
        DanaPhone.shared.calls.handle(name, args) { result in
            switch result {
            case .success(let out): call.resolve(out.plain as? [String: Any] ?? [:])
            case .failure(let error): call.reject(error.localizedDescription)
            }
        }
    }

    @objc func appInfo(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            var info: [String: Any] = [
                "native": DanaPhone.shared.native, "web": DanaPhone.shared.updater.web, "bridge": Bridge.LEVEL,
                "captureBlockDefault": false, "scanQr": DataScannerViewController.isSupported,
                "account": Account.googleReady, "kakao": Account.kakaoReady, "kakaoReauth": Account.kakaoReady,
                "apple": Account.appleReady
            ]
            for has in [
                "tts", "wipe", "lock", "share", "local", "shareText", "pdf", "update", "updateState", "lostGuard", "released",
                "twoStep", "readImage", "albumShare"
            ] { info[has] = true }
            #if DEBUG
            info["debug"] = true
            #endif
            call.resolve(info)
        }
    }

    /// 받아 둔 새 화면 묶음으로 다시 열기
    @objc func restart(_ call: CAPPluginCall) {
        call.resolve()
        DispatchQueue.main.async { self.bridge?.viewController?.view.window?.rootViewController = DanaViewController() }
    }

    /// 새 화면 묶음이 제대로 떴다는 신호. 받아 둔 묶음 폴더에서 뜬 것일 때만 그 이름을 넘긴다
    @objc func webReady(_ call: CAPPluginCall) {
        let at = bridge?.config.appLocation.standardizedFileURL
        let ours = at?.deletingLastPathComponent().path == DanaPhone.shared.webRoot.standardizedFileURL.path
        DanaPhone.shared.updater.ready(served: ours ? at?.lastPathComponent : nil)
        call.resolve()
    }

    @objc func pendingLink(_ call: CAPPluginCall) { call.resolve(["token": DanaPhone.shared.link ?? NSNull()]) }

    // MARK: 공유 창

    /// to=kakaotalk도 공유 창으로: 아이폰은 글을 들고 카카오톡을 바로 여는 길이 없다
    @objc func shareText(_ call: CAPPluginCall) {
        guard let text = call.getString("text") else { return call.reject("text 필요") }
        share(call, String(text.prefix(1_000)))
    }

    @objc func shareFile(_ call: CAPPluginCall) {
        guard let text = call.getString("text") else { return call.reject("text 필요") }
        shareData(call, Data(text.utf8), call.getString("name") ?? "dana.txt")
    }

    /// save도 공유 창으로: '파일에 저장'이 그 안에 있다
    @objc func pdfFile(_ call: CAPPluginCall) {
        guard let data = call.getString("data").flatMap({ Data(base64Encoded: $0) }) else { return call.reject("data 필요") }
        shareData(call, data, call.getString("name") ?? "dana.pdf")
    }

    private func shareData(_ call: CAPPluginCall, _ data: Data, _ name: String) {
        do {
            share(call, try ShareFiles.put(data, name))
        } catch {
            call.reject("공유하지 못했어요")
        }
    }

    private func share(_ call: CAPPluginCall, _ item: Any) {
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController else { return call.reject("공유하지 못했어요") }
            host.present(UIActivityViewController(activityItems: [item], applicationActivities: nil), animated: true) {
                call.resolve()
            }
        }
    }

    // MARK: 목소리 · 잠금 · QR

    /// 여남이 목소리(♪): 폰 안 음성만 쓰고 글은 밖으로 보내지 않는다
    @objc func speak(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let korean = AVSpeechSynthesisVoice(language: "ko-KR") else {
                return call.reject("음성 엔진이 없어요", "TTS_UNAVAILABLE")
            }
            // 무음 스위치가 켜져 있어도 사람이 눌렀으니 읽는다
            try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: .duckOthers)
            self.voice.stopSpeaking(at: .immediate)
            let line = AVSpeechUtterance(string: call.getString("text") ?? "")
            line.voice = korean
            self.voice.speak(line)
            call.resolve()
        }
    }

    /// 앱 잠금 풀기: Face ID, 안 되면 폰 암호. reason 'none'이면 폰에 암호가 없음
    @objc func unlock(_ call: CAPPluginCall) {
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else {
            return call.resolve(["ok": false, "reason": "none"])
        }
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "다나 잠금 풀기") { ok, error in
            if ok { return call.resolve(["ok": true]) }
            call.resolve(["ok": false, "reason": error.map { String(($0 as NSError).code) } ?? "error"])
        }
    }

    /// QR 찍기: 글만 돌려주고 사진은 남기지 않는다
    @objc func scanQr(_ call: CAPPluginCall) {
        AVCaptureDevice.requestAccess(for: .video) { granted in
            DispatchQueue.main.async {
                guard granted, DataScannerViewController.isAvailable, let host = self.bridge?.viewController else {
                    return call.resolve(["error": granted ? "scan" : "no_permission"])
                }
                QrScreen.open(on: host) { text in
                    call.resolve(text.map { ["text": $0] } ?? ["cancelled": true])
                }
            }
        }
    }

    // MARK: 약봉투 읽기

    /// 화면이 찍은(고른) 사진 한 장을 폰 안에서 읽는다. 사진은 저장하지 않는다
    @objc func readImage(_ call: CAPPluginCall) {
        guard let text = call.getString("jpeg")?.components(separatedBy: "base64,").last,
              let jpeg = Data(base64Encoded: text), !jpeg.isEmpty else { return call.reject("사진이 없어요", "OCR_NO_IMAGE") }
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                call.resolve(["cancelled": false, "lines": try EnvelopeReader.read(jpeg)])
            } catch {
                call.reject("사진을 열 수 없어요", "OCR_NO_IMAGE")
            }
        }
    }

    /// 안드로이드의 Gemini Nano로 한 번 더 읽기는 아이폰에 없다
    @objc func askNano(_ call: CAPPluginCall) { call.resolve(["unavailable": true]) }

    @objc func dropPhoto(_ call: CAPPluginCall) { call.resolve() }

    // MARK: 계정

    @objc func accountSignIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController else { return call.resolve(Account.Outcome.error.json) }
            Account.google(on: host, nonce: call.getString("nonce")) { call.resolve($0.json) }
        }
    }

    @objc func accountSilent(_ call: CAPPluginCall) {
        DispatchQueue.main.async { Account.googleSilent { call.resolve($0.json) } }
    }

    @objc func accountSignOut(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            Account.googleForget()
            call.resolve()
        }
    }

    @objc func kakaoSignIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async { Account.kakao(nonce: call.getString("nonce")) { call.resolve($0.json) } }
    }

    @objc func kakaoReauth(_ call: CAPPluginCall) {
        DispatchQueue.main.async { Account.kakaoReauth(nonce: call.getString("nonce")) { call.resolve($0.json) } }
    }

    @objc func kakaoUnlink(_ call: CAPPluginCall) {
        DispatchQueue.main.async { Account.kakaoUnlink { call.resolve() } }
    }

    @objc func appleSignIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let window = self.bridge?.viewController?.view.window else { return call.resolve(Account.Outcome.error.json) }
            Account.apple(on: window, nonce: call.getString("nonce")) { call.resolve($0.json) }
        }
    }

    // MARK: 알람

    @objc func requestAlarmPermission(_ call: CAPPluginCall) {
        let kind = call.getString("kind")
        let settings = call.getBool("settings") ?? false
        Task { @MainActor in
            await DanaPhone.shared.rings.ask(kind, settings: settings)
            call.resolve()
        }
    }

    /// X5a 소리 들어 보기
    @objc func playRing(_ call: CAPPluginCall) {
        let sound = call.getString("sound")
        Task { @MainActor in
            RingPreview.play(sound)
            call.resolve()
        }
    }

    /// 안드로이드에만 있는 것
    @objc func lockAlarm(_ call: CAPPluginCall) { call.resolve(["occurrenceId": NSNull()]) }

    @objc func leaveLock(_ call: CAPPluginCall) { call.resolve() }
}

/// 공유 창에 넘길 파일 자리. 다음 공유 때 앞의 것을 지운다
enum ShareFiles {
    private static let dir = URL.temporaryDirectory.appending(path: "share", directoryHint: .isDirectory)

    static func clear() { try? FileManager.default.removeItem(at: dir) }

    static func put(_ data: Data, _ name: String) throws -> URL {
        clear()
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let safe = name.replacingOccurrences(of: "[^A-Za-z0-9가-힣._-]", with: "_", options: .regularExpression)
        let file = dir.appending(path: safe)
        try data.write(to: file, options: .completeFileProtection)
        return file
    }
}

/// 화면 가득 카메라로 QR 하나를 읽는다
@MainActor
final class QrScreen: NSObject, DataScannerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    private let done: (String?) -> Void
    private let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
    private var ended = false
    /// 창이 떠 있는 동안 스스로를 붙든다(delegate는 약한 참조라)
    private var keep: QrScreen?

    private init(_ done: @escaping (String?) -> Void) { self.done = done }

    static func open(on host: UIViewController, done: @escaping (String?) -> Void) {
        let screen = QrScreen(done)
        screen.keep = screen
        screen.scanner.delegate = screen
        screen.scanner.navigationItem.title = "QR 찍기"
        screen.scanner.navigationItem.leftBarButtonItem = UIBarButtonItem(
            title: "취소", primaryAction: UIAction { [weak screen] _ in screen?.end(nil) }
        )
        let nav = UINavigationController(rootViewController: screen.scanner)
        nav.presentationController?.delegate = screen
        host.present(nav, animated: true) { [weak screen] in
            do { try screen?.scanner.startScanning() } catch { screen?.end(nil) }
        }
    }

    private func end(_ text: String?) {
        if ended { return }
        ended = true
        scanner.stopScanning()
        scanner.presentingViewController?.dismiss(animated: true)
        done(text)
        keep = nil
    }

    func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
        for case .barcode(let code) in addedItems {
            if let text = code.payloadStringValue { return end(text) }
        }
    }

    func dataScanner(_ dataScanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
        end(nil)
    }

    /// 아래로 끌어 닫음
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { end(nil) }
}
