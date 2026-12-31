import Foundation

/// 비밀 보관함(아이폰은 키체인, 시험은 메모리). 없으면 nil, 못 읽으면 던진다 —
/// '못 읽음'을 '없음'으로 여기면 폰 DB를 새로 만들거나 기기를 또 등록하게 된다.
public protocol Vault: AnyObject {
    func read(_ slot: String) throws -> Data?
    func write(_ slot: String, _ value: Data) throws
    func remove(_ slot: String) throws
}

public final class MemoryVault: Vault, @unchecked Sendable {
    private let lock = NSLock()
    private var slots: [String: Data] = [:]
    public init() {}
    public func read(_ slot: String) throws -> Data? { lock.withLock { slots[slot] } }
    public func write(_ slot: String, _ value: Data) throws { lock.withLock { slots[slot] = value } }
    public func remove(_ slot: String) throws { lock.withLock { slots[slot] = nil } }
}

enum Slot {
    static let db = "db_key"
    static let token = "device_token"
    /// 풀리기 전 열쇠(WDR-1): 안 보낸 기록을 마지막으로 올릴 때까지만
    static let oldToken = "device_token_old"
    static let all = [db, token, oldToken]
}

/// 앱 전용 폴더 하나. 폰 DB · 화면 묶음 · 비우기 표시가 여기 있고 iCloud 백업에서 뺀다(부르는 쪽이 표시).
public struct Home: Sendable {
    public let dir: URL
    public init(_ dir: URL) { self.dir = dir }

    var db: URL { dir.appendingPathComponent("dana.db") }
    var release: URL { dir.appendingPathComponent("release.json") }
    private var mark: URL { dir.appendingPathComponent("installed") }

    /// 앱을 지웠다 다시 깔면 아이폰은 키체인을 남긴다. 안드로이드처럼 처음부터 시작하도록 남은 열쇠를 버린다
    public func prepare(_ vault: Vault) throws {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        if FileManager.default.fileExists(atPath: mark.path) { return }
        for slot in Slot.all { try vault.remove(slot) }
        try Data().write(to: mark)
    }
}
