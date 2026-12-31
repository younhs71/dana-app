import Foundation

/// 폰 DB(안드로이드 db/DanaDb.kt · sync/LocalStore.kt). 표는 두 앱이 함께 쓰는 schema.sql · columns.json(서버 spec에서 만든 것).
/// 스키마 해시가 바뀌면 모양이 달라진 사본 표만 비우고 처음부터 다시 받는다. 폰 전용 표(outbox 등)는 남긴다.
public final class Store: @unchecked Sendable {
    /// 다른 사람이 되기 전 사람의 안 보낸 기록(보내지 않고 지우지 않음)
    static let kept = Int64.max / 2
    /// 풀린 폰이 옛 열쇠로 마지막으로 올릴 줄
    static let handover = kept + 1
    /// '동의 없음'으로 보관한 줄(다시 올리기 전까지 안 보냄)
    static let parked = Int64.max / 4

    enum Meta {
        static let me = "me"
        static let device = "device"
        static let lost = "lost_me"
        static let schema = "schema_hash"
    }

    private static let serverColumns = ["version", "seq", "created_at", "updated_at", "updated_by", "updated_device"]

    /// 표 → 열 → 서버 형식
    public let columns: [String: [String: String]]
    let db: Sqlite

    public init(home: Home, vault: Vault, schema: String, columns text: String) throws {
        columns = (try JSON.parse(text).object ?? [:]).mapValues { ($0.object ?? [:]).compactMapValues(\.string) }
        db = try Self.open(home.db, vault)
        try ensure(schema)
    }

    private static func open(_ file: URL, _ vault: Vault) throws -> Sqlite {
        if let key = try vault.read(Slot.db) { return try Sqlite(path: file.path, key: key) }
        // 열쇠가 없으면 남은 파일은 누구도 열 수 없다(다른 아이폰에서 옮겨 온 것)
        for tail in ["", "-wal", "-shm"] {
            let left = URL(fileURLWithPath: file.path + tail)
            if FileManager.default.fileExists(atPath: left.path) { try FileManager.default.removeItem(at: left) }
        }
        var rng = SystemRandomNumberGenerator()
        let key = Data((0..<32).map { _ in UInt8.random(in: .min ... .max, using: &rng) })
        try vault.write(Slot.db, key)
        return try Sqlite(path: file.path, key: key)
    }

