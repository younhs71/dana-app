import Foundation

/// 폰 DB에서 회차를 계산하고 답을 적는다(dose/DoseRepo.kt · DoseActions.kt). 알람 몫은 I0에서 더한다.
public struct Doses {
    let store: Store
    private var db: Sqlite { store.db }

    func zone(_ person: String) throws -> TimeZone {
        try db.query("SELECT time_zone FROM person WHERE id = ?", [.text(person)]).first?[0].text
            .flatMap(TimeZone.init(identifier:)) ?? Clock.seoul
    }

    private func today(_ person: String) throws -> LocalDate { LocalDate(millis: Clock.now(), zone: try zone(person)) }

    private func rows(_ sql: String, _ args: String...) throws -> [Sqlite.Row] { try db.query(sql, args.map(SQLValue.text)) }

    private func date(_ v: SQLValue) throws -> LocalDate? {
        guard let s = v.text else { return nil }
        guard let d = LocalDate(s) else { throw DanaError("날짜를 읽을 수 없어요") }
        return d
    }

    private func dated(_ v: SQLValue) throws -> LocalDate {
        guard let d = try date(v) else { throw DanaError("날짜가 없어요") }
        return d
    }

    /// 그날 물을 수 있는 일정: 먹는 중인 묶음의 약이 하나라도 든 것(D-1226-54)
    func schedules(_ person: String, _ day: LocalDate) throws -> [DosePlanner.Schedule] {
        let d = day.description
        let items = try rows(
            "SELECT i.schedule_id, m.bundle_id FROM schedule_item i JOIN medication m ON m.id = i.medication_id "
                + "WHERE i.person_id = ? AND i.deleted_at IS NULL AND m.deleted_at IS NULL "
                + "AND (i.starts_date IS NULL OR i.starts_date <= ?) AND (i.ends_date IS NULL OR i.ends_date >= ?) "
                + "AND (m.ends_date IS NULL OR m.ends_date >= ?) ORDER BY m.bundle_id", person, d, d, d
        )
        let owners = Dictionary(grouping: items, by: { $0[0].text ?? "" }).mapValues { $0.compactMap { $0[1].text } }
        let active = Set(try rows(
            "SELECT id FROM med_bundle WHERE person_id = ? AND deleted_at IS NULL AND status = 'active'", person
        ).compactMap { $0[0].text })
        return try rows(
            "SELECT id, bundle_id, slot, fixed_time, alert_mode, starts_date, ends_date, repeat_kind, repeat_n, "
                + "repeat_weekdays, repeat_day_from, repeat_day_to FROM dose_schedule "
                + "WHERE person_id = ? AND deleted_at IS NULL", person
        ).compactMap { r in
            guard let id = r[0].text, let bundle = r[1].text else { return nil }
            var seen: Set<String> = []
            let mine = (owners[id] ?? [bundle]).filter { seen.insert($0).inserted && active.contains($0) }
            if mine.isEmpty { return nil }
            func n(_ i: Int) -> Int? { r[i].int.map(Int.init) }
            return DosePlanner.Schedule(
                id: id, bundleId: bundle, slot: r[2].text, fixedTime: r[3].text.flatMap(LocalTime.init),
                alertMode: r[4].text ?? "sound", startsOn: try dated(r[5]), endsOn: try date(r[6]),
                repeatKind: r[7].text ?? "daily", repeatN: n(8), repeatWeekdays: n(9), repeatDayFrom: n(10),
                repeatDayTo: n(11), owners: mine
            )
        }
    }

    func plan(_ person: String, _ day: LocalDate) throws -> [DosePlanner.Occurrence] {
        let off = DosePlanner.dayOff(day)
        // 토 · 일 · 공휴일은 주말 시각이 있으면 그것(MR1 · MN7)
        let life = try rows(
            "SELECT slot, at_time, weekend_time FROM life_time WHERE person_id = ? AND deleted_at IS NULL", person
        ).reduce(into: [String: LocalTime]()) { out, r in
            if let slot = r[0].text { out[slot] = ((off ? r[2].text : nil) ?? r[1].text).flatMap(LocalTime.init) }
        }
        let busy = try rows(
            "SELECT weekdays, start_time, end_time FROM busy_window WHERE person_id = ? AND deleted_at IS NULL", person
        ).compactMap { r -> DosePlanner.Busy? in
            guard let a = r[1].text.flatMap(LocalTime.init), let b = r[2].text.flatMap(LocalTime.init) else { return nil }
            return DosePlanner.Busy(weekdays: Int(r[0].int ?? 0), start: a, end: b)
        }
        let pauses = try rows(
            "SELECT bundle_id, starts_date, ends_date FROM med_pause WHERE person_id = ? AND deleted_at IS NULL", person
        ).map { DosePlanner.Pause(bundleId: $0[0].text, startsOn: try dated($0[1]), endsOn: try dated($0[2])) }
        let times = try rows(
            "SELECT slot, fixed_time, starts_date, ends_date FROM med_pause_time "
                + "WHERE person_id = ? AND deleted_at IS NULL", person
        ).map {
            DosePlanner.TimePause(
                slot: $0[0].text, fixedTime: $0[1].text.flatMap(LocalTime.init), startsOn: try dated($0[2]),
                endsOn: try dated($0[3])
            )
        }
        return DosePlanner.plan(
            day, zone: try zone(person), schedules: try schedules(person, day), lifeTime: life, busy: busy,
            pauses: pauses, timePauses: times
        )
    }

