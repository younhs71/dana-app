import Foundation

/// 보내기 → 받기 한 바퀴(sync/SyncEngine.kt). 앱이 열릴 때 · 앞으로 올 때 · 기록 직후에 부른다.
/// - 보내기: outbox를 200줄씩. ok면 지우고, conflict면 서버 줄로 덮고 지우고, forbidden · invalid는 지우고 세어 둔다.
///   단 '동의 없음'은 보관했다가 동의가 서버에 닿으면 다시 올린다(R-08).
/// - 받기: seq 순서로. 아직 못 보낸 줄은 덮지 않는다. 새로 챙기게 된 사람은 처음부터 한 번 받는다.
public final class SyncEngine: @unchecked Sendable {
    private static let batch = 200
    private static let page = 500
    private static let hold: Set<String> = ["consent_required", "not_on_server"]
    /// 다시 올리는 표 순서(서버 FK 순서)
    private static let resendOrder = [
        "med_bundle", "medication", "dose_schedule", "schedule_item", "prn_rule", "med_pause", "med_pause_time",
        "med_change", "dose_occurrence", "dose_exception", "prn_dose", "symptom_place", "symptom_record",
        "no_symptom_day", "health_log", "chat_message", "visit", "visit_sheet", "visit_sheet_record",
        "visit_sheet_question"
    ]

    private let store: Store
    private let http: Gateway
    private let wipe: PhoneWipe
    private let flag: UpdateFlag
    private let lock = NSLock()
    private var db: Sqlite { store.db }

    init(store: Store, http: Gateway, wipe: PhoneWipe, flag: UpdateFlag) {
        self.store = store
        self.http = http
        self.wipe = wipe
        self.flag = flag
    }

    private struct Pending {
        let id: String
        let table: String
        let rowId: String
        let op: String
        let base: Int64?
        let payload: String
    }

    /// full: 옮기는 중인 새 폰에서 개수가 서버와 다르면 처음부터 다시 받는다(O03v [다시 가져오기])
    public func runOnce(full: Bool = false) throws -> Bool {
        try lock.withLock {
            if try full && MoveState(store: store).moving { try db.run("DELETE FROM sync_cursor") }
            let asked = Result { try http.authed("GET", "/v1/me") }
            // 풀린 폰이면 이 물음에서 까닭이 적힌다. 인터넷이 끊겨도 비우다 만 것은 이어서 비운다
            try wipe.run()
            let reply = try asked.get()
            try wipe.finish(handover)
            guard reply.status == 200 else {
                flag.see(reply.status)
                return false
            }
            let me = try JSON.parse(reply.body)
            let serverMe = me["person_id"]?.string
            switch TokenLoss.afterMe(serverMe: serverMe, localMe: try store.me, lostMe: try lost) {
            case .idle: return true
            case .wipe:
                try wipe.mark("")
                try wipe.run()
                return true
            case .hold: return false
            case .resume: try store.setMeta(Store.Meta.lost, nil)
            case .change: try store.wipeKeepOutbox()
            case .run: break
            }
            let moving = me["moving"]?.bool == true
            let move = MoveState(store: store)
            try move.note(moving)
            try store.setMeta(Store.Meta.me, serverMe)
            try store.setMeta(Store.Meta.device, me["device_id"]?.string)
            // 보내기가 실패해도 받기는 한다. 옮기는 중이면 받기만 한다(보내면 서버가 거절한다)
            let pushed = try moving || push()
            let pulled = try pull()
            try move.note(ask: me["move_ask"]?.string)
            if pushed && pulled { try? store.prune() }
            return pushed && pulled
        }
    }

    /// 분실 중인지(잃은 사람 id). 화면이 '쓰던 기록 불러오기'를 띄우는 데 쓴다
    public var lost: String? { get throws { try store.meta(Store.Meta.lost) } }

    /// 동의 없음으로 보관한 줄 수
    public var held: Int {
        get throws { try store.count("next_try_at >= ? AND next_try_at < ?", [.int(Store.parked), .int(Store.kept)]) }
    }

    /// 다른 사람이 되기 전 사람의 안 보낸 기록으로 보관한 줄 수
    public var kept: Int { get throws { try store.count("next_try_at = ?", [.int(Store.kept)]) } }

    // MARK: 보내기

    private func push() throws -> Bool {
        while true {
            let batch = try pending("next_try_at <= ?", Clock.now())
            if batch.isEmpty { return true }
            let reply = try? http.authed("POST", "/v1/sync/push", ["changes": changes(batch)])
            if let reply { flag.see(reply.status) }
            guard let reply, reply.status == 200, let results = JSON.lenient(reply.text)["results"]?.array,
                  results.count == batch.count else {
                try backoff(batch)
                return false
            }
            try db.transaction {
                var consent = false
                for (p, res) in zip(batch, results) {
                    try apply(p, res)
                    if p.table == "consent" && res["status"]?.string == "ok" { consent = true }
                }
                // 동의가 서버에 닿으면 보관해 둔 줄과 서버에 없는 기록을 같은 바퀴에서 다시 올린다
                if consent { try resendHeld() }
            }
        }
    }

