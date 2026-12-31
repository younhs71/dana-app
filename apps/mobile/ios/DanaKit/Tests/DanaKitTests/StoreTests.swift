@testable import DanaKit
import XCTest

final class StoreTests: XCTestCase {
    private var server = FakeServer()

    override func setUp() { server = FakeServer() }

    /// 사람 'p1'이 이어진 폰. 보낸 줄마다 [push]가 답을 정한다
    private func joined(
        _ phone: Phone? = nil, me: JSON = ["person_id": "p1", "device_id": "d1"],
        push: @escaping (JSON) -> JSON = { _ in ["status": "ok", "version": 1] }, pull: [JSON] = []
    ) throws -> Phone {
        server.answer = { method, path, token, body in
            switch path {
            case "/v1/devices": return (201, ["token": "t1"])
            case "/v1/me": return (200, me)
            case "/v1/sync/push": return (200, ["results": .array((body["changes"]?.array ?? []).map(push))])
            default: return (200, ["changes": .array(pull), "next": 7, "more": false])
            }
        }
        let p = try phone ?? Phone(server)
        XCTAssertTrue(try p.dana.engine.runOnce())
        return p
    }

    private func pushed() -> [JSON] {
        server.calls.filter { $0.path == "/v1/sync/push" }.flatMap { $0.body["changes"]?.array ?? [] }
    }

    private let visit: JSON = ["person_id": "p1", "hospital": "병원", "starts_at": "2026-12-31T01:00:00Z", "remind": ["day"]]

    // MARK: 저장

    func testFileIsEncryptedAndSurvivesRestart() throws {
        let p = try joined()
        let id = try p.dana.write("visit", visit, delete: false)
        for name in ["dana.db", "dana.db-wal"] {
            let raw = try Data(contentsOf: p.dir.appendingPathComponent(name))
            XCTAssertNil(raw.range(of: Data("SQLite format 3".utf8)))
            XCTAssertNil(raw.range(of: Data("병원".utf8)))
        }
        let again = try Phone(server, dir: p.dir, vault: p.vault)
        let row = try again.select("visit", ["id": .string(id)])[0]
        XCTAssertEqual(row["hospital"], "병원")
        XCTAssertEqual(row["starts_at"], "2026-12-31T01:00:00Z")
        XCTAssertEqual(row["remind"], ["day"])
        XCTAssertEqual(row["updated_device"], "d1")
        XCTAssertNil(row["deleted_at"])
    }

    /// 다른 열쇠로는 열리지 않고, 못 여는 파일을 지우지도 않는다
    func testWrongKeyThrowsAndKeepsFile() throws {
        let p = try joined()
        try p.dana.write("visit", visit, delete: false)
        let other = MemoryVault()
        try other.write(Slot.db, Data(repeating: 1, count: 32))
        XCTAssertThrowsError(try Phone(server, dir: p.dir, vault: other))
        XCTAssertEqual(try Phone(server, dir: p.dir, vault: p.vault).select("visit").count, 1)
    }

    /// 앱을 지웠다 다시 깔면(폴더는 비고 키체인만 남음) 남은 토큰을 쓰지 않고 처음부터
    func testReinstallStartsFresh() throws {
        let p = try joined()
        let again = try Phone(server, vault: p.vault)
        XCTAssertNil(try p.vault.read(Slot.token))
        XCTAssertNil(try again.dana.store.me)
    }

    func testSelectRefusesUnknownNames() throws {
        let p = try joined()
        XCTAssertThrowsError(try p.select("sqlite_master"))
        XCTAssertThrowsError(try p.select("visit", ["1=1 --": 1]))
        for order in ["id; DROP TABLE visit", "id up", "nope"] {
            XCTAssertThrowsError(try p.dana.store.select("visit", where: [:], orderBy: order, limit: 1))
        }
        XCTAssertThrowsError(try p.dana.setLocal("token", "x"))
        XCTAssertThrowsError(try p.dana.write("outbox", [:], delete: false))
    }

    /// 새 표 · 새 칸만 더해진 스키마에서는 아직 안 올라간 기록이 남는다
    func testSchemaAdditionKeepsRows() throws {
        let p = try joined()
        try p.dana.write("visit", visit, delete: false)
        let next = assets.schema.replacingOccurrences(of: "schema-hash: ", with: "schema-hash: x")
            .replacingOccurrences(of: "CREATE TABLE IF NOT EXISTS local_meta", with: "CREATE TABLE IF NOT EXISTS extra (id TEXT);\nCREATE TABLE IF NOT EXISTS local_meta")
        let store = try Store(home: Home(p.dir), vault: p.vault, schema: next, columns: assets.columns)
        XCTAssertEqual(try store.select("visit", where: [:], orderBy: nil, limit: 9).count, 1)
        XCTAssertEqual(try store.me, "p1")
    }