    private func ensure(_ schema: String) throws {
        let want = Convert.schemaHash(schema)
        let statements = Convert.statements(schema)
        try db.run("CREATE TABLE IF NOT EXISTS local_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        if try meta(Meta.schema) == want { return }
        let made = try db.query("SELECT name, sql FROM sqlite_master WHERE type IN ('table', 'index') AND sql IS NOT NULL")
        let stored = Dictionary(uniqueKeysWithValues: made.map { ($0[0].text ?? "", $0[1].text ?? "") })
        try db.transaction {
            // 새 표나 새 칸만 더해졌으면 사본을 비우지 않는다: 동의 전이라 이 폰에만 있는 기록이 사라지지 않게
            if let adds = Convert.additions(stored: stored, statements: statements, copies: Set(columns.keys)) {
                for s in adds { try db.run(s) }
            } else {
                for t in columns.keys { try db.run("DROP TABLE IF EXISTS \(t)") }
            }
            for s in statements { try db.run(s) }
            try db.run("DELETE FROM sync_cursor")
            try setMeta(Meta.schema, want)
        }
    }

    // MARK: 적어 두는 값

    public func meta(_ key: String) throws -> String? {
        try db.query("SELECT value FROM local_meta WHERE key = ?", [.text(key)]).first?[0].text
    }

    /// nil이면 지운다
    public func setMeta(_ key: String, _ value: String?) throws {
        if let value {
            try db.run("INSERT OR REPLACE INTO local_meta (key, value) VALUES (?, ?)", [.text(key), .text(value)])
        } else {
            try db.run("DELETE FROM local_meta WHERE key = ?", [.text(key)])
        }
    }

    /// 앞 글자가 같은 열쇠들(아픈 곳 사진 · 동영상 `media.`)
    public func metaKeys(_ prefix: String) throws -> [String] {
        try db.query(
            "SELECT key FROM local_meta WHERE substr(key, 1, ?) = ?", [.int(Int64(prefix.count)), .text(prefix)]
        ).compactMap { $0[0].text }
    }

    public var me: String? { get throws { try meta(Meta.me) } }

    func knobs() -> Knobs { Knobs.parse((try? meta(Knobs.meta)) ?? nil) }

    /// 판 확인 응답(200)의 settings를 적어 둔다
    func note(settings body: String) throws {
        guard let got = JSON.lenient(body)["settings"], got.object != nil else { return }
        try setMeta(Knobs.meta, got.text)
    }

    // MARK: 한 줄

    /// 서버 JSON 한 줄 → 폰에 덮어쓰기. 지운 줄(deleted_at)은 폰에서 지운다
    func put(_ table: String, _ row: JSON) throws {
        guard let cols = columns[table] else { return }
        guard let id = row["id"]?.string else { throw DanaError("줄 번호가 없어요") }
        if !row.missing("deleted_at") { return try delete(table, id) }
        var names: [String] = []
        var values: [SQLValue] = []
        for (name, pg) in cols {
            guard let v = row[name] else { continue }
            names.append(name)
            values.append(try Convert.toLocal(pg, v))
        }
        let marks = names.map { _ in "?" }.joined(separator: ", ")
        try db.run("INSERT OR REPLACE INTO \(table) (\(names.joined(separator: ", "))) VALUES (\(marks))", values)
    }

    func delete(_ table: String, _ id: String) throws {
        try db.run("DELETE FROM \(table) WHERE id = ?", [.text(id)])
    }

    /// 폰의 한 줄 → 서버로 보낼 JSON(빈 칸은 넣지 않는다)
    func row(_ table: String, _ id: String) throws -> JSON? {
        guard let cols = columns[table] else { return nil }
        return try db.named("SELECT * FROM \(table) WHERE id = ?", [.text(id)]).first.map { try json($0, cols) }
    }

    private func json(_ row: [String: SQLValue], _ cols: [String: String]) throws -> JSON {
        var out: [String: JSON] = [:]
        for (name, value) in row where value != .null {
            if let pg = cols[name] { out[name] = try Convert.toServer(pg, value) }
        }
        return .object(out)
    }

    /// 화면이 읽는 길. 표 · 열 이름은 정해진 것만, 값은 바인딩으로(SQL을 받지 않는다)
    public func select(_ table: String, where cond: [String: JSON], orderBy: String?, limit: Int) throws -> [JSON] {
        guard let cols = columns[table] else { throw DanaError("모르는 표") }
        var sql = "SELECT * FROM \(table)"
        var args: [SQLValue] = []
        let parts = try cond.map { name, value in
            guard let pg = cols[name] else { throw DanaError("모르는 열") }
            if value.isNull { return "\(name) IS NULL" }
            args.append(try Convert.toLocal(pg, value))
            return "\(name) = ?"
        }
        if !parts.isEmpty { sql += " WHERE " + parts.joined(separator: " AND ") }
        if let orderBy {
            let p = orderBy.split(separator: " ").map(String.init)
            guard let first = p.first, cols[first] != nil,
                  p.count == 1 || (p.count == 2 && ["asc", "desc"].contains(p[1].lowercased())) else {
                throw DanaError("정렬")
            }
            sql += " ORDER BY " + p.joined(separator: " ")
        }
        sql += " LIMIT \(min(max(limit, 1), 1000))"
        return try db.named(sql, args).map { try json($0, cols) }
    }

    // MARK: 기록 쓰기(폰에서 기록을 쓰는 단 하나의 길)

    /// 폰 표에 바로 쓰고 같은 트랜잭션에서 보낼 줄에 넣는다. 아직 못 보낸 줄을 또 고치면 하나로 합친다. 돌려줌: 줄 id
    @discardableResult
    public func write(_ table: String, _ row: JSON, delete gone: Bool = false) throws -> String {
        guard columns[table] != nil else { throw DanaError("모르는 표") }
        var row = row
        let given = row["id"]?.string ?? ""
        let id = given.isEmpty ? Convert.newId() : given
        row["id"] = .string(id)
        return try db.transaction {
            let current = try self.row(table, id)
            let base: Int64? = (current?["seq"]?.int64 ?? 0) > 0 ? current?["version"]?.int64 ?? 0 : nil
            if gone {
                try delete(table, id)
            } else {
                let old = try current?.object ?? newRow()
                try put(table, .object(old.merging(row.object ?? [:]) { _, new in new }))
            }
            try enqueue(table, id, gone ? "delete" : "upsert", row, base)
            return id
        }
    }

    /// 폰에만 있는(서버에 닿지 않은) 한 줄을 통째로 보낼 줄에 다시 넣는다. 서버가 채우는 열은 뺀다
    func requeue(_ table: String, _ id: String) throws {
        guard let row = try row(table, id)?.object else { return }
        try enqueue(table, id, "upsert", .object(row.filter { !Self.serverColumns.contains($0.key) }), nil)
    }

    private func newRow() throws -> [String: JSON] {
        let now = JSON.string(Clock.iso(Clock.now()))
        return [
            "version": 1, "seq": 0, "created_at": now, "updated_at": now,
            "updated_by": .string(try meta(Meta.me) ?? ""),
            "updated_device": .string(try meta(Meta.device) ?? "")
        ]
    }

    private func enqueue(_ table: String, _ id: String, _ op: String, _ row: JSON, _ base: Int64?) throws {
        let pending = try db.query(
            "SELECT id, payload FROM outbox WHERE table_name = ? AND row_id = ? ORDER BY created_at LIMIT 1",
            [.text(table), .text(id)]
        ).first
        if let pending, let old = pending[1].text {
            let merged = (try JSON.parse(old).object ?? [:]).merging(row.object ?? [:]) { _, new in new }
            try db.run(
                "UPDATE outbox SET payload = ?, op = ? WHERE id = ?", [.text(JSON.object(merged).text), .text(op), pending[0]]
            )
            return
        }
        try db.run(
            "INSERT INTO outbox (id, table_name, row_id, op, base_version, payload, tries, next_try_at, created_at) "
                + "VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)",
            [
                .text(Convert.newId()), .text(table), .text(id), .text(op), base.map(SQLValue.int) ?? .null,
                .text(row.text), .int(Clock.now())
            ]
        )
    }

    // MARK: 비우기

    /// 한 사람의 사본을 지운다(가족에서 빠졌거나 기록을 모두 지운 사람). 그 사람에게 보낼 줄도 버린다
    func forget(person: String) throws {
        try db.transaction {
            for (table, cols) in columns {
                if table == "person" {
                    try delete(table, person)
                } else if cols["person_id"] != nil {
                    try db.run("DELETE FROM \(table) WHERE person_id = ?", [.text(person)])
                }
            }
            for r in try db.query("SELECT id, payload FROM outbox")
            where JSON.lenient(r[1].text)["person_id"]?.string == person {
                try db.run("DELETE FROM outbox WHERE id = ?", [r[0]])
            }
        }
    }

    /// 이전 폰 비우기(WDR-1). [keep]이면 아직 못 보낸 기록만 남겨 옛 열쇠로 올릴 줄로 묶는다.
    /// 끝나면 지운 줄이 파일에도 남지 않게 다시 쓴다
    func release(keep: Bool) throws {
        try db.transaction {
            for t in columns.keys { try db.run("DELETE FROM \(t)") }
            if keep {
                try db.run("DELETE FROM outbox WHERE next_try_at >= ?", [.int(Self.kept)])
            } else {
                try db.run("DELETE FROM outbox")
            }
            try db.run("UPDATE outbox SET next_try_at = ?", [.int(Self.handover)])
            try db.run("DELETE FROM sync_cursor")
            try db.run("DELETE FROM local_meta WHERE key <> ?", [.text(Meta.schema)])
        }
        try? db.run("VACUUM")
        try? db.run("PRAGMA wal_checkpoint(TRUNCATE)")
    }

    /// 이 폰이 다른 사람이 됐을 때(IDN-2). 사본 · 받기 위치는 비우되 안 보낸 기록은 지우지 않고 묶어 둔다
    func wipeKeepOutbox() throws {
        try db.transaction {
            for t in columns.keys { try db.run("DELETE FROM \(t)") }
            try db.run("UPDATE outbox SET next_try_at = ? WHERE next_try_at <> ?", [.int(Self.kept), .int(Self.handover)])
            try db.run("DELETE FROM sync_cursor")
            // 이 폰의 아픈 곳 사진 · 동영상이 어느 기록 것인지는 이 폰에만 있어 남긴다
            try db.run("DELETE FROM local_meta WHERE key <> ? AND substr(key, 1, 6) <> 'media.'", [.text(Meta.schema)])
        }
    }

    func count(_ cond: String, _ args: [SQLValue]) throws -> Int {
        Int(try db.query("SELECT COUNT(*) FROM outbox WHERE \(cond)", args).first?[0].int ?? 0)
    }

    func handoverCount() throws -> Int { try count("next_try_at = ?", [.int(Self.handover)]) }

    func dropHandover() throws { try db.run("DELETE FROM outbox WHERE next_try_at = ?", [.int(Self.handover)]) }

    /// 폰 사본은 최근 며칠(설정 phone_keep_days) + 쓰는 약만(sync/Retention.kt). 하루 한 번, 아직 못 보낸 줄은 남긴다
    func prune(today: LocalDate = LocalDate(millis: Clock.now(), zone: .current)) throws {
        if try meta("pruned_on") == today.description { return }
        let cut = today.plus(-knobs().phoneKeepDays)
        let sent = "id NOT IN (SELECT row_id FROM outbox)"
        for t in ["dose_occurrence", "symptom_record", "no_symptom_day", "dose_exception"]
        where columns[t]?["local_date"] != nil {
            try db.run("DELETE FROM \(t) WHERE local_date < ? AND \(sent)", [.text(cut.description)])
        }
        for (t, col) in [("chat_message", "created_at"), ("prn_dose", "taken_at"), ("med_change", "created_at")]
        where columns[t]?[col] != nil {
            try db.run("DELETE FROM \(t) WHERE \(col) < ? AND \(sent)", [.int(Int64(cut.epochDay) * Clock.dayMs)])
        }
        try setMeta("pruned_on", today.description)
    }
}