    private func pending(_ cond: String, _ value: Int64) throws -> [Pending] {
        try db.query(
            "SELECT id, table_name, row_id, op, base_version, payload FROM outbox WHERE \(cond) "
                + "ORDER BY created_at, rowid LIMIT \(Self.batch)",
            [.int(value)]
        ).map {
            Pending(
                id: $0[0].text ?? "", table: $0[1].text ?? "", rowId: $0[2].text ?? "", op: $0[3].text ?? "",
                base: $0[4].int, payload: $0[5].text ?? "{}"
            )
        }
    }

    private func changes(_ batch: [Pending]) throws -> JSON {
        .array(try batch.map { p in
            var row = try JSON.parse(p.payload)
            row["id"] = .string(p.rowId)
            return ["table": .string(p.table), "op": .string(p.op), "row": row, "base_version": p.base.map(JSON.int) ?? .null]
        })
    }

    /// 마지막 올리기: 풀리기 전에 못 보낸 기록을 옛 열쇠로. 올릴 것이 없어도 한 번 보내 '남은 기록 없음'을 알린다
    private func handover(_ old: String) -> ReleaseRules.Sent {
        while true {
            guard let batch = try? pending("next_try_at = ?", Store.handover), let body = try? changes(batch),
                  let left = try? store.handoverCount() else { return .retry }
            let last = left <= batch.count
            let status = (try? http.handover(old, ["changes": body, "done": .bool(last)]))?.status
            if status == 200 {
                do { for p in batch { try drop(p) } } catch { return .retry }
            }
            let sent = ReleaseRules.afterSend(status: status, last: last)
            if sent != .more { return sent }
        }
    }

    private func resendHeld() throws {
        try db.run(
            "UPDATE outbox SET next_try_at = 0, tries = 0 WHERE next_try_at >= ? AND next_try_at < ?",
            [.int(Store.parked), .int(Store.kept)]
        )
        let waiting = try ids("SELECT row_id FROM outbox")
        for table in Self.resendOrder where store.columns[table] != nil {
            for r in try db.query("SELECT id FROM \(table) WHERE seq IS NULL OR seq = 0 ORDER BY rowid") {
                if let id = r[0].text, !waiting.contains(id) { try store.requeue(table, id) }
            }
        }
    }

    /// 서버 답 한 줄. 보내는 동안 같은 줄을 또 고쳤으면 그 고침은 남겨 이어서 보낸다
    private func apply(_ p: Pending, _ res: JSON) throws {
        var base = p.base
        switch res["status"]?.string {
        case "ok":
            if let v = res["version"]?.int64 {
                try db.run("UPDATE \(p.table) SET version = ? WHERE id = ?", [.int(v), .text(p.rowId)])
                base = v
            }
        case "conflict":
            if let row = res["row"], row.object != nil {
                try store.put(p.table, row) // 먼저 온 서버 줄이 맞다
                // 다른 줄로 합쳐졌으면(생활 시간) 이 줄에 이어 보낼 것이 없다
                if row["id"]?.string != p.rowId { return try drop(p) }
                base = row["version"]?.int64 ?? 0
            }
        case let status:
            let n = try store.meta("sync_rejected").flatMap(Int.init) ?? 0
            try store.setMeta("sync_rejected", String(n + 1))
            if status == "forbidden" {
                // '동의 없음'은 버리지 않고 보관한다 → 동의가 생기면 다시 올림
                if Self.hold.contains(res["message"]?.string ?? "") {
                    return try db.run("UPDATE outbox SET next_try_at = ? WHERE id = ?", [.int(Store.parked), .text(p.id)])
                }
                // 권한이 없어 거절된 줄은 되돌린다(있던 줄은 서버 줄로, 새로 만든 줄만 지움)
                if let row = res["row"], row.object != nil {
                    try store.put(p.table, row)
                } else if res["missing"]?.bool == true, try JSON.parse(p.payload)["person_id"] != nil {
                    try store.delete(p.table, p.rowId)
                }
            }
            return try drop(p)
        }
        guard let now = try db.query("SELECT op, payload FROM outbox WHERE id = ?", [.text(p.id)]).first,
              let op = now[0].text, let payload = now[1].text else { return }
        guard let more = try SendRules.later(sentOp: p.op, sent: p.payload, nowOp: op, now: payload) else { return try drop(p) }
        try keepLater(p, op, more, base)
    }

