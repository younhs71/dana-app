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
    public let native: Int
    public var doses: Doses { Doses(store: store) }
    public var move: MoveState { MoveState(store: store) }

    public init(
        home: Home, vault: Vault, transport: Transport, assets: Assets, updater: WebUpdater, native: Int,
        hooks: PhoneHooks = PhoneHooks()
    ) throws {
        try home.prepare(vault)
        self.native = native
        self.updater = updater
        store = try Store(home: home, vault: vault, schema: assets.schema, columns: assets.columns)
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
        return try wipe.whileOurs { try store.write(table, row, delete: delete) }
    }

    /// 화면의 syncNow
    public func sync(full: Bool) -> JSON {
        let ok = (try? engine.runOnce(full: full)) ?? false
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
        try? store.note(settings: r.text)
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
    }

    /// 화면의 moveArm. 아이폰은 아직 알람이 없어(I0) 걸 것은 없고, 옮기는 중 표시만 다룬다
    public func moveArm(_ step: String?) throws {
        switch step {
        case "arm": try move.arm(true)
        case "done": try move.note(false)
        default: try move.arm(false)
        }
    }

    /// 화면의 nextAlarm: 다음 약의 때와 이 폰에 실제로 걸렸는지. 알람은 I0에서 만들므로 지금은 늘 '안 걸림' —
    /// 그래야 옮기기를 마칠 때 화면이 '울리지 않아요'라고 먼저 묻는다(이전 폰의 알람은 마치면 멈춘다)
    public func nextAlarm() throws -> JSON {
        ["at": JSON(try doses.nextPlanned(now: Clock.now()).map(Clock.iso)), "scheduled": false]
    }
}
