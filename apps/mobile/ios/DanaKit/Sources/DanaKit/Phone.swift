import Foundation

public struct Reply: Sendable {
    public let status: Int
    public let body: Data
    public var text: String { String(decoding: body, as: UTF8.self) }
    public init(status: Int, body: Data) {
        self.status = status
        self.body = body
    }
}

/// 서버로 한 번 보내고 답을 기다린다(메인 스레드에서 부르지 않는다). 못 닿으면 던진다
public protocol Transport: AnyObject {
    func send(_ method: String, _ path: String, headers: [String: String], body: Data?, limit: Int) throws -> Reply
}

/// 서버가 426(최소 앱 판 미만)이나 update_native를 주면 켜 둔다(update/UpdateFlag.kt). 앱을 다시 켜야 풀린다
public final class UpdateFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var on = false
    public var required: Bool { lock.withLock { on } }

    func see(_ status: Int, _ body: String = "") {
        if status == 426 || (status == 200 && JSON.lenient(body)["update_native"]?.bool == true) {
            lock.withLock { on = true }
        }
    }
}

/// 네이티브가 직접 서버를 부르는 길(net/NativeHttp.kt): 기기 등록 · 판 확인 · 동기화 · 풀린 폰의 마지막 올리기.
public final class Gateway: @unchecked Sendable {
    private let transport: Transport
    private let vault: Vault
    private let store: Store
    private let wipe: PhoneWipe
    private let header: () -> String
    /// 기기 등록은 앱 전체에서 한 번에 하나(D-695-02)
    private let lock = NSLock()

    init(transport: Transport, vault: Vault, store: Store, wipe: PhoneWipe, header: @escaping () -> String) {
        self.transport = transport
        self.vault = vault
        self.store = store
        self.wipe = wipe
        self.header = header
    }

    /// 저장된 토큰. 없거나 refresh면 기기 등록으로 새로 받는다.
    /// stale: 401을 받은 토큰. 그새 다른 쪽이 새 토큰을 받아 두었으면 또 등록하지 않고 그 토큰을 쓴다
    public func token(refresh: Bool = false, stale: String? = nil) throws -> String {
        try lock.withLock {
            // 폰이 잠겨 못 읽으면 여기서 던진다 — '없음'으로 여겨 기기를 또 등록하지 않는다
            let now = try vault.read(Slot.token).map { String(decoding: $0, as: UTF8.self) }
            if let now, !refresh || (stale != nil && now != stale) { return now }
            var revoked = false
            if let now {
                // 왜 거절됐는지 먼저 본다. 통신이 안 되면 토큰을 버리지 않는다
                let probe = try send("GET", "/v1/me", nil, now)
                if probe.status != 401 { return now }
                revoked = probe.text.contains("DEV0003")
                if revoked { try wipe.mark(probe.text) }
            }
            let r = try send("POST", "/v1/devices", nil, nil)
            guard r.status == 201, let fresh = JSON.lenient(r.text)["token"]?.string else {
                throw DanaError("기기 등록 실패 HTTP \(r.status)")
            }
            // 새 토큰을 두기 전에 분실을 적는다(받기는 새 토큰을 쓰기 전에 이 표시를 본다)
            let lost = TokenLoss.markLost(
                localMe: try store.me, revoked: revoked, alreadyLost: try store.meta(Store.Meta.lost)
            )
            if let lost { try store.setMeta(Store.Meta.lost, lost) }
            try vault.write(Slot.token, Data(fresh.utf8))
            return fresh
        }
    }

    /// 토큰 없이 부르는 공개 경로(판 확인 · 화면 묶음)
    public func publicGet(_ path: String, limit: Int = 1_000_000) throws -> Reply {
        guard PathGuard.allowed(path) else { throw DanaError("갈 수 없는 길") }
        return try send("GET", path, nil, nil, limit)
    }

    /// 토큰을 붙여 부른다. 401이면 토큰을 새로 받아 한 번 더
    func authed(_ method: String, _ path: String, _ body: JSON? = nil) throws -> Reply {
        guard PathGuard.allowed(path) else { throw DanaError("갈 수 없는 길") }
        let used = try token()
        let first = try send(method, path, body, used)
        return first.status == 401 ? try send(method, path, body, token(refresh: true, stale: used)) : first
    }

