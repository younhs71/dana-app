import Foundation

/// 폰 안 다나 한 벌. 다리(DanaCorePlugin)는 화면의 말을 이리로 옮기기만 한다.
public final class Dana: @unchecked Sendable {
    public struct Assets {
        let schema: String
        let columns: String
        public init(schema: String, columns: String) {
            self.schema = schema
            self.columns = columns
        }
    }

    public let store: Store
    public let http: Gateway
    public let engine: SyncEngine
    public let wipe: PhoneWipe
    public let updater: WebUpdater
    public let flag = UpdateFlag()
    public let rings: Rings
    public let native: Int
    private let tokenLock = NSLock()
    private var token: String?
    /// 아이폰이 준 푸시 토큰(16진수). 앱을 켤 때마다 새로 받는다
    var pushToken: String? {
        get { tokenLock.withLock { token } }
        set { tokenLock.withLock { token = newValue } }
    }
    public var doses: Doses { Doses(store: store) }
    public var move: MoveState { MoveState(store: store) }

    public init(
        home: Home, vault: Vault, transport: Transport, assets: Assets, updater: WebUpdater, native: Int,
        hooks: PhoneHooks = PhoneHooks(), rings port: RingPort? = nil
    ) throws {
        try home.prepare(vault)
        self.native = native
        self.updater = updater
        store = try Store(home: home, vault: vault, schema: assets.schema, columns: assets.columns)
        let rings = Rings(store: store, port: port)
        self.rings = rings
        // 비운 폰은 울리지 않는다
        var hooks = hooks
        let released = hooks.released
        hooks.released = { why in
            rings.soon()
            released(why)
        }
        wipe = PhoneWipe(home: home, vault: vault, store: store, hooks: hooks)
        http = Gateway(transport: transport, vault: vault, store: store, wipe: wipe) {
            Bridge.header(native: native, web: updater.web)
        }
        engine = SyncEngine(store: store, http: http, wipe: wipe, flag: flag)
    }

    /// 화면의 dbWrite
    @discardableResult
    public func write(_ table: String, _ row: JSON, delete: Bool) throws -> String {
        var row = row
        // 폰 설정은 이 폰 것만: 화면은 폰 번호를 모르므로 여기서 채운다
        if table == "device_setting" && row["device_id"] == nil {
            guard let device = try store.meta(Store.Meta.device) else { throw DanaError("device") }
            row["device_id"] = .string(device)
        }
        let id = try wipe.whileOurs { try store.write(table, row, delete: delete) }
        if Rings.tables.contains(table) { rings.soon() }
        return id
    }

    /// 보내기 · 받기 한 바퀴. 받은 것에 맞춰 알람도 고친다
    @discardableResult
    func exchange(full: Bool = false) -> Bool {
        defer { rings.soon() }
        let ok = (try? engine.runOnce(full: full)) ?? false
        if ok { sendPushToken() }
        return ok
    }

    /// 아이폰이 준 푸시 토큰을 서버에 알린다(IOS-PSH-01). 사람 · 폰 · 토큰이 바뀌었을 때와 하루에 한 번만
    private func sendPushToken() {
        guard let token = pushToken, let me = try? store.me, let device = try? store.meta(Store.Meta.device) else { return }
        let mark = "\(me)|\(device)|\(token)|\(LocalDate(millis: Clock.now(), zone: Clock.seoul))"
        if (try? store.meta("push.sent")) == mark { return }
        guard let r = try? http.authed("POST", "/v1/devices/push", ["token": .string("apns:" + token)]), r.status == 204
        else { return }
        try? store.setMeta("push.sent", mark)
    }

    /// 화면의 doseAnswer
    func answer(_ args: JSON, _ occurrence: String) throws {
        try wipe.whileOurs {
            try doses.answer(
                occurrence, args["answer"]?.string, takenAt: args["takenAt"]?.string, minutes: args["minutes"]?.int,
                person: args["personId"]?.string
            )
        }
        rings.soon()
    }

    /// 알람 · 알림의 단추. 앱을 열지 않고 적고, 남은 알람까지 고친 뒤에 돌아온다
    public func answerRing(_ occurrences: [String], _ what: String) throws {
        try wipe.whileOurs { try doses.answerOpen(occurrences, what) }
        rings.now()
    }

    /// 화면의 syncNow
    public func sync(full: Bool) -> JSON {
        let ok = exchange(full: full)
        return [
            "ok": .bool(ok),
            // 동의 없음으로 보관한 줄 수
            "held": .int(Int64((try? engine.held) ?? 0)),
            "moving": .bool((try? move.moving) ?? false),
            "moveAsk": JSON((try? move.ask) ?? nil),
            // 이 기기의 사람(서버 /v1/me)
            "me": JSON((try? store.me) ?? nil),
            // 토큰을 잃어 받기를 멈춘 폰이면 잃은 사람 id
            "lost": JSON((try? engine.lost) ?? nil),
            // 다른 사람이 되기 전 사람의 안 보낸 기록으로 보관한 줄 수
            "kept": .int(Int64((try? engine.kept) ?? 0))
        ]
    }

    /// 앱을 켤 때 · 화면의 checkUpdate: 판 정보를 받아 운영 설정값을 적고 새 화면 묶음을 받아 둔다
    public func checkUpdate() throws -> JSON {
        let r = try http.publicGet("/v1/app/version")
        flag.see(r.status, r.text)
        if r.status == 426 { return ["updateRequired": true] }
        guard r.status == 200 else { throw DanaError("연결 안 됨") }
        let knobs = store.knobs()
        try? store.note(settings: r.text)
        if store.knobs() != knobs { rings.soon() }
        updater.check(r.text) { try self.http.publicGet($0, limit: $1) }
        let info = JSON.lenient(r.text)
        let min = info["policy"]?["min_native"]?.int ?? 0
        return [
            "web": .int(Int64(updater.web)), "pending": .int(Int64(updater.pending)),
            "latestWeb": .int(Int64(info["web"]?["version"]?.int ?? 0)), "minNative": .int(Int64(min)),
            "native": .int(Int64(native)), "updateNative": .bool(native < min), "updateRequired": .bool(flag.required)
        ]
    }

    /// 이 폰에만 두는 설정(정해진 열쇠만)
    public func local(_ key: String) throws -> String? {
        guard LocalPrefs.keys.contains(key) else { throw DanaError("모르는 열쇠") }
        return try store.meta("local.\(key)")
    }

    public func setLocal(_ key: String, _ value: String) throws {
        guard LocalPrefs.keys.contains(key), value.utf16.count <= LocalPrefs.maxLength else { throw DanaError("저장할 수 없어요") }
        try store.setMeta("local.\(key)", value)
        if Rings.keys.contains(key) { rings.soon() }
    }

    /// 화면의 moveArm. 마치기 전에 알람부터 걸고(arm), 마치면 옮기는 중 표시를 지운다(done)
    public func moveArm(_ step: String?) throws {
        switch step {
        case "arm": try move.arm(true)
        case "done": try move.note(false)
        default: try move.arm(false)
        }
    }

    /// 화면의 nextAlarm: 다음 약의 때와 이 폰에 실제로 걸렸는지(먼저 다시 건다)
    public func nextAlarm() throws -> JSON {
        guard let next = try doses.nextPlanned(now: Clock.now()) else {
            rings.now()
            return ["at": .null, "scheduled": false]
        }
        return ["at": .string(Clock.iso(next.at)), "scheduled": .bool(rings.armed(next.id))]
    }
}
