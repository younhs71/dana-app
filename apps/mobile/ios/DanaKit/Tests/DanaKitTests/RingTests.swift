@testable import DanaKit
import XCTest

/// 약 알람 규칙과 다시 걸기. 규칙 표는 안드로이드 AlarmRulesTest · CareRulesTest와 같은 값
final class RingTests: XCTestCase {
    private let min: Int64 = 60_000
    private let base = try! Clock.millis("2026-12-07T00:00:00Z")

    private func dose(_ id: String, _ at: Int64, slot: String? = "morning", moved: Int64? = nil, quiet: Bool = false) -> RingRules.Dose {
        .init(id: id, slot: slot, planned: base + at * min, postponed: moved.map { base + $0 * min }, quiet: quiet)
    }

    private func minutes(_ all: [Int64]) -> [Int64] { all.map { ($0 - base) / min } }

    // MARK: 규칙

    func testStatuses() {
        for s in [nil, "postponed"] { XCTAssertTrue(RingRules.isOpen(s) && RingRules.buttonMayAnswer(s)) }
        for s in ["taken", "not_taken", "no_record"] { XCTAssertFalse(RingRules.isOpen(s) || RingRules.buttonMayAnswer(s)) }
    }

    func testMainAndOnceMore() {
        let p = RingRules.plan([dose("a", 0)], .init())
        XCTAssertEqual(minutes(p.alarms.map(\.at)), [0, 15])
        XCTAssertEqual(p.alarms.map(\.title), ["아침 약 시간이에요", "아침 약 시간이에요"])
        XCTAssertEqual(p.alarms.map(\.doses), [["a"], ["a"]])
        // 알람 자리에는 소리 없는 알림 하나가 남는다('한 번 더'에는 또 남기지 않는다)
        XCTAssertEqual(minutes(p.notes.map(\.at)), [0])
        XCTAssertNil(p.notes[0].sound)
        XCTAssertEqual(p.notes[0].doses, ["a"])
        XCTAssertEqual(RingRules.plan([dose("a", 0)], .init(again: false)).alarms.count, 1)
    }

    /// 정각을 끄면 미리 알림 시각이 본 알람. 미룬 회차는 미룬 시각 그대로, 미리 · 한 번 더 없음
    func testPreAndPostponed() {
        let off = RingRules.plan([dose("a", 60)], .init(pre: true, onTime: false))
        XCTAssertEqual(minutes(off.alarms.map(\.at)), [50, 75])
        XCTAssertFalse(off.notes.contains { $0.id.hasPrefix("pre.") })
        let on = RingRules.plan([dose("a", 60)], .init(pre: true, preMin: 30))
        XCTAssertEqual(on.notes.filter { $0.id.hasPrefix("pre.") }.map(\.title), ["30분 뒤 아침 약 시간이에요"])
        XCTAssertEqual(minutes(on.notes.map(\.at)), [30, 60])
        let moved = RingRules.plan([dose("a", 0, moved: 10)], .init(pre: true, onTime: false))
        XCTAssertEqual(minutes(moved.alarms.map(\.at)), [10])
    }

    /// 같은 시각은 하나로 울리고 한 번에 적는다. 다른 시각이 겹치면 한 번에 적지 않는다
    func testSameTimeRingsOnce() {
        let same = RingRules.plan([dose("a", 0), dose("b", 0)], .init())
        XCTAssertEqual(same.alarms.map(\.doses), [["a", "b"], ["a", "b"]])
        XCTAssertEqual(same.main["a"], same.main["b"])
        let mixed = RingRules.plan([dose("a", 0), dose("b", 15, slot: "lunch")], .init())
        XCTAssertEqual(minutes(mixed.alarms.map(\.at)), [0, 15, 30])
        XCTAssertEqual(mixed.alarms[1].title, "약 시간이에요")
        XCTAssertEqual(mixed.alarms[1].doses, [])
        XCTAssertNotNil(mixed.main["b"])
    }