    // MARK: 보내기

    func testEditsMergeIntoOneRowUntilSent() throws {
        let p = try joined()
        let id = try p.dana.write("visit", visit, delete: false)
        try p.dana.write("visit", ["id": .string(id), "hospital": .null], delete: false)
        XCTAssertEqual(try p.waiting, 1)
        XCTAssertNil(try p.select("visit")[0]["hospital"])
        XCTAssertTrue(try p.dana.engine.runOnce())
        XCTAssertEqual(try p.waiting, 0)
        let sent = pushed()
        XCTAssertEqual(sent.count, 1)
        XCTAssertEqual(sent[0]["row"]?["hospital"], .null) // 비운 칸도 간다
        XCTAssertEqual(sent[0]["base_version"], .null)
    }

    /// 보내는 동안 또 누른 답은 이어서 간다
    func testEditWhileSendingIsSentNext() throws {
        let p = try joined()
        let id = try p.dana.write("visit", visit, delete: false)
        var once = true
        _ = try joined(p) { _ in
            if once {
                once = false
                _ = try? p.dana.write("visit", ["id": .string(id), "hospital": "다른 병원"], delete: false)
            }
            return ["status": "ok", "version": 3]
        }
        XCTAssertEqual(try p.waiting, 0)
        let last = pushed().last
        XCTAssertEqual(last?["row"]?["hospital"], "다른 병원")
        XCTAssertNil(last?["row"]?["starts_at"])
        XCTAssertEqual(last?["base_version"], 3)
    }

    func testRejections() throws {
        let p = try joined()
        let mine = try p.dana.write("visit", visit, delete: false)
        // 동의 없음 → 보관, 폰에는 그대로
        _ = try joined(p, push: { _ in ["status": "forbidden", "message": "consent_required"] })
        XCTAssertEqual(try p.dana.engine.held, 1)
        XCTAssertEqual(try p.select("visit").count, 1)
        // 동의가 닿으면 같은 바퀴에서 다시 올라간다
        try p.dana.write("consent", ["person_id": "p1", "given_by": "p1", "kind": "share", "granted": true, "method": "screen_check", "text_version": "1", "at": "2026-12-31T01:00:00Z"], delete: false)
        server.calls = []
        _ = try joined(p)
        XCTAssertEqual(pushed().map { $0["table"] }, ["consent", "visit"])
        XCTAssertEqual(try p.waiting, 0)
        // 권한 없음: 새로 만든 줄은 지우고, 있던 줄은 서버 줄로 되돌린다
        try p.dana.write("visit", visit, delete: false)
        _ = try joined(p, push: { _ in ["status": "forbidden", "missing": true] })
        XCTAssertEqual(try p.select("visit").map { $0["id"] }, [.string(mine)])
    }

    /// 서버에 못 닿으면 기록은 남고, 조금 있다가 다시 보낸다
    func testOfflineKeepsRows() throws {
        let p = try joined()
        try p.dana.write("visit", visit, delete: false)
        server.answer = { _, _, _, _ in throw DanaError("끊김") }
        XCTAssertThrowsError(try p.dana.engine.runOnce())
        XCTAssertEqual(p.dana.sync(full: false)["ok"], false)
        XCTAssertEqual(try p.waiting, 1)
    }

    // MARK: 받기

    private func row(_ id: String, _ hospital: String, _ more: [String: JSON] = [:]) -> JSON {
        let base: [String: JSON] = [
            "id": .string(id), "person_id": "p1", "version": 2, "seq": 5, "created_at": "2026-12-31T01:00:00Z",
            "updated_at": "2026-12-31T01:00:00Z", "updated_by": "p1", "updated_device": "d2",
            "starts_at": "2026-12-31T01:00:00Z", "hospital": .string(hospital), "remind": []
        ]
        return ["table": "visit", "row": .object(base.merging(more) { $1 })]
    }

