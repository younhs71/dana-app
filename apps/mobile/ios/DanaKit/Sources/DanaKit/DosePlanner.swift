import Foundation

/// 그날 먹을 회차를 일정에서 계산한다(dose/DosePlanner.kt · 서버 plan.py · 화면 planner.ts와 같은 규칙).
/// - 생활 시간 칸(slot)에 걸린 일정은 그 사람의 생활 시간을 따라간다(R6). 직접 시각은 그대로.
/// - 일하는/학교 시간에 걸린 회차는 고른 방식과 상관없이 조용한 알림(R7).
public enum DosePlanner {
    public struct Schedule {
        public var id: String
        public var bundleId: String
        public var slot: String?
        public var fixedTime: LocalTime?
        public var alertMode = "sound"
        public var startsOn: LocalDate
        public var endsOn: LocalDate?
        public var repeatKind = "daily"
        public var repeatN: Int?
        public var repeatWeekdays: Int?
        public var repeatDayFrom: Int?
        public var repeatDayTo: Int?
        /// 그날 든 약들의 묶음(먹는 중인 것만). 비면 일정의 묶음
        public var owners: [String] = []

        /// 쉬지 않는 약의 묶음. 일정의 묶음이 남아 있으면 그것
        func askBundle(_ pauses: [Pause], _ date: LocalDate) -> String? {
            let ask = (owners.isEmpty ? [bundleId] : owners).filter { o in
                !pauses.contains { ($0.bundleId == nil || $0.bundleId == o) && $0.startsOn <= date && date <= $0.endsOn }
            }
            return ask.contains(bundleId) ? bundleId : ask.first
        }
    }

    /// 알림 쉬기(M10): bundleId가 없으면 모든 약
    public struct Pause {
        var bundleId: String?
        var startsOn: LocalDate
        var endsOn: LocalDate
    }

    /// 시간 묶음 쉬기(M10 '아침 묶음'). 둘 다 빈 줄은 아무것도 쉬지 않는다(알람이 울리는 쪽)
    public struct TimePause {
        var slot: String?
        var fixedTime: LocalTime?
        var startsOn: LocalDate
        var endsOn: LocalDate

        func covers(_ s: Schedule, _ date: LocalDate) -> Bool {
            if date < startsOn || date > endsOn { return false }
            if let at = s.slot { return slot == at }
            return slot == nil && fixedTime != nil && fixedTime == s.fixedTime
        }
    }

    /// weekdays: 월=1 … 일=64 비트
    public struct Busy {
        var weekdays: Int
        var start: LocalTime
        var end: LocalTime

        func covers(_ date: LocalDate, _ at: LocalTime) -> Bool {
            weekdays & (1 << (date.weekday - 1)) != 0 && start <= at && at < end
        }
    }

    public struct Occurrence: Equatable {
        public let id: String
        public let scheduleId: String
        public let bundleId: String
        public let localDate: LocalDate
        public let plannedAt: Int64
        public let slot: String?
        public let quiet: Bool
        public let quietForced: Bool
    }

    static let defaultLifeTime: [String: LocalTime] = [
        "before_breakfast": LocalTime(7, 30), "morning": LocalTime(8, 0), "lunch": LocalTime(12, 30),
        "dinner": LocalTime(19, 0), "bedtime": LocalTime(22, 0)
    ]

    public static func plan(
        _ date: LocalDate, zone: TimeZone, schedules: [Schedule], lifeTime: [String: LocalTime] = [:],
        busy: [Busy] = [], pauses: [Pause] = [], timePauses: [TimePause] = []
    ) -> [Occurrence] {
        schedules.compactMap { s -> Occurrence? in
            guard s.startsOn <= date, s.endsOn.map({ date <= $0 }) ?? true, let ask = s.askBundle(pauses, date),
                  runsOn(s, date), !timePauses.contains(where: { $0.covers(s, date) }),
                  let at = s.fixedTime ?? s.slot.flatMap({ lifeTime[$0] ?? defaultLifeTime[$0] }) else { return nil }
            let forced = busy.contains { $0.covers(date, at) }
            return Occurrence(
                id: Convert.occurrenceId(s.id, date.description), scheduleId: s.id, bundleId: ask, localDate: date,
                plannedAt: date.millis(at: at, zone: zone), slot: s.slot, quiet: forced || s.alertMode == "quiet",
                quietForced: forced && s.alertMode != "quiet"
            )
        }
        // 같은 시각이면 읽은 차례대로(sort는 차례를 약속하지 않는다)
        .enumerated().sorted { ($0.element.plannedAt, $0.offset) < ($1.element.plannedAt, $1.offset) }.map(\.element)
    }

    /// 그날 이 일정이 도는가
    static func runsOn(_ s: Schedule, _ date: LocalDate) -> Bool {
        let since = date.epochDay - s.startsOn.epochDay
        let n = max(s.repeatN ?? 1, 1)
        let bit = 1 << (date.weekday - 1)
        switch s.repeatKind {
        case "every_n_days": return since % n == 0
        case "weekdays": return (s.repeatWeekdays ?? 127) & bit != 0
        case "every_n_weeks": return (since / 7) % n == 0 && (s.repeatWeekdays ?? 1 << (s.startsOn.weekday - 1)) & bit != 0
        case "cycle_days":
            let i = (s.repeatN != nil ? since % n : since) + 1
            return i >= s.repeatDayFrom ?? 1 && i <= s.repeatDayTo ?? 366
        case "month_days":
            let day = date.civil.day
            return day >= s.repeatDayFrom ?? 1 && day <= s.repeatDayTo ?? 31
        default: return true
        }
    }

    /// 토 · 일 · 공휴일(주말 · 공휴일 시각, MN7 CR-13)
    static func dayOff(_ date: LocalDate) -> Bool { date.weekday >= 6 || holidays.contains(date.description) }

    /// 서버 dana/holidays.py와 같다(서버 시험이 견준다)
    static let holidays: Set<String> = [
        "2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-03-01", "2026-03-02", "2026-05-01",
        "2026-05-05", "2026-05-24", "2026-05-25", "2026-06-03", "2026-06-06", "2026-07-17", "2026-08-15",
        "2026-08-17", "2026-09-24", "2026-09-25", "2026-09-26", "2026-10-03", "2026-10-05", "2026-10-09",
        "2026-12-25", "2027-01-01", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-03-01",
        "2027-05-01", "2027-05-03", "2027-05-05", "2027-05-13", "2027-06-06", "2027-07-17", "2027-07-19",
        "2027-08-15", "2027-08-16", "2027-09-14", "2027-09-15", "2027-09-16", "2027-10-03", "2027-10-04",
        "2027-10-09", "2027-10-11", "2027-12-25", "2027-12-27"
    ]
}
