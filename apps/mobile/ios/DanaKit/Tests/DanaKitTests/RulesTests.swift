@testable import DanaKit
import XCTest

/// 안드로이드 JVM 시험(ConvertTest · SendRulesTest · TokenLossTest · ReleaseRulesTest · MoveRulesTest · KnobsTest · PureLogicTest)과 같은 표
final class RulesTests: XCTestCase {
    func testOccurrenceIdMatchesServer() {
        XCTAssertEqual(
            Convert.occurrenceId("11111111-2222-4333-8444-555555555555", "2026-12-05"),
            "cf413f0c-2155-5a77-bf89-d067c356d88e"
        )
    }

    func testTimestamps() throws {
        let ms = try Clock.millis("2026-12-05T03:30:00Z")
        XCTAssertEqual(ms, 1_796_441_400_000)
        XCTAssertEqual(Clock.iso(ms), "2026-12-05T03:30:00Z")
        XCTAssertEqual(try Convert.toLocal("timestamptz", "2026-12-05T03:30:00Z"), .int(ms))
        XCTAssertEqual(try Convert.toServer("timestamptz", .int(ms)), "2026-12-05T03:30:00Z")
        // 마이크로초 · 다른 시간대 표기 · 밀리초 글
        XCTAssertEqual(try Clock.millis("2026-12-05T03:30:00.123456Z"), ms + 123)
        XCTAssertEqual(try Clock.millis("2026-12-05T12:30:00+09:00"), ms)
        XCTAssertEqual(Clock.iso(ms + 7), "2026-12-05T03:30:00.007Z")
        XCTAssertEqual(Clock.iso(-1), "1969-12-31T23:59:59.999Z")
        XCTAssertThrowsError(try Clock.millis("2026-12-05"))
    }

    func testDates() {
        XCTAssertEqual(LocalDate(2026, 12, 5).weekday, 6) // 토
        XCTAssertEqual(LocalDate(2026, 12, 31).plus(1).description, "2027-01-01")
        XCTAssertEqual(LocalDate(2028, 2, 28).plus(1).description, "2028-02-29")
        XCTAssertNil(LocalDate("2026-02-30"))
        XCTAssertEqual(LocalDate(millis: 1_796_399_999_000, zone: Clock.seoul).description, "2026-12-05")
        // 서머타임: 없는 02:30은 한 시간 뒤로, 두 번 있는 01:30은 앞의 것(java.time과 같다)
        let ny = TimeZone(identifier: "America/New_York")!
        XCTAssertEqual(Clock.iso(LocalDate(2026, 3, 8).millis(at: LocalTime(2, 30), zone: ny)), "2026-03-08T07:30:00Z")
        XCTAssertEqual(Clock.iso(LocalDate(2026, 11, 1).millis(at: LocalTime(1, 30), zone: ny)), "2026-11-01T05:30:00Z")
        XCTAssertEqual(Clock.iso(LocalDate(2026, 3, 8).millis(at: LocalTime(9, 0), zone: ny)), "2026-03-08T13:00:00Z")
    }