    func testPullDoesNotCoverUnsentEdits() throws {
        let p = try joined(pull: [row("v1", "서버"), row("v2", "서버")])
        XCTAssertEqual(try p.select("visit").count, 2)
        try p.dana.write("visit", ["id": "v1", "hospital": "폰"], delete: false)
        // 보내기는 실패하고 받기만 된다
        let base = server.answer
        server.answer = { m, path, t, b in
            path == "/v1/sync/push" ? (503, [:]) : path.hasPrefix("/v1/sync/pull")
                ? (200, ["changes": [self.row("v1", "새 서버"), self.row("v2", "", ["deleted_at": "2026-12-31T02:00:00Z"])], "next": 9, "more": false])
                : try base(m, path, t, b)
        }
        XCTAssertFalse(try p.dana.engine.runOnce())
        XCTAssertEqual(try p.select("visit").map { $0["hospital"] }, ["폰"])
        XCTAssertEqual(try p.waiting, 1)
        XCTAssertTrue(server.calls.last!.path.contains("since=7"))
    }

    // MARK: 토큰 분실 · 풀린 폰 · 옮기기

    /// 토큰을 잃어도(서버가 모르는 토큰) 사본과 안 보낸 기록은 그대로이고, 같은 사람으로 돌아오면 올라간다
    func testLostTokenHolds() throws {
        let p = try joined()
        try p.dana.write("visit", visit, delete: false)
        server.answer = { _, path, token, _ in
            if path == "/v1/devices" { return (201, ["token": "t2"]) }
            return token == "t2" ? (200, ["person_id": .null, "device_id": "d2"]) : (401, ["code": "DEV0002"])
        }
        XCTAssertFalse(try p.dana.engine.runOnce())
        XCTAssertEqual(try p.dana.engine.lost, "p1")
        XCTAssertEqual(try p.waiting, 1)
        XCTAssertEqual(try p.select("visit").count, 1)
        _ = try joined(p)
        XCTAssertNil(try p.dana.engine.lost)
        XCTAssertEqual(try p.waiting, 0)
    }

    /// 다른 사람이 되면 사본은 비우고 앞 사람의 안 보낸 기록은 보내지 않고 보관
    func testOtherPersonKeepsOldOutbox() throws {
        let p = try joined()
        try p.dana.write("visit", visit, delete: false)
        server.calls = []
        _ = try joined(p, me: ["person_id": "p2", "device_id": "d1"])
        XCTAssertEqual(try p.dana.engine.kept, 1)
        XCTAssertEqual(try p.select("visit").count, 0)
        XCTAssertTrue(pushed().isEmpty)
    }

    /// 화면이 같은 때 여럿 401을 받아도 기기는 한 번만 등록한다(D-695-02)
    func testOneRegistration() throws {
        let p = try joined()
        server.answer = { _, path, _, _ in path == "/v1/devices" ? (201, ["token": "t2"]) : (401, ["code": "DEV0002"]) }
        XCTAssertEqual(try p.dana.http.token(refresh: true, stale: "t1"), "t2")
        XCTAssertEqual(try p.dana.http.token(refresh: true, stale: "t1"), "t2")
        XCTAssertEqual(server.calls.filter { $0.path == "/v1/devices" }.count, 2) // 처음 + 다시
    }

    func testMovedPhoneIsWipedAndUploadsLast() throws {
        nonisolated(unsafe) var told: [String?] = []
        var hooks = PhoneHooks()
        hooks.released = { told.append($0) }
        let p = try joined(Phone(server, hooks: hooks))
        try p.dana.write("visit", visit, delete: false)
        var up = false
        server.answer = { _, path, token, _ in
            switch path {
            case "/v1/devices": return (201, ["token": "t2"])
            case "/v1/devices/handover": return up ? (200, ["done": true]) : (503, [:])
            default:
                return token == "t2" ? (200, ["person_id": .null, "device_id": "d2"])
                    : (401, ["code": "DEV0003", "reason": "account", "upload": true, "new_phone": "iPhone 16"])
            }
        }
        XCTAssertTrue(try p.dana.engine.runOnce())
        XCTAssertEqual(told, ["account"])
        XCTAssertEqual(p.dana.wipe.why, ["reason": "account", "new_phone": "iPhone 16"])
        XCTAssertEqual(try p.select("visit").count, 0)
        XCTAssertEqual(try p.dana.store.handoverCount(), 1)
        XCTAssertNil(try p.dana.engine.lost)
        XCTAssertThrowsError(try p.dana.write("visit", visit, delete: false)) // 말없이 버리지 않는다
        // 껐다 켜도 이어서 옛 열쇠로 올린다
        let again = try Phone(server, dir: p.dir, vault: p.vault)
        up = true
        XCTAssertTrue(try again.dana.engine.runOnce())
        let last = server.calls.last { $0.path == "/v1/devices/handover" }
        XCTAssertEqual(last?.token, "t1")
        XCTAssertEqual(last?.body["changes"]?.array?.count, 1)
        XCTAssertEqual(last?.body["done"], true)
        XCTAssertEqual(try again.waiting, 0)
        XCTAssertNil(try p.vault.read(Slot.oldToken))
        try again.dana.wipe.seen()
        XCTAssertNil(again.dana.wipe.why)
        XCTAssertEqual(try? String(contentsOf: Home(p.dir).release, encoding: .utf8), nil)
    }

