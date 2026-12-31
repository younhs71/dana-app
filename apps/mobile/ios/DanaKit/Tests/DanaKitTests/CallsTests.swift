@testable import DanaKit
import XCTest

/// 화면이 다리로 부르는 말(이름 · 모양)
final class CallsTests: XCTestCase {
    private func call(_ c: Calls, _ name: String, _ args: JSON = [:]) throws -> JSON {
        let done = expectation(description: name)
        nonisolated(unsafe) var got: Result<JSON, Error>?
        c.handle(name, args) {
            got = $0
            done.fulfill()
        }
        wait(for: [done], timeout: 5)
        return try got!.get()
    }

    private func phone() throws -> (Phone, Calls) {
        let server = FakeServer()
        server.answer = { _, path, _, _ in
            path == "/v1/devices" ? (201, ["token": "t1"]) : (503, [:])
        }
        let p = try Phone(server)
        try p.dana.store.setMeta(Store.Meta.me, "00000000-0000-4000-8000-000000000001")
        return (p, Calls { p.dana })
    }

    func testWriteThenRead() throws {
        let (_, c) = try phone()
        let row: JSON = [
            "person_id": "00000000-0000-4000-8000-000000000001", "name": "무릎", "visible": true, "sort_order": 1, "important": false
        ]
        let id = try call(c, "dbWrite", ["table": "symptom_place", "row": row])["id"]!
        let rows = try call(c, "dbSelect", ["table": "symptom_place", "where": ["id": id]])["rows"]!.array!
        XCTAssertEqual(rows.map { $0["name"] }, ["무릎"])
        XCTAssertThrowsError(try call(c, "dbSelect", ["table": "sqlite_master"]))
        XCTAssertThrowsError(try call(c, "dbWrite", ["table": "symptom_place"]))
    }

    func testSmallAnswers() throws {
        let (_, c) = try phone()
        XCTAssertEqual(try call(c, "localGet", ["key": "seen_news"]), ["value": .null])
        XCTAssertEqual(try call(c, "localSet", ["key": "seen_news", "value": "3"]), ["ok": true])
        XCTAssertEqual(try call(c, "localGet", ["key": "seen_news"]), ["value": "3"])
        XCTAssertEqual(try call(c, "localGet", ["key": "capture_block"]), ["value": "0"])
        XCTAssertThrowsError(try call(c, "localGet", ["key": "me"]))
        XCTAssertEqual(try call(c, "getToken", ["refresh": false]), ["token": "t1"])
        XCTAssertEqual(try call(c, "released"), ["why": .null])
        XCTAssertEqual(try call(c, "updateState"), ["required": false])
        XCTAssertEqual(try call(c, "doses"), ["doses": []])
        XCTAssertEqual(try call(c, "syncNow")["ok"], false)
        XCTAssertThrowsError(try call(c, "없는말"))
    }

    /// 알람을 걸 수 없는 폰: 다음 약의 때는 알려 주되 '걸렸다'고는 하지 않는다
    func testNextAlarmWithoutRings() throws {
        let (p, c) = try phone()
        XCTAssertEqual(try call(c, "nextAlarm"), ["at": .null, "scheduled": false])
        let me: JSON = "00000000-0000-4000-8000-000000000001"
        let today = LocalDate(millis: Clock.now(), zone: Clock.seoul)
        try p.dana.write("med_bundle", ["id": "b1", "person_id": me, "kind": "bundle", "name": "아침 약", "from_photo": false, "status": "active"], delete: false)
        try p.dana.write("dose_schedule", [
            "id": "s1", "person_id": me, "bundle_id": "b1", "slot": "morning", "starts_date": .string(today.description), "alert_mode": "sound",
            "meal": "any", "repeat_kind": "daily"
        ], delete: false)
        let next = try call(c, "moveArm", ["step": "arm"])
        XCTAssertEqual(next["scheduled"], false)
        XCTAssertGreaterThan(try Clock.millis(next["at"]!.string!), Clock.now())
    }

    /// 폰 DB를 못 열었으면(잠긴 폰) 그 말만 실패하고, 다음에 다시 연다
    func testOpensAgainAfterFailure() throws {
        let (p, _) = try phone()
        nonisolated(unsafe) var locked = true
        let c = Calls { if locked { throw DanaError("잠김") } else { return p.dana } }
        XCTAssertThrowsError(try call(c, "doses"))
        locked = false
        XCTAssertEqual(try call(c, "doses"), ["doses": []])
    }

    /// IOS-PSH-01: 받기가 끝난 뒤 푸시 토큰을 한 번만 알린다
    func testPushTokenGoesOnce() throws {
        let me = "00000000-0000-4000-8000-000000000001"
        let server = FakeServer()
        server.answer = { _, path, _, _ in
            switch path {
            case "/v1/devices": (201, ["token": "t1"])
            case "/v1/devices/push": (204, [:])
            case "/v1/me": (200, ["person_id": .string(me), "device_id": "d1"])
            default: (200, ["changes": [], "next": 1, "more": false])
            }
        }
        let p = try Phone(server)
        try p.dana.store.setMeta(Store.Meta.me, me)
        XCTAssertTrue(p.dana.exchange())
        let sent = { server.calls.filter { $0.path == "/v1/devices/push" }.map(\.body) }
        XCTAssertEqual(sent(), [])
        p.dana.pushToken = "ab12"
        XCTAssertTrue(p.dana.exchange())
        XCTAssertTrue(p.dana.exchange())
        XCTAssertEqual(sent(), [["token": "apns:ab12"]])
        p.dana.pushToken = "cd34"
        XCTAssertTrue(p.dana.exchange())
        XCTAssertEqual(sent().count, 2)
    }
}
