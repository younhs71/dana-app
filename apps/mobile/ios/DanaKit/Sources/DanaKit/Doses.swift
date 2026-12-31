import Foundation

/// 폰 DB에서 회차를 계산하고 답을 적는다(dose/DoseRepo.kt · DoseActions.kt)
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

    /// 앞으로 7일 안에 먹을 첫 약과 그때. 이미 답한 것은 뺀다
    func nextPlanned(now: Int64) throws -> (id: String, at: Int64)? {
        guard let me = try store.me else { return nil }
        let day = try today(me)
        for d in 0..<7 {
            let left = try plan(me, day.plus(d)).compactMap { o -> (id: String, at: Int64)? in
                let st = try state(o.id)
                if let s = st?.status, s != "postponed" { return nil }
                let at = st?.moved ?? o.plannedAt
                return at > now ? (o.id, at) : nil
            }
            if let first = left.min(by: { $0.at < $1.at }) { return first }
        }
        return nil
    }

    private func state(_ occurrence: String) throws -> (status: String?, moved: Int64?)? {
        try rows("SELECT status, moved_at FROM dose_occurrence WHERE id = ?", occurrence).first.map { ($0[0].text, $0[1].int) }
    }

    /// 알람 · 알림의 단추: 이미 답한 회차는 건드리지 않는다
    func answerOpen(_ occurrences: [String], _ what: String) throws {
        for id in occurrences where RingRules.buttonMayAnswer(try state(id)?.status) {
            try answer(id, what, takenAt: nil, minutes: nil, person: nil)
        }
    }

    // MARK: 알람

    /// 이 폰에 걸 것 모두(어제 회차부터 7일 뒤까지)
    func rings(_ me: String, now: Int64, canAlarm: Bool) throws -> RingRules.Plan {
        let knobs = store.knobs()
        let prefs = try ringPrefs(knobs, canAlarm: canAlarm)
        let day = try today(me)
        // 약을 등록하기 전 시각의 회차는 오늘 목록에 없으니 알람도 걸지 않는다
        let made = try madeAt(me)
        let states = try rows(
            "SELECT id, status, moved_at FROM dose_occurrence WHERE person_id = ? AND local_date >= ?", me,
            day.plus(-1).description
        ).reduce(into: [String: (status: String?, moved: Int64?)]()) { if let id = $1[0].text { $0[id] = ($1[1].text, $1[2].int) } }
        var open: [RingRules.Dose] = []
        for d in RingRules.days(day) {
            for o in try plan(me, d) {
                let st = states[o.id]
                if !RingRules.isOpen(st?.status) || (st == nil && o.plannedAt < made[o.scheduleId] ?? 0) { continue }
                let postponed = st.map { $0.moved ?? o.plannedAt }
                open.append(.init(id: o.id, slot: o.slot, planned: o.plannedAt, postponed: postponed, quiet: o.quiet))
            }
        }
        var out = RingRules.plan(open, prefs)
        out.notes += try night(me, now, prefs.sound)
        out.notes += CareRules.plan(try visits(me, now), try endings(me, day), zone: try zone(me), now: now, knobs: knobs)
            .map { RingRules.note("care", $0.at, $0.title, $0.text, [$0.key], [], prefs.sound) }
        return out
    }

    private func ringPrefs(_ knobs: Knobs, canAlarm: Bool) throws -> RingRules.Prefs {
        func local(_ key: String) throws -> String? { try store.meta("local.\(key)") }
        var p = RingRules.Prefs()
        if let r = try rows("SELECT pre_alarm, on_time, ask_again FROM device_setting WHERE deleted_at IS NULL LIMIT 1").first {
            p.pre = r[0].int ?? 0 != 0
            // 둘 다 꺼져 있으면 알람이 없어지므로 정각은 켠 것으로 본다
            p.onTime = r[1].int ?? 1 != 0 || !p.pre
            p.again = r[2].int ?? 1 != 0
        }
        p.preMin = Knobs.pick(try local("pre_min").flatMap(Int.init), knobs.preMins, 10)
        p.againMin = Knobs.pick(try local("again_min").flatMap(Int.init), knobs.againMins, 15)
        p.alarm = try canAlarm && local("ring") != "n"
        p.sound = try local("ring_sound").flatMap(RingSound.init) ?? .basic
        return p
    }

    /// 밤 정리(S8a) 7일치. 울릴 때 셀 수 없으므로 개수는 적지 않고, 오늘 것은 빠진 기록이 없으면 뺀다
    private func night(_ me: String, _ now: Int64, _ sound: RingSound) throws -> [RingRules.Note] {
        let set = try rows("SELECT night_close_on, night_close_time FROM device_setting WHERE deleted_at IS NULL LIMIT 1").first
        if set?[0].int == 0 { return [] }
        guard let who = try nightSubject(me) else { return [] }
        let time = set?[1].text.flatMap(LocalTime.init) ?? LocalTime(22, 0)
        let zone = try zone(who.person)
        let day = LocalDate(millis: now, zone: zone)
        let name = who.guardian ? try rows("SELECT display_name FROM person WHERE id = ?", who.person).first?[0].text : nil
        let title = NightRules.title(name)
        return try (0..<7).map(day.plus).compactMap { d in
            let at = d.millis(at: time, zone: zone)
            if try at <= now || (d == day && !nightDue(who, d, at)) { return nil }
            return RingRules.note(
                "night", at, title, "눌러서 오늘 기록을 확인해요", [who.person], [], sound, open: "night"
            )
        }
    }

    private func nightSubject(_ me: String) throws -> NightRules.Subject? {
        let cared = try rows(
            "SELECT person_id, permission FROM care_link WHERE guardian_id = ? AND person_id != ? "
                + "AND deleted_at IS NULL ORDER BY sort_order, created_at", me, me
        ).compactMap { r in r[0].text.map { (person: $0, manage: r[1].text == "manage") } }
        // 끊긴 연결 줄은 폰에 남지 않는다 → 보호자였다는 것을 적어 둔다
        let mark = "night.guardian"
        if try !cared.isEmpty && store.meta(mark) != me { try store.setMeta(mark, me) }
        // 자기 기록으로 시작한 환자는 가족을 잠깐 챙겼어도 자기 밤 정리가 울린다(서버 is_patient와 같은 규칙)
        func patient() throws -> Bool {
            try rows(
                "SELECT (SELECT count(*) FROM medication WHERE person_id = ?) + "
                    + "(SELECT count(*) FROM consent WHERE person_id = ? AND kind = 'share')", me, me
            ).first?[0].int ?? 0 > 0
        }
        let was = try cared.isEmpty && store.meta(mark) == me && !patient()
        let kind = try rows("SELECT phone_kind FROM person WHERE id = ?", me).first?[0].text
        return NightRules.subject(me, child: kind == "child", cared: cared, wasGuardian: was)
    }

    /// 그날 밤 [at]에 빠진 기록이 있는가: 몸 기록이 없거나 적지 않은 약이 있다
    private func nightDue(_ who: NightRules.Subject, _ day: LocalDate, _ at: Int64) throws -> Bool {
        let d = day.description
        let body = try rows(
            "SELECT (SELECT count(*) FROM symptom_record WHERE person_id = ? AND local_date = ? AND deleted_at IS NULL) + "
                + "(SELECT count(*) FROM no_symptom_day WHERE person_id = ? AND local_date = ? AND deleted_at IS NULL)",
            who.person, d, who.person, d
        ).first?[0].int ?? 0
        if body == 0 { return true }
        let made = try madeAt(who.person)
        return try plan(who.person, day).contains { o in
            let st = try state(o.id)
            if !who.guardian { return NightRules.blank(st?.status) }
            return NightRules.missing(
                st?.status, at: st?.moved ?? o.plannedAt, beforeMade: o.plannedAt < made[o.scheduleId] ?? 0, now: at
            )
        }
    }

    private func madeAt(_ person: String) throws -> [String: Int64] {
        try rows("SELECT id, created_at FROM dose_schedule WHERE person_id = ? AND deleted_at IS NULL", person)
            .reduce(into: [:]) { if let id = $1[0].text, let at = $1[1].int { $0[id] = at } }
    }

    private func visits(_ me: String, _ now: Int64) throws -> [CareRules.Visit] {
        try db.query(
            "SELECT id, starts_at, remind FROM visit WHERE person_id = ? AND deleted_at IS NULL AND starts_at > ?",
            [.text(me), .int(now)]
        ).compactMap { r in
            guard let id = r[0].text, let at = r[1].int else { return nil }
            let remind = r[2].text.flatMap { try? JSON.parse($0) }?.array?.compactMap(\.string) ?? []
            return .init(id: id, startsAt: at, remind: remind)
        }
    }

    /// 약 끝나는 날: 먹는 중인 묶음마다 가장 이른 끝나는 날(끝나기 전 알림을 켠 약 · 필요할 때 약 빼고).
    /// 일정 줄이 모두 끝난 약(약 하나 그만 먹기)은 뺀다
    private func endings(_ me: String, _ today: LocalDate) throws -> [CareRules.Ending] {
        let stopped = Set(try rows(
            "SELECT medication_id FROM schedule_item WHERE person_id = ? AND deleted_at IS NULL GROUP BY medication_id "
                + "HAVING sum(CASE WHEN ends_date IS NOT NULL AND ends_date < ? THEN 0 ELSE 1 END) = 0", me, today.description
        ).compactMap { $0[0].text })
        var out: [String: LocalDate] = [:]
        for r in try rows(
            "SELECT m.id, m.bundle_id, m.ends_date, m.prescribed_date, m.days_supply FROM medication m "
                + "JOIN med_bundle b ON b.id = m.bundle_id WHERE m.person_id = ? AND m.deleted_at IS NULL "
                + "AND b.deleted_at IS NULL AND b.status = 'active' AND m.is_prn = 0 AND m.remind_before_end != 0", me
        ) {
            guard let id = r[0].text, let bundle = r[1].text, !stopped.contains(id) else { continue }
            let from = r[3].text.flatMap(LocalDate.init)
            let supply = r[4].int.flatMap { $0 > 0 ? Int($0) : nil }
            let given = r[2].text != nil ? r[2].text.flatMap(LocalDate.init) : supply.flatMap { n in from?.plus(n - 1) }
            guard let ends = given else { continue }
            out[bundle] = min(out[bundle] ?? ends, ends)
        }
        return out.sorted { $0.key < $1.key }.map { .init(bundleId: $0.key, endsOn: $0.value) }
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