    func testMovingPhoneOnlyReceives() throws {
        let p = try joined(me: ["person_id": "p1", "device_id": "d1", "moving": true, "move_ask": .null])
        try p.dana.write("visit", visit, delete: false)
        XCTAssertTrue(try p.dana.engine.runOnce(full: true))
        XCTAssertTrue(pushed().isEmpty)
        XCTAssertTrue(server.calls.last!.path.contains("since=0"))
        XCTAssertEqual(p.dana.sync(full: false)["moving"], true)
        try p.dana.moveArm("done")
        XCTAssertFalse(try p.dana.move.moving)
    }

    func testUpdateRequiredFlag() throws {
        let p = try joined()
        server.answer = { _, _, _, _ in (426, [:]) }
        XCTAssertEqual(try p.dana.checkUpdate(), ["updateRequired": true])
        XCTAssertTrue(p.dana.flag.required)
    }

    func testPruneKeepsRecentAndUnsent() throws {
        let p = try joined(pull: [])
        for day in ["2026-01-01", "2026-12-30"] {
            for unsent in [false, true] {
                let id = "\(day)-\(unsent)"
                let r: JSON = ["id": .string(id), "person_id": "p1", "local_date": .string(day), "entered_by": "p1", "entered_via": "self"]
                try p.dana.store.write("no_symptom_day", r)
                if !unsent { try p.dana.store.db.run("DELETE FROM outbox WHERE row_id = ?", [.text(id)]) }
            }
        }
        try p.dana.store.setMeta("pruned_on", nil)
        try p.dana.store.prune(today: LocalDate(2026, 12, 31))
        XCTAssertEqual(
            Set(try p.select("no_symptom_day").compactMap { $0["id"]?.string }),
            ["2026-01-01-true", "2026-12-30-true", "2026-12-30-false"]
        )
    }

    // MARK: 새로 챙기게 된 사람 받기

    /// 처음 받기가 끊기면 다음에 이어서 받는다(앱을 껐다 켜도). 다 받은 뒤에는 다시 받지 않는다
    func testNewcomerPullResumesAfterCut() throws {
        let p = try joined()
        var cut = true
        let more: [String: JSON] = [
            "version": 1, "seq": 1, "created_at": "2026-12-31T01:00:00Z", "updated_at": "2026-12-31T01:00:00Z",
            "updated_by": "p2", "updated_device": "d2"
        ]
        func made(_ table: String, _ row: [String: JSON]) -> JSON {
            ["table": .string(table), "row": .object(more.merging(row) { $1 })]
        }
        func visit(_ id: String) -> JSON { row(id, "병원", ["person_id": "p2"]) }
        let link = made("care_link", ["id": "l1", "guardian_id": "p1", "person_id": "p2", "permission": "manage", "sort_order": 0])
        let kid = made("person", [
            "id": "p2", "display_name": "하늘이", "relation": "self", "phone_kind": "child", "severity_scale": "face",
            "large_text": false, "theme": "light", "motion": "on", "time_zone": "Asia/Seoul", "created_by": "p2"
        ])
        server.answer = { _, path, _, _ in
            if path == "/v1/me" { return (200, ["person_id": "p1", "device_id": "d1"]) }
            if path.contains("person_id=p2") {
                if path.contains("since=0&") { return (200, ["changes": [visit("v1")], "next": 3, "more": true]) }
                return cut ? (503, [:]) : (200, ["changes": [visit("v2")], "next": 9, "more": false])
            }
            return (200, ["changes": path.contains("since=7&") ? [kid, link] : [], "next": 10, "more": false])
        }
        XCTAssertFalse(try p.dana.engine.runOnce())
        XCTAssertEqual(try p.select("visit").count, 1)
        cut = false
        server.calls = []
        let again = try Phone(server, dir: p.dir, vault: p.vault)
        XCTAssertTrue(try again.dana.engine.runOnce())
        XCTAssertEqual(try again.select("visit").count, 2)
        XCTAssertEqual(server.calls.map(\.path).filter { $0.contains("person_id=p2") }.count, 1) // 받은 데부터
        server.calls = []
        XCTAssertTrue(try again.dana.engine.runOnce())
        XCTAssertFalse(server.calls.contains { $0.path.contains("person_id=p2") })
    }
}