    private func drop(_ p: Pending) throws { try db.run("DELETE FROM outbox WHERE id = ?", [.text(p.id)]) }

    /// 그새 고친 칸만 [more], 서버가 방금 알려 준 판([base]) 위에 다시 보낸다. 서버 줄로 덮였으면 폰 줄에도 다시 적는다
    private func keepLater(_ p: Pending, _ op: String, _ more: JSON, _ base: Int64?) throws {
        if op == "delete" {
            try store.delete(p.table, p.rowId)
        } else if let row = try store.row(p.table, p.rowId)?.object {
            try store.put(p.table, .object(row.merging(more.object ?? [:]) { _, new in new }))
        }
        try db.run(
            "UPDATE outbox SET payload = ?, base_version = ?, tries = 0, next_try_at = 0 WHERE id = ?",
            [.text(more.text), base.map(SQLValue.int) ?? .null, .text(p.id)]
        )
    }

    private func backoff(_ batch: [Pending]) throws {
        for p in batch {
            try db.run(
                "UPDATE outbox SET tries = tries + 1, next_try_at = ? + min(600000, 5000 * (1 << min(tries, 7))) WHERE id = ?",
                [.int(Clock.now()), .text(p.id)]
            )
        }
    }

    // MARK: 받기

    private func pull() throws -> Bool {
        var since = try db.query("SELECT last_seq FROM sync_cursor WHERE scope = 'all'").first?[0].int ?? 0
        var gone: Set<String> = []
        let me = try store.me
        while true {
            guard let page = fetch(since, nil), let next = page["next"]?.int64 else { return false }
            let known = try ids("SELECT id FROM person")
            try applyPage(page) { table, row in
                guard table == "care_link", row["guardian_id"]?.string == me, let pid = row["person_id"]?.string else { return }
                if !row.missing("deleted_at") {
                    // 가족에서 빠졌거나 그 사람 기록을 지웠다: 사본을 지운다(다시 이어지면 처음부터 받는다)
                    if pid != me { gone.insert(pid) }
                    try owe(pid, nil)
                } else {
                    gone.remove(pid)
                    if !known.contains(pid) { try owe(pid, 0) }
                }
            }
            since = next
            try db.run(
                "INSERT OR REPLACE INTO sync_cursor (scope, last_seq, synced_at) VALUES ('all', ?, ?)",
                [.int(since), .int(Clock.now())]
            )
            if page["more"]?.bool != true { break }
        }
        for p in gone { try store.forget(person: p) }
        for (p, from) in try owed {
            guard var s = from.int64 else { continue }
            while true {
                guard let page = fetch(s, p), let next = page["next"]?.int64 else { return false }
                try applyPage(page) { _, _ in }
                let more = page["more"]?.bool == true
                try owe(p, more ? next : nil)
                if !more { break }
                s = next
            }
        }
        return true
    }

    /// 새로 챙기게 된 사람 가운데 아직 다 못 받은 사람 → 받은 데까지. 폰에 적어 두어, 인터넷이 끊기거나 앱이 꺼져도 이어서 받는다
    private var owed: [String: JSON] { get throws { JSON.lenient(try store.meta(Self.owedKey) ?? "").object ?? [:] } }
    private static let owedKey = "pull_owed"

    private func owe(_ person: String, _ seq: Int64?) throws {
        var all = try owed
        if all[person] == nil && seq == nil { return }
        all[person] = seq.map(JSON.int)
        try store.setMeta(Self.owedKey, all.isEmpty ? nil : JSON.object(all).text)
    }

    private func fetch(_ since: Int64, _ person: String?) -> JSON? {
        let q = "/v1/sync/pull?since=\(since)&limit=\(Self.page)" + (person.map { "&person_id=\($0)" } ?? "")
        guard let r = try? http.authed("GET", q) else { return nil }
        flag.see(r.status)
        return r.status == 200 ? try? JSON.parse(r.body) : nil
    }

    private func applyPage(_ page: JSON, _ seen: (String, JSON) throws -> Void) throws {
        guard let changes = page["changes"]?.array else { throw DanaError("받은 것을 읽을 수 없어요") }
        try db.transaction {
            // 쓰기를 막은 뒤에 읽는다: 그 사이 폰에서 적은 줄을 서버의 옛 값으로 덮지 않게
            let waiting = try ids("SELECT row_id FROM outbox")
            for change in changes {
                guard let table = change["table"]?.string, let row = change["row"], let id = row["id"]?.string else {
                    throw DanaError("받은 줄을 읽을 수 없어요")
                }
                try seen(table, row)
                if !waiting.contains(id) { try store.put(table, row) }
            }
        }
    }

    private func ids(_ sql: String) throws -> Set<String> { Set(try db.query(sql).compactMap { $0[0].text }) }
}
