@testable import DanaKit
import XCTest

/// 진짜 서버(시험용 SQLite)와 주고받기. DANA_TEST_SERVER=http://127.0.0.1:8123 swift test --filter LiveServerTests
final class LiveServerTests: XCTestCase {
    private func server() throws -> LiveServer {
        guard let base = ProcessInfo.processInfo.environment["DANA_TEST_SERVER"] else { throw XCTSkip("시험 서버 없음") }
        return LiveServer(base)
    }

    private func today() -> String { LocalDate(millis: Clock.now(), zone: Clock.seoul).description }

    private func join(_ p: Phone, _ s: LiveServer) throws -> String {
        let r = try s.send(
            "POST", "/v1/me/person",
            headers: ["Authorization": "Bearer \(try p.dana.http.token())", "Content-Type": "application/json", "X-Dana-App": "n1.w0.b5.ios"],
            body: Data(#"{"display_name":"하늘이"}"#.utf8), limit: 100_000
        )
        XCTAssertEqual(r.status, 201, r.text)
        return try JSON.parse(r.body)["person_id"]!.string!
    }

    /// 가입 → 약 넣기 → 먹었어요 → 껐다 켜기 → 다른 폰 DB로 처음부터 받아도 같은 기록
    func testJoinAddMedicineAnswerAndRestore() throws {
        let s = try server()
        let p = try Phone(s)
        XCTAssertTrue(try p.dana.engine.runOnce()) // 아직 사람이 없는 새 폰
        let me = try join(p, s)
        XCTAssertEqual(p.dana.sync(full: false)["me"], .string(me))
        XCTAssertEqual(try p.select("person")[0]["display_name"], "하늘이")

        // 동의 전에 적은 약은 폰에 남고, 동의하면 올라간다
        let ids = (0..<4).map { _ in Convert.newId() }
        let who = JSON.string(me)
        let write = { (t: String, r: [String: JSON]) in _ = try p.dana.write(t, .object(r.merging(["person_id": who]) { a, _ in a }), delete: false) }
        try write("med_bundle", ["id": .string(ids[0]), "kind": "bundle", "name": "아침 약", "from_photo": false, "status": "active"])
        try write("medication", ["id": .string(ids[1]), "bundle_id": .string(ids[0]), "name": "A약", "source": "manual", "amount": .double(1.5), "unit": "정", "is_prn": false, "remind_before_end": true])
        try write("dose_schedule", [
            "id": .string(ids[2]), "bundle_id": .string(ids[0]), "slot": "morning", "starts_date": .string(today()), "alert_mode": "sound",
            "meal": "any", "repeat_kind": "daily"
        ])
        try write("schedule_item", [
            "id": .string(ids[3]), "schedule_id": .string(ids[2]), "medication_id": .string(ids[1])
        ])
        XCTAssertEqual(p.dana.sync(full: false)["held"], 4)
        for kind in ["share", "sensitive", "overseas"] {
            try write("consent", [
                "given_by": who, "kind": .string(kind), "granted": true, "method": "screen_check", "text_version": "v1",
                "at": .string(Clock.iso(Clock.now()))
            ])
        }
        let synced = p.dana.sync(full: false)
        XCTAssertEqual(synced["ok"], true)
        XCTAssertEqual(synced["held"], 0)
        XCTAssertEqual(try p.waiting, 0)

        let dose = try p.dana.doses.list(person: nil, date: nil)["doses"]!.array!
        XCTAssertEqual(dose.count, 1)
        XCTAssertNil(dose[0]["status"])
        let id = dose[0]["id"]!.string!
        XCTAssertEqual(id, Convert.occurrenceId(ids[2], today()))
        try p.dana.doses.answer(id, "later", takenAt: nil, minutes: nil, person: nil)
        XCTAssertNotNil(try p.dana.doses.list(person: nil, date: nil)["doses"]!.array![0]["movedAt"])
        try p.dana.doses.answer(id, "taken", takenAt: nil, minutes: nil, person: nil)
        try write("symptom_place", ["name": "무릎", "visible": true, "sort_order": 1, "important": false])
        XCTAssertEqual(p.dana.sync(full: false)["ok"], true)
        XCTAssertEqual(try p.waiting, 0)
        XCTAssertNil(try p.dana.store.meta("sync_rejected").flatMap { $0 == "4" ? nil : $0 }) // 거절은 동의 전 4줄뿐

        // 껐다 켜도 그대로
        let again = try Phone(s, dir: p.dir, vault: p.vault)
        XCTAssertEqual(try again.dana.doses.list(person: nil, date: nil)["doses"]!.array![0]["status"], "taken")

        // 서버에 간 것만으로 새 폰 DB를 채운다(같은 토큰)
        let vault = MemoryVault()
        let fresh = try Phone(s, vault: vault)
        try vault.write(Slot.token, p.vault.read(Slot.token)!)
        XCTAssertTrue(try fresh.dana.engine.runOnce())
        for t in ["person", "consent", "med_bundle", "medication", "dose_schedule", "schedule_item", "dose_occurrence", "symptom_place"] {
            func key(_ rows: [JSON]) -> [String] {
                rows.map { r in
                    var o = r.object!
                    for k in ["version", "seq", "created_at", "updated_at"] { o[k] = nil }
                    return JSON.object(o).text
                }.sorted()
            }
            XCTAssertEqual(key(try fresh.select(t)), key(try p.select(t)), t)
            XCTAssertFalse(try fresh.select(t).isEmpty, t)
        }
        XCTAssertEqual(try fresh.dana.doses.list(person: nil, date: nil)["doses"]!.array![0]["status"], "taken")
    }

    func testVersionCheck() throws {
        let p = try Phone(try server())
        let v = try p.dana.checkUpdate()
        XCTAssertEqual(v["updateNative"], false)
        XCTAssertEqual(v["native"], 1)
        XCTAssertNotNil(try p.dana.store.meta("knobs"))
    }
}