    func testQuietAndNoticeMode() {
        let quiet = RingRules.plan([dose("a", 0, quiet: true), dose("b", 0)], .init())
        XCTAssertEqual(quiet.alarms.map(\.doses), [["b"], ["b"]])
        XCTAssertEqual(quiet.notes.filter { $0.doses == ["a"] }.map(\.sound), [nil, nil])
        let notice = RingRules.plan([dose("a", 0)], .init(alarm: false, sound: .bell))
        XCTAssertTrue(notice.alarms.isEmpty)
        XCTAssertEqual(notice.notes.map(\.sound), [.bell, .bell])
    }

    /// 내용이 같으면 번호가 같고, 하나라도 다르면 다르다
    func testNumbersFollowContent() {
        let a = RingRules.plan([dose("a", 0)], .init()).alarms
        XCTAssertEqual(a, RingRules.plan([dose("a", 0)], .init()).alarms)
        XCTAssertNotEqual(a[0].id, RingRules.plan([dose("a", 0)], .init(sound: .soft)).alarms[0].id)
        XCTAssertNotEqual(a[0].id, a[1].id)
    }

    // MARK: 진료 · 약 끝나기 전

    func testCare() {
        let today = LocalDate(2026, 12, 7)
        func ms(_ day: LocalDate, _ h: Int, _ m: Int = 0) -> Int64 { day.millis(at: LocalTime(h, m), zone: Clock.seoul) }
        func plan(_ v: [CareRules.Visit], _ e: [CareRules.Ending], _ knobs: String? = nil) -> [CareRules.Note] {
            CareRules.plan(v, e, zone: Clock.seoul, now: ms(today, 9, 30), knobs: Knobs.parse(knobs))
        }
        let week = plan([.init(id: "v1", startsAt: ms(today.plus(7), 10, 30), remind: [])], [])
        XCTAssertEqual(week.map(\.key), ["visit:v1:week", "visit:v1:day"])
        XCTAssertEqual(week.map(\.at), [ms(today, 20), ms(today.plus(6), 20)])
        XCTAssertEqual(week[1].title, "내일 진료가 있어요")
        XCTAssertEqual(plan([
            .init(id: "v2", startsAt: ms(today.plus(2), 7, 30), remind: ["morning"]),
            .init(id: "v3", startsAt: ms(today.plus(2), 11), remind: ["morning"])
        ], []).map(\.key), ["visit:v3:am"])
        XCTAssertEqual(plan([], [.init(bundleId: "b1", endsOn: today.plus(1))]).map(\.key), ["end:b1:\(today.plus(1)):0"])
        XCTAssertEqual(plan([.init(id: "v4", startsAt: ms(today.plus(30), 10), remind: ["day"])], []), [])
        let set = plan(
            [.init(id: "v5", startsAt: ms(today.plus(1), 10), remind: ["day"])], [.init(bundleId: "b2", endsOn: today.plus(6))],
            #"{"evening_hour": 19, "med_end_days_before": 5}"#
        )
        XCTAssertEqual(set[0].at, ms(today, 19))
        XCTAssertEqual(set[1].title, "약이 5일 뒤 떨어져요")
    }

