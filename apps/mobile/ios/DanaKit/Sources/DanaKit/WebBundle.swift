import CZlib
import Foundation
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif

/// 화면 묶음 확인과 풀기(update/BundleVerifier.kt). 서명 내용은 서버(dana/bundles.py) · CI(scripts/web_bundle.py)와 같다.
public enum WebBundle {
    public static let maxBytes = 10_000_000
    private static let maxFiles = 600
    private static let maxUnzipped = 40_000_000

    static func message(_ version: Int, _ sha256: String, _ minBridge: Int) -> Data {
        Data("dana-web:\(version):\(sha256):\(minBridge)".utf8)
    }

    /// 공개키(X.509 SPKI, base64). Ed25519가 아니면 nil
    static func publicKey(_ b64: String) -> Curve25519.Signing.PublicKey? {
        let head: [UInt8] = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]
        guard let der = Data(base64Encoded: b64), der.count == 44, Array(der.prefix(12)) == head else { return nil }
        return try? Curve25519.Signing.PublicKey(rawRepresentation: der.suffix(32))
    }

    static func sha256Hex(_ data: Data) -> String { SHA256.hash(data: data).map { Convert.hex2($0) }.joined() }

    /// SHA-256 일치 + Ed25519 서명 확인. 둘 다 맞아야 쓴다
    static func verify(
        _ zip: Data, version: Int, sha256: String, minBridge: Int, signature: String, key: Curve25519.Signing.PublicKey
    ) -> Bool {
        guard sha256Hex(zip) == sha256, let sig = Data(base64Encoded: signature) else { return false }
        return key.isValidSignature(sig, for: message(version, sha256, minBridge))
    }

    /// 경로 탈출(../) · 너무 많은 파일 · 너무 큰 내용을 거부하며 푼다. index.html이 없으면 실패.
    /// 서명을 확인한 묶음만 오지만, 그래도 폴더 밖에는 쓰지 않는다
    static func unzip(_ zip: Data, to dir: URL) throws {
        let fm = FileManager.default
        if fm.fileExists(atPath: dir.path) { try fm.removeItem(at: dir) }
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let b = [UInt8](zip)
        func u16(_ i: Int) throws -> Int {
            guard i >= 0, i + 2 <= b.count else { throw DanaError("bad zip") }
            return Int(b[i]) | Int(b[i + 1]) << 8
        }
        func u32(_ i: Int) throws -> Int { try u16(i) | u16(i + 2) << 16 }
        // 끝 표지(EOCD) → 목차 → 파일
        var end = b.count - 22
        while end >= 0, try u32(end) != 0x0605_4b50 { end -= 1 }
        guard end >= 0 else { throw DanaError("bad zip") }
        let count = try u16(end + 10)
        if count > maxFiles * 2 { throw DanaError("too many files") }
        var at = try u32(end + 16)
        var files = 0
        var total = 0
        for _ in 0..<count {
            guard try u32(at) == 0x0201_4b50 else { throw DanaError("bad zip") }
            let method = try u16(at + 10)
            let packed = try u32(at + 20)
            let size = try u32(at + 24)
            let nameLen = try u16(at + 28)
            let local = try u32(at + 42)
            let nameAt = at + 46
            guard nameAt + nameLen <= b.count, let name = String(bytes: b[nameAt..<nameAt + nameLen], encoding: .utf8) else {
                throw DanaError("bad zip")
            }
            at = nameAt + nameLen + (try u16(at + 30)) + (try u16(at + 32))
            let parts = name.split(separator: "/", omittingEmptySubsequences: false)
            if name.isEmpty || name.hasPrefix("/") || name.contains("\\") || name.contains("\0") || parts.contains("..") {
                throw DanaError("bad path")
            }
            let out = dir.appendingPathComponent(name)
            if name.hasSuffix("/") {
                try fm.createDirectory(at: out, withIntermediateDirectories: true)
                continue
            }
            files += 1
            total += size
            if files > maxFiles { throw DanaError("too many files") }
            if total > maxUnzipped { throw DanaError("too big") }
            guard try u32(local) == 0x0403_4b50 else { throw DanaError("bad zip") }
            let from = local + 30 + (try u16(local + 26)) + (try u16(local + 28))
            guard from + packed <= b.count else { throw DanaError("bad zip") }
            let raw = Array(b[from..<from + packed])
            let data: [UInt8]
            switch method {
            case 0 where packed == size: data = raw
            case 8: data = try inflated(raw, size)
            default: throw DanaError("bad zip")
            }
            try fm.createDirectory(at: out.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(data).write(to: out)
        }
        if !fm.fileExists(atPath: dir.appendingPathComponent("index.html").path) { throw DanaError("no index.html") }
    }

    /// 목차에 적힌 크기만큼만 푼다(적힌 것보다 크면 실패)
    private static func inflated(_ raw: [UInt8], _ size: Int) throws -> [UInt8] {
        if size == 0 { return [] }
        var out = [UInt8](repeating: 0, count: size)
        var input = raw
        var z = z_stream()
        guard inflateInit2_(&z, -15, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK else { throw DanaError("bad zip") }
        defer { inflateEnd(&z) }
        let code = input.withUnsafeMutableBufferPointer { i in
            out.withUnsafeMutableBufferPointer { o in
                z.next_in = i.baseAddress
                z.avail_in = uInt(i.count)
                z.next_out = o.baseAddress
                z.avail_out = uInt(o.count)
                return inflate(&z, Z_FINISH)
            }
        }
        guard code == Z_STREAM_END, z.total_out == uLong(size) else { throw DanaError("bad zip") }
        return out
    }
}

/// 화면 묶음 자동 갱신(update/WebUpdater.kt와 같은 다섯 규칙):
/// 켤 때 확인 → 서명 확인하고 풀기 → 다음에 처음부터 켤 때 적용 → webReady로 확정, 두 번 켜도 없으면 되돌림 →
/// 비상 스위치(BUILTIN)나 새 앱이면 앱 안 화면부터.
public final class WebUpdater: @unchecked Sendable {
    private struct State: Codable {
        var native = -1
        var web = 0
        var pending = 0
        var tries = 0
        var bad: [Int] = []
    }

    private static let maxTries = 2
    private let root: URL
    private let file: URL
    private let key: Curve25519.Signing.PublicKey?
    private let lock = NSLock()
    private var state: State
    /// 지금 내려받는 중(겹쳐 받지 않게)
    private var loading = false

    /// [root] = 풀어 두는 폴더(Capacitor가 그 아래 이름만 읽는다), [publicKey]가 비면 갱신하지 않는다
    public init(root: URL, home: Home, publicKey: String) {
        self.root = root
        file = home.dir.appendingPathComponent("web.json")
        key = WebBundle.publicKey(publicKey)
        state = (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(State.self, from: $0) } ?? State()
    }

    private func save() { try? JSONEncoder().encode(state).write(to: file, options: .atomic) }

    private func dir(_ version: Int) -> URL { root.appendingPathComponent(String(version)) }

    private func exists(_ version: Int) -> Bool {
        version > 0 && FileManager.default.fileExists(atPath: dir(version).appendingPathComponent("index.html").path)
    }

    /// 지금 확정된 화면 판. 0 = 앱 안 화면
    public var web: Int { lock.withLock { state.web } }

    /// 받아 두고 아직 적용하지 않은 화면 판(없으면 0)
    public var pending: Int { lock.withLock { state.pending } }

    /// 화면을 띄우기 전에 한 번. 돌려줌: 읽을 묶음 폴더(없으면 앱 안 화면)
    public func launch(native: Int) -> URL? {
        lock.withLock {
            if state.native != native {
                state = State(native: native, bad: state.bad)
                save()
                try? FileManager.default.removeItem(at: root)
                return nil
            }
            if state.pending > 0 {
                state.tries += 1
                if state.tries <= Self.maxTries && exists(state.pending) {
                    save()
                    return dir(state.pending)
                }
                // 두 번 켜도 뜨지 않았다: 불량으로 적고 앞 화면으로
                state.bad.append(state.pending)
                try? FileManager.default.removeItem(at: dir(state.pending))
                state.pending = 0
                state.tries = 0
                save()
            }
            return exists(state.web) ? dir(state.web) : nil
        }
    }

    /// 새 화면이 떴다(webReady). [served] = 지금 화면이 읽고 있는 폴더 이름. 받아 둔 묶음에서 뜬 것이 아니면 확정하지 않는다(D-1226-59)
    public func ready(served: String?) {
        lock.withLock {
            guard state.pending > 0, served == String(state.pending) else { return }
            state.web = state.pending
            state.pending = 0
            state.tries = 0
            save()
            let names = (try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? []
            for n in names where n != String(state.web) { try? FileManager.default.removeItem(at: root.appendingPathComponent(n)) }
        }
    }

    /// 판 확인 응답을 보고 새 묶음을 받아 둔다. 실패는 조용히, 다음에 다시.
    /// 내려받는 동안은 잠그지 않는다: 서버에 보내는 머리글(Gateway)과 화면의 appInfo가 web을 읽으므로, 쥔 채로 받으면 앱이 영영 멈춘다
    public func check(_ body: String, download: (_ path: String, _ limit: Int) throws -> Reply) {
        let info = JSON.lenient(body)
        if info["policy"]?["web_mode"]?.string == "BUILTIN" {
            return lock.withLock {
                guard state.web != 0 || state.pending > 0 else { return }
                state.web = 0
                state.pending = 0
                state.tries = 0
                save() // 보고 있는 화면의 파일은 다음에 켤 때 지운다(launch · ready)
            }
        }
        guard let key, let w = info["web"], let v = w["version"]?.int, let sha = w["sha256"]?.string,
              let minBridge = w["min_bridge"]?.int, let sig = w["signature"]?.string, minBridge <= Bridge.LEVEL,
              lock.withLock({
                  guard !loading, wanted(v) else { return false }
                  loading = true
                  return true
              })
        else { return }
        defer { lock.withLock { loading = false } }
        guard let got = try? download("/v1/app/web-bundles/\(v)", WebBundle.maxBytes), got.status == 200,
              got.body.count <= WebBundle.maxBytes,
              WebBundle.verify(got.body, version: v, sha256: sha, minBridge: minBridge, signature: sig, key: key)
        else { return }
        do {
            try WebBundle.unzip(got.body, to: dir(v))
        } catch {
            try? FileManager.default.removeItem(at: dir(v))
            return
        }
        lock.withLock {
            guard wanted(v), exists(v) else { return }
            state.pending = v
            state.tries = 0
            save()
        }
    }

    /// 지금 것보다 새롭고, 불량으로 적지 않은 판인가(잠근 채로 부른다)
    private func wanted(_ v: Int) -> Bool { v > state.web && v > state.pending && !state.bad.contains(v) }
}
