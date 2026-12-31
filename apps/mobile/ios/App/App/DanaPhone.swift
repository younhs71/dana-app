import DanaKit
import Foundation
import Security
import UIKit

/// 앱에 하나뿐인 폰 쪽 다나: 저장 자리 · 열쇠 · 서버 길을 DanaKit에 이어 준다
final class DanaPhone: @unchecked Sendable {
    static let shared = DanaPhone()

    let native = Int(DanaPhone.info("CFBundleVersion")) ?? 1
    let updater: WebUpdater
    /// 받아 둔 화면 묶음이 풀리는 폴더
    let webRoot: URL
    /// 아픈 곳 사진 · 동영상
    let media: MediaBox
    private(set) var calls: Calls!
    /// 아이폰의 알람 · 알림
    let rings = PhoneRings()

    private let home: Home
    private let lock = NSLock()
    private let making = NSLock()
    private var made: Dana?
    private var isFront = false
    private var pendingLink: String?

    private init() {
        let dir = URL.applicationSupportDirectory.appending(path: "dana", directoryHint: .isDirectory)
        home = Home(dir)
        webRoot = dir.appending(path: "web", directoryHint: .isDirectory)
        media = MediaBox(dir.appending(path: "media", directoryHint: .isDirectory))
        updater = WebUpdater(root: webRoot, home: home, publicKey: DanaPhone.info("DanaWebPublicKey"))
        calls = Calls { [unowned self] in try dana() }
    }

    static func info(_ key: String) -> String { Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "" }

    /// 사람이 앱을 보고 있는가
    var front: Bool {
        get { lock.withLock { isFront } }
        set { lock.withLock { isFront = newValue } }
    }

    /// 초대 링크의 토큰. 한 번 읽으면 비운다
    var link: String? {
        get {
            lock.withLock {
                defer { pendingLink = nil }
                return pendingLink
            }
        }
        set { lock.withLock { pendingLink = newValue } }
    }

    /// 못 열면 던지고, 다음에 부를 때 다시 연다
    private func dana() throws -> Dana {
        try making.withLock {
            if let made { return made }
            var dir = home.dir
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            // 기록은 서버에 있다. iCloud 백업에는 넣지 않는다
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try dir.setResourceValues(values)
            var hooks = PhoneHooks()
            hooks.front = { DanaPhone.shared.front }
            hooks.released = { _ in DanaPhone.tell("danaReleased") }
            hooks.dropFiles = { ShareFiles.clear() }
            hooks.signOut = { DispatchQueue.main.async { Account.forget() } }
            let new = try Dana(
                home: home, vault: KeychainVault(),
                transport: ServerLink(base: Self.info("DanaServerURL"), agent: Self.agent(native)),
                assets: .init(schema: Self.asset("schema", "sql"), columns: Self.asset("columns", "json")),
                updater: updater, native: native, hooks: hooks, rings: rings
            )
            made = new
            return new
        }
    }

    private static func asset(_ name: String, _ ext: String) throws -> String {
        guard let url = Bundle.main.url(forResource: name, withExtension: ext) else { throw DanaError("\(name).\(ext) 없음") }
        return try String(contentsOf: url, encoding: .utf8)
    }

    /// 떠 있는 화면에 신호를 보낸다(없으면 그만)
    static func tell(_ event: String) {
        DispatchQueue.main.async {
            let window = UIApplication.shared.connectedScenes.compactMap { ($0.delegate as? SceneDelegate)?.window }.first
            (window?.rootViewController as? DanaViewController)?.bridge?.triggerWindowJSEvent(eventName: event)
        }
    }

    /// 알림을 눌러 연 자리로 보낸다. 화면이 받을 때까지(막 켠 앱은 몇 초) 다시 건넨다
    @MainActor
    static func go(_ target: String) {
        let word = JSON.string(target).text
        Task { @MainActor in
            for _ in 0..<60 {
                let window = UIApplication.shared.connectedScenes.compactMap { ($0.delegate as? SceneDelegate)?.window }.first
                let web = (window?.rootViewController as? DanaViewController)?.webView
                let took = try? await web?.evaluateJavaScript("window.__danaOpen ? window.__danaOpen(\(word)) : false")
                if took as? Bool == true { return }
                try? await Task.sleep(for: .milliseconds(500))
            }
        }
    }

    /// 서버가 폰 기종을 읽는 꼴(dana/phone_model.py): Dana/1 (iPhone17,1; iOS 26.1)
    private static func agent(_ native: Int) -> String {
        var name = utsname()
        uname(&name)
        let machine = withUnsafeBytes(of: &name.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        let model = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] ?? machine
        let os = ProcessInfo.processInfo.operatingSystemVersion
        return "Dana/\(native) (\(model); iOS \(os.majorVersion).\(os.minorVersion))"
    }
}

/// 열쇠는 키체인에. 이 폰을 떠나지 않고, 폰을 켠 뒤 한 번 잠금을 풀면 읽힌다
final class KeychainVault: Vault {
    private func query(_ slot: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "com.yoonmaru.dana", kSecAttrAccount: slot]
    }

    private func check(_ status: OSStatus, or fine: OSStatus = errSecSuccess) throws {
        if status != errSecSuccess && status != fine { throw DanaError("열쇠 보관함 \(status)") }
    }

    func read(_ slot: String) throws -> Data? {
        var out: CFTypeRef?
        let status = SecItemCopyMatching(query(slot).merging([kSecReturnData: true]) { $1 } as CFDictionary, &out)
        try check(status, or: errSecItemNotFound)
        return out as? Data
    }

    func write(_ slot: String, _ value: Data) throws {
        let new: [CFString: Any] = [
            kSecValueData: value, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        let status = SecItemUpdate(query(slot) as CFDictionary, new as CFDictionary)
        if status == errSecItemNotFound {
            try check(SecItemAdd(query(slot).merging(new) { $1 } as CFDictionary, nil))
        } else {
            try check(status)
        }
    }

    func remove(_ slot: String) throws { try check(SecItemDelete(query(slot) as CFDictionary), or: errSecItemNotFound) }
}

/// 서버로 가는 길 하나. 쿠키 · 캐시를 두지 않고, 다른 주소로 넘기는 답은 따라가지 않는다
final class ServerLink: NSObject, Transport, URLSessionTaskDelegate {
    private let base: String
    private var session: URLSession!

    init(base: String, agent: String) {
        self.base = base.hasSuffix("/") ? String(base.dropLast()) : base
        super.init()
        let config = URLSessionConfiguration.ephemeral
        config.httpAdditionalHeaders = ["User-Agent": agent]
        config.httpShouldSetCookies = false
        config.timeoutIntervalForRequest = 20
        session = URLSession(configuration: config, delegate: self, delegateQueue: nil)
    }

    func send(_ method: String, _ path: String, headers: [String: String], body: Data?, limit: Int) throws -> Reply {
        guard let url = URL(string: base + path) else { throw DanaError("서버 주소") }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.httpBody = body
        headers.forEach { request.setValue($1, forHTTPHeaderField: $0) }
        let done = DispatchSemaphore(value: 0)
        nonisolated(unsafe) var got: Result<Reply, Error> = .failure(DanaError("연결 안 됨"))
        session.dataTask(with: request) { data, response, error in
            if let error {
                got = .failure(error)
            } else if let http = response as? HTTPURLResponse, let data, data.count <= limit {
                got = .success(Reply(status: http.statusCode, body: data))
            }
            done.signal()
        }.resume()
        done.wait()
        return try got.get()
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}
