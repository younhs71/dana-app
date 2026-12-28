package com.yoonmaru.dana.dose

import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.sync.LocalStore
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/** 폰 DB에서 회차 계산에 필요한 것을 읽는다(이 폰의 사람 기준). */
class DoseRepo(private val d: DanaDb) {
    val me: String? get() = d.metaGet(LocalStore.META_ME)

    fun zone(person: String): ZoneId = d.db.query("SELECT time_zone FROM person WHERE id = ?", arrayOf(person)).use {
        if (it.moveToFirst()) runCatching { ZoneId.of(it.getString(0)) }.getOrNull() ?: SEOUL else SEOUL
    }

    /** 아이 폰이면 child_phone, 아니면 self(기록의 entered_via) */
    fun via(person: String): String = d.db.query("SELECT phone_kind FROM person WHERE id = ?", arrayOf(person)).use {
        if (it.moveToFirst() && it.getString(0) == "child") "child_phone" else "self"
    }

    /** 아이 폰 잠금 화면 알람(K2L) — 보호자가 F5에서 켠다 */
    /**
     * N2 어른 전체화면 알람. 기본 꺼짐.
     * 보호자가 GM8 '그 사람 폰에 가는 알림'에서 정한 사람 설정(person_setting, D-B6-05)이 있으면 그 값,
     * 비어 있으면 이 폰 설정(X5 device_setting).
     */
    fun fullscreenAlarm(): Boolean {
        val person = me
        if (person != null) {
            val byPerson = runCatching {
                d.db.query(
                    "SELECT fullscreen_alarm FROM person_setting WHERE person_id = ? AND deleted_at IS NULL LIMIT 1",
                    arrayOf(person)
                ).use { if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) != 0L else null }
            }.getOrNull()
            if (byPerson != null) return byPerson
        }
        return d.db.query(
            "SELECT fullscreen_alarm FROM device_setting WHERE deleted_at IS NULL LIMIT 1",
            emptyArray<Any>()
        ).use { it.moveToFirst() && !it.isNull(0) && it.getLong(0) != 0L }
    }

    /** X5 알림 스위치(폰 설정). 줄이 없으면 기본값: 10분 전 끔 · 정각 켬 · 다시 묻기 켬 */
    data class AlarmPrefs(val pre: Boolean, val onTime: Boolean, val again: Boolean)

    fun alarmPrefs(): AlarmPrefs = d.db.query(
        "SELECT pre_alarm, on_time, ask_again FROM device_setting WHERE deleted_at IS NULL LIMIT 1",
        emptyArray<Any>()
    ).use {
        if (!it.moveToFirst()) return@use AlarmPrefs(pre = false, onTime = true, again = true)
        fun b(i: Int, dflt: Boolean) = if (it.isNull(i)) dflt else it.getLong(i) != 0L
        val pre = b(0, false)
        // 둘 다 꺼져 있으면 알람이 없어지므로 정각은 켠 것으로 본다
        AlarmPrefs(pre = pre, onTime = b(1, true) || !pre, again = b(2, true))
    }

    fun childLockAlarm(person: String): Boolean = d.db.query(
        "SELECT child_lock_alarm FROM person_setting WHERE person_id = ? AND deleted_at IS NULL LIMIT 1",
        arrayOf(person)
    ).use { it.moveToFirst() && it.getLong(0) != 0L }

    /**
     * 아이 아픈 곳 다시 묻기(K7 뒤, B5-1): 아이 폰에서 적은 기록마다 간격(F5, 기본 30분) × 1·2번째.
     * 화면이 답하면 chat_message.subject_key 'recheck:{기록}:{k}', 나아졌으면 'recheck:{기록}:done'을 남긴다.
     * 돌려주는 것: (기록 id, k, 울릴 시각 ms). 3시간 지난 기록은 묻지 않는다.
     */
    fun rechecks(person: String, now: Long): List<Triple<String, Int, Long>> {
        val gap = d.db.query(
            "SELECT recheck_interval_min FROM person_setting WHERE person_id = ? AND deleted_at IS NULL LIMIT 1",
            arrayOf(person)
        ).use { if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else 30L } * 60_000L
        val answered = d.db.query(
            "SELECT subject_key FROM chat_message WHERE person_id = ? AND subject_key LIKE 'recheck:%' " +
                "AND deleted_at IS NULL",
            arrayOf(person)
        ).use { c -> generateSequence { if (c.moveToNext()) c.getString(0) else null }.toSet() }
        return d.db.query(
            "SELECT id, $MADE FROM symptom_record WHERE person_id = ? AND entered_via = 'child_phone' " +
                "AND deleted_at IS NULL ORDER BY 2 DESC LIMIT 5",
            arrayOf(person)
        ).use { c ->
            // 폰 DB의 시각은 epoch ms(Convert)
            generateSequence { if (c.moveToNext()) c.getString(0) to c.getLong(1) else null }.toList()
        }.flatMap { (id, at) ->
            if (now - at > 3 * 3_600_000L || "recheck:$id:done" in answered) {
                emptyList()
            } else {
                val last = when {
                    "recheck:$id:2" in answered -> 2
                    "recheck:$id:1" in answered -> 1
                    else -> 0
                }
                (1..2).filter { it > last }.map { Triple(id, it, at + gap * it) }
            }
        }
    }

    /**
     * 어르신 화면의 다시 여쭤보기(E2rL): 본인이 적은 [from]단계 이상 기록 뒤 [mins]분. 규칙은 AlarmRules.elderAsks.
     * 이어 적은 기록을 가려내려면 세기를 낮춰 고친 처음 기록도 봐야 해서 최근 기록을 모두 읽고 나중에 거른다
     */
    fun elderAsks(person: String, from: Int, mins: List<Int>): List<AlarmRules.PainAsk> {
        val answers = d.db.query(
            "SELECT subject_key, created_at FROM chat_message WHERE person_id = ? AND kind = 'recorded_line' " +
                "AND subject_key LIKE 'recheck:%' AND deleted_at IS NULL",
            arrayOf(person)
        ).use { c -> generateSequence { if (c.moveToNext()) c.getString(0) to c.getLong(1) else null }.toList() }
        val strong = mutableSetOf<String>()
        val records = d.db.query(
            "SELECT id, place_id, $MADE, severity, created_at FROM symptom_record " +
                "WHERE person_id = ? AND entered_by = ? AND entered_via = 'self' " +
                "AND deleted_at IS NULL ORDER BY 3 DESC LIMIT 20",
            arrayOf(person, person)
        ).use { c ->
            generateSequence {
                if (!c.moveToNext()) {
                    null
                } else {
                    if (!c.isNull(3) && c.getInt(3) >= from) strong += c.getString(0)
                    AlarmRules.PainRecord(c.getString(0), c.getString(1), c.getLong(2), c.getLong(4))
                }
            }.toList()
        }
        return AlarmRules.elderAsks(records, answers, mins).filter { it.record in strong }
    }

    fun recheckOpen(person: String, record: String, k: Int): Boolean = d.db.query(
        "SELECT count(*) FROM chat_message WHERE person_id = ? AND subject_key IN (?, ?) AND deleted_at IS NULL",
        arrayOf(person, "recheck:$record:$k", "recheck:$record:done")
    ).use { it.moveToFirst() && it.getInt(0) == 0 }

    /** D-1226-54: 일정 → 그날 든 약들의 묶음(서버 plan._owners · 화면 ownersOn과 같은 규칙) */
    private fun owners(person: String, date: LocalDate): Map<String, List<String>> = d.db.query(
        "SELECT i.schedule_id, m.bundle_id FROM schedule_item i JOIN medication m ON m.id = i.medication_id " +
            "WHERE i.person_id = ? AND i.deleted_at IS NULL AND m.deleted_at IS NULL " +
            "AND (i.starts_date IS NULL OR i.starts_date <= ?) AND (i.ends_date IS NULL OR i.ends_date >= ?) " +
            "AND (m.ends_date IS NULL OR m.ends_date >= ?) ORDER BY m.bundle_id",
        arrayOf(person, date.toString(), date.toString(), date.toString())
    ).use { c ->
        generateSequence { if (c.moveToNext()) c.getString(0) to c.getString(1) else null }
            .groupBy({ it.first }, { it.second })
    }

    private fun activeBundles(person: String): Set<String> = d.db.query(
        "SELECT id FROM med_bundle WHERE person_id = ? AND deleted_at IS NULL AND status = 'active'",
        arrayOf(person)
    ).use { c -> generateSequence { if (c.moveToNext()) c.getString(0) else null }.toSet() }

    /** 그날 물을 수 있는 일정: 먹는 중인 묶음의 약이 하나라도 든 것 */
    fun schedules(person: String, date: LocalDate): List<DosePlanner.Schedule> {
        val owners = owners(person, date)
        val active = activeBundles(person)
        return allSchedules(person).mapNotNull { s ->
            val mine = (owners[s.id] ?: listOf(s.bundleId)).distinct().filter { it in active }
            if (mine.isEmpty()) null else s.copy(owners = mine)
        }
    }

    private fun allSchedules(person: String): List<DosePlanner.Schedule> = d.db.query(
        "SELECT s.id, s.bundle_id, s.slot, s.fixed_time, s.alert_mode, s.starts_date, s.ends_date, " +
            "s.repeat_kind, s.repeat_n, s.repeat_weekdays, s.repeat_day_from, s.repeat_day_to FROM dose_schedule s " +
            "WHERE s.person_id = ? AND s.deleted_at IS NULL",
        arrayOf(person)
    ).use { c ->
        generateSequence { if (c.moveToNext()) c else null }.map {
            DosePlanner.Schedule(
                id = it.getString(0),
                bundleId = it.getString(1),
                slot = it.getString(2),
                fixedTime = it.getString(3)?.let(LocalTime::parse),
                alertMode = it.getString(4) ?: "sound",
                startsOn = LocalDate.parse(it.getString(5)),
                endsOn = it.getString(6)?.let(LocalDate::parse),
                repeatKind = it.getString(7) ?: "daily",
                repeatN = if (it.isNull(8)) null else it.getInt(8),
                repeatWeekdays = if (it.isNull(9)) null else it.getInt(9),
                repeatDayFrom = if (it.isNull(10)) null else it.getInt(10),
                repeatDayTo = if (it.isNull(11)) null else it.getInt(11)
            )
        }.toList()
    }

    /** 생활 시간. 토·일·공휴일은 주말 시각(weekend_time)이 있으면 그것(MR1 · MN7) */
    fun lifeTime(person: String, date: LocalDate? = null): Map<String, LocalTime> = d.db.query(
        "SELECT slot, at_time, weekend_time FROM life_time WHERE person_id = ? AND deleted_at IS NULL",
        arrayOf(person)
    ).use { c ->
        val weekend = date != null && DosePlanner.dayOff(date)
        generateSequence {
            if (c.moveToNext()) {
                val we = if (weekend && !c.isNull(2)) c.getString(2) else null
                c.getString(0) to LocalTime.parse(we ?: c.getString(1))
            } else {
                null
            }
        }.toMap()
    }

    fun busy(person: String): List<DosePlanner.Busy> = d.db.query(
        "SELECT weekdays, start_time, end_time FROM busy_window WHERE person_id = ? AND deleted_at IS NULL",
        arrayOf(person)
    ).use { c ->
        generateSequence {
            if (c.moveToNext()) {
                DosePlanner.Busy(c.getInt(0), LocalTime.parse(c.getString(1)), LocalTime.parse(c.getString(2)))
            } else {
                null
            }
        }.toList()
    }

    fun pauses(person: String): List<DosePlanner.Pause> = d.db.query(
        "SELECT bundle_id, starts_date, ends_date FROM med_pause WHERE person_id = ? AND deleted_at IS NULL",
        arrayOf(person)
    ).use { c ->
        generateSequence {
            if (c.moveToNext()) {
                DosePlanner.Pause(c.getString(0), LocalDate.parse(c.getString(1)), LocalDate.parse(c.getString(2)))
            } else {
                null
            }
        }.toList()
    }

    fun timePauses(person: String): List<DosePlanner.TimePause> = d.db.query(
        "SELECT slot, fixed_time, starts_date, ends_date FROM med_pause_time WHERE person_id = ? AND deleted_at IS NULL",
        arrayOf(person)
    ).use { c ->
        generateSequence { if (c.moveToNext()) c else null }.map {
            DosePlanner.TimePause(
                slot = it.getString(0),
                fixedTime = it.getString(1)?.let(LocalTime::parse),
                startsOn = LocalDate.parse(it.getString(2)),
                endsOn = LocalDate.parse(it.getString(3))
            )
        }.toList()
    }

    /** 회차의 상태와 미룬 시각(없으면 null) */
    fun state(occurrenceId: String): Pair<String, Long?>? = d.db.query(
        "SELECT status, moved_at FROM dose_occurrence WHERE id = ?",
        arrayOf(occurrenceId)
    ).use { if (it.moveToFirst()) it.getString(0) to (if (it.isNull(1)) null else it.getLong(1)) else null }

    /** [from]부터의 회차 상태를 한 번에(회차 id → 상태 · 미룬 시각). 7일치 알람을 걸 때 회차마다 읽지 않게 */
    fun states(person: String, from: LocalDate): Map<String, Pair<String, Long?>> = d.db.query(
        "SELECT id, status, moved_at FROM dose_occurrence WHERE person_id = ? AND local_date >= ?",
        arrayOf(person, from.toString())
    ).use { c ->
        generateSequence { if (c.moveToNext()) c else null }
            .associate { it.getString(0) to (it.getString(1) to (if (it.isNull(2)) null else it.getLong(2))) }
    }

    /** 일정 줄을 만든 때(ms) — I-030: 등록 전 회차는 묻지 않는다(D-634-02) */
    fun madeAt(person: String): Map<String, Long> = d.db.query(
        "SELECT id, created_at FROM dose_schedule WHERE person_id = ? AND deleted_at IS NULL",
        arrayOf(person)
    ).use { c ->
        generateSequence { if (c.moveToNext()) c else null }
            .filter { !it.isNull(1) }
            .associate { it.getString(0) to it.getLong(1) }
    }

    /** K-03 진료(지난 것 빼고). remind는 JSON 글(["week","day","morning"]) */
    fun visits(person: String, now: Long): List<CareRules.Visit> = d.db.query(
        "SELECT id, starts_at, remind FROM visit WHERE person_id = ? AND deleted_at IS NULL AND starts_at > ?",
        arrayOf<Any>(person, now)
    ).use { c ->
        generateSequence { if (c.moveToNext()) c else null }.map {
            val remind = if (it.isNull(2)) {
                emptyList()
            } else {
                Regex("[a-z]+").findAll(it.getString(2)).map { m ->
                    m.value
                }.toList()
            }
            CareRules.Visit(it.getString(0), it.getLong(1), remind)
        }.toList()
    }

    /**
     * K-03 약 끝나는 날: 먹는 중인 묶음마다 가장 이른 끝나는 날(끝나기 전 알림을 켠 약 · 필요할 때 약 빼고).
     * 일정 줄이 모두 끝난 약(약 하나 그만 먹기, A-2)은 뺀다 — 앱 scenarioRun endings와 같은 규칙
     */
    fun endings(person: String, today: LocalDate): List<CareRules.Ending> {
        val stopped = d.db.query(
            "SELECT medication_id FROM schedule_item WHERE person_id = ? AND deleted_at IS NULL " +
                "GROUP BY medication_id HAVING sum(CASE WHEN ends_date IS NOT NULL AND ends_date < ? THEN 0 ELSE 1 END) = 0",
            arrayOf(person, today.toString())
        ).use { c -> generateSequence { if (c.moveToNext()) c.getString(0) else null }.toSet() }
        val out = mutableMapOf<String, LocalDate>()
        d.db.query(
            "SELECT m.id, m.bundle_id, m.ends_date, m.prescribed_date, m.days_supply FROM medication m " +
                "JOIN med_bundle b ON b.id = m.bundle_id WHERE m.person_id = ? AND m.deleted_at IS NULL " +
                "AND b.deleted_at IS NULL AND b.status = 'active' AND m.is_prn = 0 AND m.remind_before_end != 0",
            arrayOf(person)
        ).use { c ->
            while (c.moveToNext()) {
                if (c.getString(0) in stopped) continue
                val ends = when {
                    !c.isNull(2) -> runCatching { LocalDate.parse(c.getString(2)) }.getOrNull()
                    !c.isNull(3) && !c.isNull(4) && c.getInt(4) > 0 ->
                        runCatching { LocalDate.parse(c.getString(3)).plusDays(c.getLong(4) - 1) }.getOrNull()
                    else -> null
                } ?: continue
                val b = c.getString(1)
                if (out[b]?.let { ends < it } != false) out[b] = ends
            }
        }
        return out.map { (b, e) -> CareRules.Ending(b, e) }
    }

    fun plan(person: String, date: LocalDate): List<DosePlanner.Occurrence> = DosePlanner.plan(
        date,
        zone(person),
        schedules(person, date),
        lifeTime(person, date),
        busy(person),
        pauses(person),
        timePauses(person)
    )

    companion object {
        val SEOUL: ZoneId = ZoneId.of("Asia/Seoul")

        /** 아픈 곳을 적은 때(D-1226-73). 아직 안 올라간 줄은 폰이 적은 created_at이 곧 적은 때 */
        private const val MADE = "coalesce(recorded_at, created_at)"
    }
}