    /// 풀린 폰의 마지막 올리기: 옛 열쇠로. 401이어도 새 기기를 받지 않는다
    func handover(_ old: String, _ body: JSON) throws -> Reply { try send("POST", "/v1/devices/handover", body, old) }

    private func send(
        _ method: String, _ path: String, _ body: JSON?, _ token: String?, _ limit: Int = 20_000_000
    ) throws -> Reply {
        var headers = ["Accept": "application/json", "X-Dana-App": header()]
        if let token { headers["Authorization"] = "Bearer \(token)" }
        if body != nil { headers["Content-Type"] = "application/json" }
        return try transport.send(method, path, headers: headers, body: body.map { Data($0.text.utf8) }, limit: limit)
    }
}

/// 비울 때 앱이 할 일(화면 · 파일 · 계정). 시험에서는 빈 것으로
public struct PhoneHooks: Sendable {
    /// 사람이 앱을 보고 있는가
    public var front: @Sendable () -> Bool = { false }
    /// 비웠다: 떠 있는 화면이 바로 까닭 화면(O00r)으로 가게
    public var released: @Sendable (_ reason: String?) -> Void = { _ in }
    /// 공유 · 사진 읽기에 쓰던 임시 파일 지우기
    public var dropFiles: @Sendable () -> Void = {}
    /// 카카오 · Google 로그인 상태만 지우기(연결은 끊지 않는다). 뒤 스레드에서, 스스로 시간을 제한한다
    public var signOut: @Sendable () -> Void = {}
    public init() {}
}

/// 이전 폰 비우기(sync/PhoneWipe.kt): 적기(mark) → 비우기(run) → 마지막 올리기(finish).
/// 상태는 폰 DB가 아니라 따로 둔 파일에 있다(비우는 대상이 폰 DB라서). 기록 내용 · 이름은 적지 않는다.
public final class PhoneWipe: @unchecked Sendable {
    private let home: Home
    private let vault: Vault
    private let store: Store
    private let hooks: PhoneHooks
    private let lock = NSRecursiveLock()

    init(home: Home, vault: Vault, store: Store, hooks: PhoneHooks) {
        self.home = home
        self.vault = vault
        self.store = store
        self.hooks = hooks
    }

    private func read() -> JSON? {
        guard let data = try? Data(contentsOf: home.release), let o = try? JSON.parse(data), o.object != nil else { return nil }
        return o
    }

    private func save(_ state: JSON?) throws {
        if let state {
            try Data(state.text.utf8).write(to: home.release, options: .atomic)
        } else if FileManager.default.fileExists(atPath: home.release.path) {
            try FileManager.default.removeItem(at: home.release)
        }
    }

    private func phase(_ state: JSON?) -> String? { state?["phase"]?.string }

    /// 비우다 만 폰: 끝날 때까지 예전 기록을 보이지 않는다
    public var wiping: Bool { lock.withLock { phase(read()) == "wipe" } }

    /// 새 기기를 받기 직전. [body] = 서버의 DEV0003 답. 이 폰에 사람이 있었을 때만 적는다
    func mark(_ body: String) throws {
        try lock.withLock {
            if wiping { return }
            guard try store.me != nil, try store.meta(Store.Meta.lost) == nil else { return }
            let upload = ReleaseRules.mayUpload(body)
            if upload, let token = try vault.read(Slot.token) {
                try vault.write(Slot.oldToken, token)
            } else {
                try vault.remove(Slot.oldToken)
            }
            let until = Clock.now() + Int64(store.knobs().handoverRetryDays) * Clock.dayMs
            try save([
                "phase": "wipe", "why": ReleaseRules.why(body), "upload": .bool(upload), "until": .int(until), "accounts": true
            ])
        }
    }

    /// 비우기. 여러 번 불러도 같다
    public func run() throws {
        try lock.withLock {
            guard var state = read(), phase(state) == "wipe" else { return }
            let upload = state["upload"]?.bool == true
            // 사람 표시가 없으면 앞서 비운 것(남겨 둔 기록을 다시 건드리지 않는다)
            if try store.me != nil { try store.release(keep: upload) }
            hooks.dropFiles()
            state["phase"] = upload ? "upload" : "done"
            try save(state)
            hooks.released(state["why"]?["reason"]?.string)
        }
    }