    func testKnobs() {
        let k = Knobs.parse(#"{"pre_mins_choices":[20,5],"again_mins_choices":[15,15],"evening_hour":23}"#)
        XCTAssertEqual([k.preMins, k.againMins, [k.eveningHour]], [[5, 20], [15, 30, 60], [20]])
        XCTAssertEqual(Knobs.pick(nil, [5, 10, 15, 30], 10), 10)
        XCTAssertEqual(Knobs.pick(20, [15, 30, 60], 15), 15)
        XCTAssertEqual(Knobs.pick(45, [30, 60], 15), 30)
    }

    // MARK: 폰 기록 → 걸기

    private let me: JSON = "00000000-0000-4000-8000-000000000001"

    /// 하늘이의 폰: 매일 [slots] 약 하나씩. 등록은 며칠 전
    private func phone(_ port: MemoryRings, slots: [String] = ["morning"]) throws -> Phone {
        let server = FakeServer()
        server.answer = { _, _, _, _ in (503, [:]) }
        let p = try Phone(server, rings: port)
        let store = p.dana.store
        try store.setMeta(Store.Meta.me, me.string)
        try store.setMeta(Store.Meta.device, "d1")
        let since = JSON.string(LocalDate(millis: Clock.now(), zone: Clock.seoul).plus(-5).description)
        try p.dana.write("med_bundle", ["id": "b1", "person_id": me, "kind": "bundle", "name": "묶음", "from_photo": false, "status": "active"], delete: false)
        for s in slots {
            try p.dana.write("dose_schedule", [
                "id": .string("s-\(s)"), "person_id": me, "bundle_id": "b1", "slot": .string(s), "starts_date": since,
                "alert_mode": "sound", "meal": "any", "repeat_kind": "daily"
            ], delete: false)
        }
        try store.db.run("UPDATE dose_schedule SET created_at = ?", [.int(Clock.now() - 5 * Clock.dayMs)])
        p.dana.rings.now()
        return p
    }

    private func next(_ p: Phone) throws -> String { try XCTUnwrap(p.dana.doses.nextPlanned(now: Clock.now())).id }

    func testArmsAWeekAndOnlyTouchesWhatChanged() throws {
        let port = MemoryRings()
        let p = try phone(port, slots: ["morning", "dinner"])
        XCTAssertGreaterThanOrEqual(port.armed.count, 14 * 2)
        XCTAssertTrue(port.armed.values.allSatisfy { $0.at > Clock.now() })
        XCTAssertEqual(try p.dana.nextAlarm()["scheduled"], true)
        port.clearLog()
        p.dana.rings.now()
        XCTAssertEqual(port.log, [], "바뀐 것이 없으면 아무것도 다시 걸지 않는다")
        let id = try next(p)
        try p.dana.answerRing([id], "taken")
        XCTAssertEqual(port.log, ["drop", "drop"], "본 알람과 한 번 더만 거둔다")
        XCTAssertFalse(port.armed.values.contains { $0.doses.contains(id) })
        XCTAssertFalse(port.posted.values.contains { $0.doses.contains(id) })
        XCTAssertEqual(try p.select("dose_occurrence", ["id": .string(id)])[0]["status"], "taken")
        // 이미 답한 회차는 늦게 누른 단추가 바꾸지 않는다
        try p.dana.answerRing([id], "later")
        XCTAssertEqual(try p.select("dose_occurrence", ["id": .string(id)])[0]["status"], "taken")
    }

    func testLaterMovesTheRing() throws {
        let port = MemoryRings()
        let p = try phone(port)
        let id = try next(p)
        try p.dana.answerRing([id], "later")
        let mine = port.armed.values.filter { $0.doses == [id] }
        XCTAssertEqual(mine.count, 1)
        XCTAssertLessThanOrEqual(abs(try XCTUnwrap(mine.first).at - Clock.now() - 10 * min), min)
    }

    /// 울리는 중(때는 지났고 답은 없음)인 알람은 다시 걸기가 끄지 않고, 답하면 멈춘다
    func testRingingAlarmStaysUntilAnswered() throws {
        let port = MemoryRings()
        let p = try phone(port)
        let yesterday = LocalDate(millis: Clock.now(), zone: Clock.seoul).plus(-1)
        let id = try p.dana.doses.plan(try XCTUnwrap(me.string), yesterday)[0].id
        let plan = try p.dana.doses.rings(try XCTUnwrap(me.string), now: Clock.now(), canAlarm: true)
        let ringing = try XCTUnwrap(plan.alarms.first { $0.doses == [id] })
        try port.arm(ringing)
        p.dana.rings.now()
        XCTAssertNotNil(port.armed[ringing.id])
        try p.dana.answerRing([id], "taken")
        XCTAssertNil(port.armed[ringing.id])
    }

    func testMovingPhoneIsSilentUntilArmed() throws {
        let port = MemoryRings()
        let p = try phone(port)
        try p.dana.store.setMeta("moving", "1")
        p.dana.rings.now()
        XCTAssertTrue(port.armed.isEmpty && port.posted.isEmpty)
        try p.dana.moveArm("arm")
        XCTAssertEqual(try p.dana.nextAlarm()["scheduled"], true)
        try p.dana.store.setMeta(Store.Meta.me, nil)
        p.dana.rings.now()
        XCTAssertTrue(port.armed.isEmpty && port.posted.isEmpty, "이 폰의 사람이 없으면 모두 거둔다")
    }

    /// 알람 허락이 없거나 '보통 알림으로'면 소리 있는 알림. 허락이 하나도 없으면 '걸렸다'고 하지 않는다
    func testFallsBackToNotices() throws {
        let port = MemoryRings(alarm: false)
        let p = try phone(port)
        XCTAssertTrue(port.armed.isEmpty)
        XCTAssertTrue(port.posted.values.contains { $0.id.hasPrefix("dose.") && $0.sound == .basic })
        XCTAssertEqual(p.dana.rings.status(), ["notifications": true, "exactAlarm": false])
        XCTAssertEqual(try p.dana.nextAlarm()["scheduled"], true)
        port.can = (true, true)
        p.dana.rings.now()
        XCTAssertFalse(port.armed.isEmpty)
        try p.dana.setLocal("ring", "n")
        p.dana.rings.now()
        XCTAssertTrue(port.armed.isEmpty)
        XCTAssertEqual(p.dana.rings.status()["exactAlarm"], true)
        port.can = (false, false)
        XCTAssertEqual(try p.dana.nextAlarm()["scheduled"], false)
    }

    func testLimitsAndFailures() throws {
        let port = MemoryRings()
        port.limit = 3
        let p = try phone(port, slots: ["before_breakfast", "morning", "lunch", "dinner", "bedtime"])
        XCTAssertEqual(port.armed.count, 3)
        let plan = try p.dana.doses.rings(try XCTUnwrap(me.string), now: Clock.now(), canAlarm: true)
        let near = plan.alarms.filter { $0.at > Clock.now() }.sorted { $0.at < $1.at }.prefix(3)
        XCTAssertEqual(Set(near.map(\.id)), Set(port.armed.keys), "가까운 것부터")
        // 먼 것이 자리를 다 차지하고 있어도 가까운 약이 울린다
        for id in port.armed.keys { try port.drop(id) }
        for far in plan.alarms.sorted(by: { $0.at < $1.at }).suffix(3) { try port.arm(far) }
        p.dana.rings.now()
        XCTAssertEqual(Set(near.map(\.id)), Set(port.armed.keys), "먼 것과 자리를 바꾼다")
        XCTAssertLessThanOrEqual(port.posted.count, 64)
        // 새것을 못 걸어도 걸려 있던 다른 약은 그대로다
        port.limit = .max
        p.dana.rings.now()
        let before = port.armed.count
        port.failing = true
        try p.dana.answerRing([try next(p)], "later")
        XCTAssertEqual(port.armed.count, before - 2)
    }

    /// 오늘 약과 몸 기록을 다 적으면 오늘 밤 정리는 빠지고, 내일부터는 남는다
    func testNightSkipsWrittenDay() throws {
        let port = MemoryRings()
        let p = try phone(port)
        let day = LocalDate(millis: Clock.now(), zone: Clock.seoul)
        func nights() -> Set<LocalDate> {
            p.dana.rings.now()
            return Set(port.posted.values.filter { $0.open == "night" }.map { LocalDate(millis: $0.at, zone: Clock.seoul) })
        }
        XCTAssertTrue(nights().isSuperset(of: (1...6).map(day.plus)))
        for o in try p.dana.doses.plan(try XCTUnwrap(me.string), day) {
            try p.dana.doses.answer(o.id, "taken", takenAt: nil, minutes: nil, person: nil)
        }
        try p.dana.write("no_symptom_day", ["person_id": me, "local_date": .string(day.description), "entered_by": me, "entered_via": "self"], delete: false)
        XCTAssertFalse(nights().contains(day))
        XCTAssertTrue(nights().contains(day.plus(1)))
    }

    /// 명세 v4.133: 보호자 폰은 챙기는 사람의 기록으로, 보기만 하는 보호자 · 가족이 없어진 보호자 폰은 울리지 않는다
    func testNightSubject() throws {
        typealias S = NightRules.Subject
        XCTAssertEqual(NightRules.subject("me", child: false, cared: [], wasGuardian: false), S(person: "me", guardian: false))
        XCTAssertEqual(
            NightRules.subject("me", child: false, cared: [("a", false), ("b", true)], wasGuardian: false),
            S(person: "b", guardian: true)
        )
        XCTAssertNil(NightRules.subject("me", child: false, cared: [("a", false)], wasGuardian: false))
        XCTAssertNil(NightRules.subject("me", child: false, cared: [], wasGuardian: true))
        XCTAssertNil(NightRules.subject("me", child: true, cared: [("a", true)], wasGuardian: false))
        XCTAssertTrue(NightRules.missing(nil, at: 5, beforeMade: false, now: 5))
        XCTAssertTrue(NightRules.missing("no_record", at: 5, beforeMade: true, now: 9))
        XCTAssertFalse(NightRules.missing(nil, at: 10, beforeMade: false, now: 9))
        XCTAssertFalse(NightRules.missing(nil, at: 5, beforeMade: true, now: 9))
        XCTAssertEqual(NightRules.title("하늘이"), "하늘이 오늘 정리할 시간이에요")
        XCTAssertEqual(NightRules.title(nil), "오늘 정리할 시간이에요")

        let port = MemoryRings()
        let p = try phone(port, slots: [])
        func nights() -> Int {
            p.dana.rings.now()
            return port.posted.values.filter { $0.open == "night" }.count
        }
        XCTAssertGreaterThanOrEqual(nights(), 6)
        func link(_ permission: String, gone: Bool = false) throws {
            try p.dana.store.db.run("DELETE FROM care_link")
            if gone { return }
            try p.dana.store.db.run(
                "INSERT INTO care_link (id, person_id, guardian_id, permission, \(try others("care_link"))) "
                    + "VALUES ('l', 'p2', '\(try XCTUnwrap(me.string))', '\(permission)', \(try others("care_link", "0")))"
            )
        }
        func others(_ table: String, _ value: String? = nil) throws -> String {
            try p.dana.store.db.query("SELECT name FROM pragma_table_info('\(table)') WHERE \"notnull\" = 1").compactMap { $0[0].text }
                .filter { !["id", "person_id", "guardian_id", "permission"].contains($0) }.map { value ?? $0 }.joined(separator: ", ")
        }
        try link("manage")
        XCTAssertGreaterThanOrEqual(nights(), 6)
        try link("view")
        XCTAssertEqual(nights(), 0)
        try link("view", gone: true)
        XCTAssertEqual(nights(), 0, "챙기던 가족이 없어진 보호자 폰")
    }

    /// 답한 약의 떠 있는 알림만 거두고, 다른 알림은 둔다
    func testShownNotesOfAnsweredDosesGoAway() throws {
        let port = MemoryRings()
        let p = try phone(port)
        port.shown = ["dose.옛것", "pre.옛것", "care.진료", "서버 알림"]
        p.dana.rings.now()
        XCTAssertEqual(port.shown, ["care.진료", "서버 알림"])
    }
}