    /// 화면의 doses: 그날 회차(계산값)와 기록 상태. date 없으면 오늘
    public func list(person: String?, date text: String?) throws -> JSON {
        guard let me = try store.me else { return ["doses": []] }
        let who = person ?? me
        var day = try today(who)
        if let text {
            guard let d = LocalDate(text) else { throw DanaError("날짜를 읽을 수 없어요") }
            day = d
        }
        return ["doses": .array(try plan(who, day).map { o in
            let st = try rows("SELECT status, moved_at FROM dose_occurrence WHERE id = ?", o.id).first
            var out: [String: JSON] = [
                "id": .string(o.id), "scheduleId": .string(o.scheduleId), "bundleId": .string(o.bundleId),
                "plannedAt": .string(Clock.iso(o.plannedAt)), "quiet": .bool(o.quiet)
            ]
            // 없는 칸은 넣지 않는다(안드로이드 JSONObject.put(null)과 같다)
            if let slot = o.slot { out["slot"] = .string(slot) }
            if let s = st?[0].text { out["status"] = .string(s) }
            if let at = st?[1].int { out["movedAt"] = .string(Clock.iso(at)) }
            return .object(out)
        })]
    }

    /// 앞으로 7일 안에 먹을 첫 약의 때. 이미 답한 것은 뺀다
    func nextPlanned(now: Int64) throws -> Int64? {
        guard let me = try store.me else { return nil }
        let day = try today(me)
        for d in 0..<7 {
            let left = try plan(me, day.plus(d)).compactMap { o -> Int64? in
                let st = try rows("SELECT status, moved_at FROM dose_occurrence WHERE id = ?", o.id).first
                if let s = st?[0].text, s != "postponed" { return nil }
                let at = st?[1].int ?? o.plannedAt
                return at > now ? at : nil
            }
            if let first = left.min() { return first }
        }
        return nil
    }

    /// 복용 결과: taken(먹은 시각, 없으면 지금) · not_taken · later(분). person이 이 폰의 사람이 아니면 보호자가 대신 적는 것
    public func answer(_ occurrence: String, _ answer: String?, takenAt: String?, minutes: Int?, person: String?) throws {
        let result: [String: JSON]
        switch answer {
        case "taken":
            result = ["status": "taken", "taken_at": .string(Clock.iso(try takenAt.map(Clock.millis) ?? Clock.now()))]
        case "not_taken":
            result = ["status": "not_taken", "taken_at": .null]
        case "later":
            let at = Clock.now() + Int64(minutes ?? store.knobs().laterMinutes) * 60_000
            result = ["status": "postponed", "moved_at": .string(Clock.iso(at))]
        default: throw DanaError("answer")
        }
        guard let me = try store.me else { return }
        let who = person ?? me
        let now = try today(who)
        for d in -1...1 {
            guard let o = try plan(who, now.plus(d)).first(where: { $0.id == occurrence }) else { continue }
            let kind = try rows("SELECT phone_kind FROM person WHERE id = ?", me).first?[0].text
            let row: [String: JSON] = [
                "id": .string(o.id), "person_id": .string(who), "schedule_id": .string(o.scheduleId),
                "bundle_id": .string(o.bundleId), "local_date": .string(o.localDate.description),
                "planned_at": .string(Clock.iso(o.plannedAt)), "entered_by": .string(me),
                "entered_via": who != me ? "guardian" : kind == "child" ? "child_phone" : "self",
                "quiet_forced": .bool(o.quietForced), "late_entry": false
            ]
            try store.write("dose_occurrence", .object(row.merging(result) { _, new in new }))
            return
        }
    }
}
