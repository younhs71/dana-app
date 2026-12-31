@testable import DanaKit
import XCTest

/// 안드로이드 DosePlannerTest와 같은 표
final class DosePlannerTests: XCTestCase {
    private let fri = LocalDate(2026, 12, 4)
    private let sat = LocalDate(2026, 12, 5)
    private let since = LocalDate(2026, 12, 1)
    private var morning: DosePlanner.Schedule { .init(id: "s1", bundleId: "b1", slot: "morning", startsOn: since) }
    private var fixed: DosePlanner.Schedule { .init(id: "s2", bundleId: "b2", fixedTime: LocalTime(14, 0), startsOn: since) }

    private func plan(
        _ day: LocalDate, _ s: [DosePlanner.Schedule], life: [String: LocalTime] = [:], busy: [DosePlanner.Busy] = [],
        pauses: [DosePlanner.Pause] = [], times: [DosePlanner.TimePause] = []
    ) -> [DosePlanner.Occurrence] {
        DosePlanner.plan(day, zone: Clock.seoul, schedules: s, lifeTime: life, busy: busy, pauses: pauses, timePauses: times)
    }

    func testSlotFollowsLifeTimeAndFixedStays() {
        let occ = plan(fri, [fixed, morning], life: ["morning": LocalTime(7, 30)])
        XCTAssertEqual(occ.map(\.scheduleId), ["s1", "s2"])
        XCTAssertEqual(occ.map { Clock.iso($0.plannedAt) }, ["2026-12-03T22:30:00Z", "2026-12-04T05:00:00Z"])
        XCTAssertEqual(occ[0].id, Convert.occurrenceId("s1", "2026-12-04"))
    }

    func testBusyForcesQuietOnWeekdaysOnly() {
        let school = DosePlanner.Busy(weekdays: 31, start: LocalTime(9, 0), end: LocalTime(15, 0))
        let onFri = plan(fri, [fixed], busy: [school])[0]
        XCTAssertTrue(onFri.quiet && onFri.quietForced)
        XCTAssertFalse(plan(sat, [fixed], busy: [school])[0].quiet)
    }

    func testOutsideRange() {
        var ended = morning
        ended.endsOn = LocalDate(2026, 12, 3)
        var later = morning
        later.startsOn = sat
        XCTAssertTrue(plan(fri, [ended, later]).isEmpty)
    }

    func testPausedBundle() {
        XCTAssertTrue(plan(fri, [morning], pauses: [.init(bundleId: "b1", startsOn: fri, endsOn: sat)]).isEmpty)
        XCTAssertEqual(plan(fri, [morning], pauses: [.init(bundleId: "other", startsOn: fri, endsOn: sat)]).count, 1)
        let all = DosePlanner.Pause(bundleId: nil, startsOn: fri, endsOn: fri)
        XCTAssertTrue(plan(fri, [morning], pauses: [all]).isEmpty)
        XCTAssertEqual(plan(sat, [morning], pauses: [all]).count, 1)
    }

    func testPausedTimeCellAcrossBundles() {
        var other = morning
        other.id = "s3"
        other.bundleId = "b9"
        var dinner = morning
        dinner.id = "s4"
        dinner.slot = "dinner"
        let list = [morning, other, dinner, fixed]
        func left(_ slot: String?, _ at: LocalTime?, _ to: LocalDate, _ day: LocalDate) -> [String] {
            plan(day, list, times: [.init(slot: slot, fixedTime: at, startsOn: fri, endsOn: to)]).map(\.scheduleId)
        }
        XCTAssertEqual(left("morning", nil, fri, fri), ["s2", "s4"])
        XCTAssertEqual(left("morning", nil, fri, sat).count, 4)
        XCTAssertEqual(left(nil, LocalTime(14, 0), sat, fri), ["s1", "s3", "s4"])
        XCTAssertEqual(left(nil, nil, sat, fri).count, 4)
    }

    func testSpecialRepeat() {
        func runs(_ kind: String, n: Int? = nil, wd: Int? = nil, from: Int? = nil, to: Int? = nil, _ day: LocalDate) -> Bool {
            var s = morning
            (s.repeatKind, s.repeatN, s.repeatWeekdays, s.repeatDayFrom, s.repeatDayTo) = (kind, n, wd, from, to)
            return DosePlanner.runsOn(s, day)
        }
        func dec(_ d: Int) -> LocalDate { LocalDate(2026, 12, d) }
        XCTAssertTrue(runs("every_n_days", n: 2, dec(3)))
        XCTAssertFalse(runs("every_n_days", n: 2, dec(4)))
        XCTAssertTrue(runs("weekdays", wd: 1 | 4, dec(7)))
        XCTAssertFalse(runs("weekdays", wd: 1 | 4, dec(8)))
        XCTAssertTrue(runs("every_n_weeks", n: 2, dec(15)))
        XCTAssertFalse(runs("every_n_weeks", n: 2, dec(8)))
        XCTAssertTrue(runs("cycle_days", from: 10, to: 23, dec(10)))
        XCTAssertFalse(runs("cycle_days", from: 10, to: 23, dec(9)))
        XCTAssertTrue(runs("month_days", from: 10, to: 23, LocalDate(2027, 1, 23)))
        XCTAssertFalse(runs("month_days", from: 10, to: 23, LocalDate(2027, 1, 24)))
        XCTAssertTrue(DosePlanner.dayOff(dec(25)))
        XCTAssertFalse(DosePlanner.dayOff(dec(24)))
    }

    func testSharedScheduleRingsWhileOneBundleIsNotPaused() {
        var shared = morning
        shared.owners = ["b1", "b2"]
        func ring(_ paused: String...) -> [String] {
            plan(fri, [shared], pauses: paused.map { .init(bundleId: $0, startsOn: fri, endsOn: fri) }).map(\.bundleId)
        }
        XCTAssertEqual(ring(), ["b1"])
        XCTAssertEqual(ring("b1"), ["b2"])
        XCTAssertEqual(ring("b2"), ["b1"])
        XCTAssertEqual(ring("b1", "b2"), [])
    }
}