    func testBooleansAndNumbers() throws {
        XCTAssertEqual(try Convert.toLocal("boolean", true), .int(1))
        XCTAssertEqual(try Convert.toServer("boolean", .int(0)), false)
        XCTAssertEqual(try Convert.toServer("numeric(6,2)", .real(2.5)), .double(2.5))
        XCTAssertEqual(try Convert.toLocal("time", "08:00"), .text("08:00"))
        XCTAssertThrowsError(try Convert.toLocal("integer", "셋"))
        let json = try JSON.parse(#"{"a":1,"b":true,"c":null,"d":1.5,"e":[0,false]}"#)
        XCTAssertEqual(json, ["a": 1, "b": true, "c": .null, "d": .double(1.5), "e": [0, false]])
        XCTAssertEqual(try JSON.parse(json.text), json)
    }

    func testStatements() {
        let sql = "-- schema-hash: abc\n-- 주석\nCREATE TABLE a (id TEXT);\nCREATE INDEX i ON a (id);\n"
        XCTAssertEqual(Convert.schemaHash(sql), "abc")
        XCTAssertEqual(Convert.statements(sql), ["CREATE TABLE a (id TEXT)", "CREATE INDEX i ON a (id)"])
    }

    func testKeepCopiesWhenOnlyAdds() {
        let want = Convert.statements(
            "CREATE TABLE IF NOT EXISTS visit (\n  id TEXT PRIMARY KEY,\n  hospital TEXT\n);\n"
                + "CREATE TABLE IF NOT EXISTS visit_sheet_record (\n  id TEXT PRIMARY KEY\n);\n"
        )
        func adds(_ visit: String?) -> [String]? {
            let stored = visit.map { ["visit": "CREATE TABLE visit (\n  id TEXT PRIMARY KEY\($0))"] } ?? [:]
            return Convert.additions(stored: stored, statements: want, copies: ["visit", "visit_sheet_record"])
        }
        XCTAssertEqual(adds(",\n  hospital TEXT\n"), [])
        XCTAssertEqual(adds("\n"), ["ALTER TABLE visit ADD COLUMN hospital TEXT"])
        XCTAssertEqual(adds("\n, hospital TEXT"), []) // 칸을 더한 뒤의 만든 글
        XCTAssertNil(adds(",\n  place TEXT\n"))
        XCTAssertNil(adds(nil))
    }

    func testSchemaAdditionsWithIndex() {
        let a = "CREATE TABLE IF NOT EXISTS a (\n  id TEXT PRIMARY KEY\n)"
        let ix = "CREATE INDEX IF NOT EXISTS ix_a ON a (id)"
        let b = "CREATE TABLE IF NOT EXISTS b (id TEXT PRIMARY KEY)"
        let stored = ["a": a.replacingOccurrences(of: "IF NOT EXISTS ", with: ""), "ix_a": "CREATE INDEX ix_a ON a (id)"]
        func adds(_ s: [String]) -> [String]? { Convert.additions(stored: stored, statements: s, copies: ["a", "b"]) }
        XCTAssertEqual(adds([a, ix, b]), [])
        XCTAssertNil(adds([a.replacingOccurrences(of: "KEY", with: "KEY,\n  x TEXT NOT NULL"), ix, b]))
        XCTAssertNil(adds([a, "CREATE INDEX IF NOT EXISTS ix_a ON a (x)", b]))
    }

    // MARK: 보내기

    private let sent = #"{"id":"o1","person_id":"p1","status":"postponed","moved_at":"2026-12-28T09:15:00Z"}"#

    func testSendRules() throws {
        XCTAssertNil(try SendRules.later(sentOp: "upsert", sent: sent, nowOp: "upsert", now: sent))
        let shuffled = #"{"status":"postponed","id":"o1","moved_at":"2026-12-28T09:15:00Z","person_id":"p1"}"#
        XCTAssertNil(try SendRules.later(sentOp: "upsert", sent: sent, nowOp: "upsert", now: shuffled))
        let answered = #"{"id":"o1","person_id":"p1","status":"taken","moved_at":"2026-12-28T09:15:00Z","taken_at":"2026-12-28T09:03:00Z"}"#
        XCTAssertEqual(
            try SendRules.later(sentOp: "upsert", sent: sent, nowOp: "upsert", now: answered),
            ["id": "o1", "person_id": "p1", "status": "taken", "taken_at": "2026-12-28T09:03:00Z"]
        )
        let cleared = #"{"id":"o1","person_id":"p1","status":"postponed","moved_at":null}"#
        XCTAssertEqual(try SendRules.later(sentOp: "upsert", sent: sent, nowOp: "upsert", now: cleared)?["moved_at"], .null)
        XCTAssertNotNil(try SendRules.later(sentOp: "upsert", sent: sent, nowOp: "delete", now: sent))
    }

    // MARK: 토큰 분실 · 풀린 폰 · 옮기기

    func testMarkLost() {
        XCTAssertEqual(TokenLoss.markLost(localMe: "p1", revoked: false, alreadyLost: nil), "p1")
        XCTAssertNil(TokenLoss.markLost(localMe: nil, revoked: false, alreadyLost: nil))
        XCTAssertNil(TokenLoss.markLost(localMe: "p1", revoked: true, alreadyLost: nil))
        XCTAssertEqual(TokenLoss.markLost(localMe: nil, revoked: false, alreadyLost: "p1"), "p1")
        XCTAssertEqual(TokenLoss.markLost(localMe: "p2", revoked: true, alreadyLost: "p1"), "p1")
    }

    func testAfterMe() {
        let table: [(String?, String?, String?, TokenLoss.Action)] = [
            (nil, "p1", "p1", .hold), (nil, "p1", nil, .wipe), (nil, nil, nil, .idle), ("p1", nil, nil, .run),
            ("p1", "p1", nil, .run), ("p1", "p1", "p1", .resume), ("p2", "p1", "p1", .change),
            ("p2", "p1", nil, .change), ("p2", nil, "p1", .change)
        ]
        for (server, local, lost, want) in table {
            XCTAssertEqual(TokenLoss.afterMe(serverMe: server, localMe: local, lostMe: lost), want)
        }
    }

    private func answer(_ reason: String, _ upload: Bool) -> String {
        #"{"code":"DEV0003","reason":"\#(reason)","revoked_at":"2026-12-27T09:30:00Z","new_phone":null,"upload":\#(upload)}"#
    }

    func testReleaseRules() {
        for r in ["transfer", "account"] {
            XCTAssertTrue(ReleaseRules.tooLate(gone: true, reason: r))
            XCTAssertFalse(ReleaseRules.tooLate(gone: false, reason: r))
            XCTAssertTrue(ReleaseRules.mayUpload(answer(r, true)))
            XCTAssertFalse(ReleaseRules.mayUpload(answer(r, false)))
        }
        for r in [nil, "erase", "unknown", "expired"] { XCTAssertFalse(ReleaseRules.tooLate(gone: true, reason: r)) }
        for r in ["erase", "guardian", "idle", "admin"] { XCTAssertFalse(ReleaseRules.mayUpload(answer(r, true))) }
        XCTAssertFalse(ReleaseRules.mayUpload(#"{"code":"DEV0003"}"#))
        XCTAssertFalse(ReleaseRules.mayUpload(""))
        XCTAssertEqual(ReleaseRules.why(answer("account", true)), ["reason": "account", "revoked_at": "2026-12-27T09:30:00Z"])
        XCTAssertEqual(ReleaseRules.why("<html>"), ["reason": "unknown"])
        XCTAssertEqual(ReleaseRules.afterSend(status: nil, last: true), .retry)
        XCTAssertEqual(ReleaseRules.afterSend(status: 503, last: true), .retry)
        XCTAssertEqual(ReleaseRules.afterSend(status: 200, last: false), .more)
        XCTAssertEqual(ReleaseRules.afterSend(status: 200, last: true), .done)
        XCTAssertEqual(ReleaseRules.afterSend(status: 401, last: true), .refused)
    }

    func testArmedOver() {
        let now: Int64 = 1_000_000_000
        XCTAssertFalse(MoveRules.armedOver(armedAt: nil, now: now))
        XCTAssertFalse(MoveRules.armedOver(armedAt: now, now: now))
        XCTAssertFalse(MoveRules.armedOver(armedAt: now - 599_999, now: now))
        XCTAssertTrue(MoveRules.armedOver(armedAt: now - 600_000, now: now))
        XCTAssertTrue(MoveRules.armedOver(armedAt: now + 60_000, now: now))
    }

    // MARK: 길 · 판 · 설정값 · 링크

    func testPathGuard() {
        XCTAssertTrue(PathGuard.allowed("/v1/me"))
        XCTAssertTrue(PathGuard.allowed("/v1/sync/pull?cursor=12&limit=50"))
        for p in [
            "https://evil.example/v1/me", "//evil/v1", "/internal/app/policy", "/v1/../internal", "/v1/%2e%2e/x",
            "/v1//me", "/v2/me", "/v1/me\n"
        ] { XCTAssertFalse(PathGuard.allowed(p), p) }
    }

    func testHeader() { XCTAssertEqual(Bridge.header(native: 7, web: 3), "n7.w3.b\(Bridge.LEVEL).ios") }

    func testKnobs() {
        XCTAssertEqual(Knobs.parse(nil), Knobs())
        XCTAssertEqual(Knobs.parse("망가진 글"), Knobs())
        XCTAssertEqual(Knobs.parse(#"{"later_minutes":"10분","phone_keep_days":1,"handover_retry_days":0}"#), Knobs())
        let k = Knobs.parse(#"{"later_minutes":5,"phone_keep_days":120,"handover_retry_days":3}"#)
        XCTAssertEqual([k.laterMinutes, k.phoneKeepDays, k.handoverRetryDays], [5, 120, 3])
    }

    func testDeepLink() {
        let t = "abcdefghijklmnop_-12"
        XCTAssertEqual(DeepLink.token(URL(string: "https://dana.yoonmaru.com/i/\(t)")!), t)
        XCTAssertEqual(DeepLink.token(URL(string: "dana://i/\(t)")!), t)
        for bad in ["dana://x/\(t)", "dana://i/short", "dana://i/\(t)/more", "http://dana.yoonmaru.com/i/\(t)", "https://evil.example/i/\(t)", "https://dana.yoonmaru.com/i/short"] {
            XCTAssertNil(DeepLink.token(URL(string: bad)!))
        }
    }
}