    /// 사람이 누른 기록을 적는 동안 비우기가 끼어들지 않게 한다. 새 폰으로 옮겨 이미 비운 폰이면 적지 않고 실패로 돌려준다
    public func whileOurs<T>(_ work: () throws -> T) throws -> T {
        try lock.withLock {
            if ReleaseRules.tooLate(gone: try store.me == nil, reason: why?["reason"]?.string) { throw DanaError("released") }
            return try work()
        }
    }

    /// 비우기에 이어 계정 로그아웃 · 마지막 올리기. [send] = 옛 열쇠로 남겨 둔 기록 올리기(잠금 밖에서)
    func finish(_ send: (String) -> ReleaseRules.Sent) throws {
        try run()
        try signOut()
        guard let state = lock.withLock({ read() }), phase(state) == "upload" else { return }
        let old = try vault.read(Slot.oldToken).map { String(decoding: $0, as: UTF8.self) }
        let over = Clock.now() >= state["until"]?.int64 ?? 0
        let sent = if let old, !over { send(old) } else { ReleaseRules.Sent.refused }
        if sent == .retry || sent == .more { return }
        try store.dropHandover()
        try vault.remove(Slot.oldToken)
        try change { $0["phase"] = "done" }
    }

    /// 이 폰에서 스스로 탈퇴한 때는 화면이 먼저 카카오 연결을 끊으므로, 앱을 보고 있으면 다음 번에 한다
    private func signOut() throws {
        guard let state = lock.withLock({ read() }), state["accounts"]?.bool == true else { return }
        if state["why"]?["reason"]?.string == "erase" && hooks.front() { return }
        // 먼저 적는다: 답하지 않는 계정 앱 때문에 매번 다시 하지 않게
        try change { $0["accounts"] = false }
        hooks.signOut()
    }

    /// 화면에 넘길 까닭(O00r). 사람이 [확인]을 누를 때까지. 이 폰을 이미 다시 쓰기 시작했으면 넘기지 않는다
    public var why: JSON? {
        lock.withLock {
            guard let state = read(), state["seen"]?.bool != true else { return nil }
            let inUse = phase(state) != "wipe" && ((try? store.me) ?? nil) != nil
            return inUse ? nil : state["why"]
        }
    }

    /// 까닭 화면에서 [확인]을 누름
    public func seen() throws { try change { $0["seen"] = true } }

    /// 고쳐 적고, 까닭도 봤고 남은 일도 없으면 표시를 지운다
    private func change(_ edit: (inout JSON) -> Void) throws {
        try lock.withLock {
            guard var next = read() else { return }
            edit(&next)
            let left = phase(next) != "done" || next["accounts"]?.bool == true || next["seen"]?.bool != true
            try save(left ? next : nil)
        }
    }
}

/// 새 폰으로 옮기는 중(sync/MoveState.kt): 옮기는 중인 새 폰은 받기만 한다
public struct MoveState {
    let store: Store

    public var moving: Bool { get throws { try store.meta("moving") != nil } }

    /// 이 이전 폰이 답할 물음(없으면 nil). 화면이 O00q를 띄운다
    public var ask: String? { get throws { try store.meta("move_ask") } }

    /// 서버의 답을 적는다
    func note(_ moving: Bool, now: Int64 = Clock.now()) throws {
        let armed = try store.meta("moving_armed").flatMap(Int64.init)
        if !moving || MoveRules.armedOver(armedAt: armed, now: now) { try store.setMeta("moving_armed", nil) }
        try store.setMeta("moving", moving ? "1" : nil)
    }

    /// 이 폰에서 알람을 걸지 않는 때: 옮기는 중이고 아직 '마치기'를 누르지 않은 새 폰(이전 폰에서 울린다)
    var quiet: Bool { get throws { try moving && store.meta("moving_armed") == nil } }

    func note(ask id: String?) throws { try store.setMeta("move_ask", id) }

    func arm(_ on: Bool) throws { try store.setMeta("moving_armed", on ? String(Clock.now()) : nil) }
}
