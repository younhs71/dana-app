package com.yoonmaru.dana.dose

import com.yoonmaru.dana.sync.Convert
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * 그날 먹을 회차를 일정에서 계산한다(데이터모델 D2: 회차는 미리 만들지 않는다). 순수 함수라 JVM 시험으로 확인한다.
 * - 생활 시간 칸(slot)에 걸린 일정은 그 사람의 생활 시간을 따라간다(R6). 직접 시각(fixedTime)은 그대로.
 * - 일하는/학교 시간에 걸린 회차는 고른 방식과 상관없이 조용한 알림(R7).
 */
object DosePlanner {
    data class Schedule(
        val id: String,
        val bundleId: String,
        val slot: String?,
        val fixedTime: LocalTime?,
        val alertMode: String,
        val startsOn: LocalDate,
        val endsOn: LocalDate?,
        /** 특수 주기(MN321a · 데이터 사전 v4.1). n시간마다는 시각마다 한 줄로 펼쳐 저장하므로 daily처럼 */
        val repeatKind: String = "daily",
        val repeatN: Int? = null,
        val repeatWeekdays: Int? = null,
        val repeatDayFrom: Int? = null,
        val repeatDayTo: Int? = null,
        /** D-1226-54: 그날 든 약들의 묶음(먹는 중인 것만). 비면 일정의 묶음 */
        val owners: List<String> = emptyList()
    ) {
        /** 쉬지 않는 약의 묶음. 일정의 묶음이 남아 있으면 그것 */
        fun askBundle(pauses: List<Pause>, date: LocalDate): String? {
            val ask = owners.ifEmpty { listOf(bundleId) }.filter { o -> pauses.none { paused(it, o, date) } }
            return if (bundleId in ask) bundleId else ask.firstOrNull()
        }
    }

    /** 알림 쉬기(M10): bundleId가 null이면 모든 약. starts~ends(그날 포함)에는 회차를 만들지 않는다 */
    data class Pause(val bundleId: String?, val startsOn: LocalDate, val endsOn: LocalDate)

    /** 시간 묶음 쉬기(M10 '아침 묶음'): 시간 칸 또는 직접 시각 하나. 처방 묶음을 넘어 같은 때 약 모두 */
    data class TimePause(val slot: String?, val fixedTime: LocalTime?, val startsOn: LocalDate, val endsOn: LocalDate)

    /** weekdays: 월=1 … 일=64 비트 */
    data class Busy(val weekdays: Int, val start: LocalTime, val end: LocalTime)

    data class Occurrence(
        val id: String,
        val scheduleId: String,
        val bundleId: String,
        val localDate: LocalDate,
        val plannedAtMillis: Long,
        val slot: String?,
        val quiet: Boolean,
        val quietForced: Boolean
    )

    /** I-030: 일정을 만든 때보다 앞선 회차(등록 전 시각) — 화면 fromStart와 같은 규칙 */
    fun beforeMade(o: Occurrence, madeAt: Map<String, Long>): Boolean =
        madeAt[o.scheduleId]?.let { o.plannedAtMillis < it } ?: false

    val DEFAULT_LIFE_TIME: Map<String, LocalTime> = mapOf(
        "before_breakfast" to LocalTime.of(7, 30),
        "morning" to LocalTime.of(8, 0),
        "lunch" to LocalTime.of(12, 30),
        "dinner" to LocalTime.of(19, 0),
        "bedtime" to LocalTime.of(22, 0)
    )

    fun plan(
        date: LocalDate,
        zone: ZoneId,
        schedules: List<Schedule>,
        lifeTime: Map<String, LocalTime>,
        busy: List<Busy>,
        pauses: List<Pause> = emptyList(),
        timePauses: List<TimePause> = emptyList()
    ): List<Occurrence> = schedules
        .filter { !date.isBefore(it.startsOn) && (it.endsOn == null || !date.isAfter(it.endsOn)) }
        .filter { s -> s.askBundle(pauses, date) != null && runsOn(s, date) }
        .filter { s -> timePauses.none { paused(it, s, date) } }
        .mapNotNull { s ->
            val at = s.fixedTime ?: s.slot?.let { lifeTime[it] ?: DEFAULT_LIFE_TIME[it] } ?: return@mapNotNull null
            val forced = busy.any { inBusy(it, date.dayOfWeek, at) }
            Occurrence(
                id = Convert.occurrenceId(s.id, date.toString()),
                scheduleId = s.id,
                bundleId = s.askBundle(pauses, date) ?: s.bundleId,
                localDate = date,
                plannedAtMillis = date.atTime(at).atZone(zone).toInstant().toEpochMilli(),
                slot = s.slot,
                quiet = forced || s.alertMode == "quiet",
                quietForced = forced && s.alertMode != "quiet"
            )
        }
        .sortedBy { it.plannedAtMillis }

    /** 그날 이 일정이 도는가(서버 plan.runs_on · 화면 planner.ts와 같은 규칙) */
    fun runsOn(s: Schedule, date: LocalDate): Boolean {
        val since = java.time.temporal.ChronoUnit.DAYS.between(s.startsOn, date)
        val n = (s.repeatN ?: 1).coerceAtLeast(1)
        val bit = 1 shl (date.dayOfWeek.value - 1)
        return when (s.repeatKind) {
            "every_n_days" -> since % n == 0L
            "weekdays" -> (s.repeatWeekdays ?: 127) and bit != 0
            "every_n_weeks" -> {
                val days = s.repeatWeekdays ?: (1 shl (s.startsOn.dayOfWeek.value - 1))
                (since / 7) % n == 0L && days and bit != 0
            }
            "cycle_days" -> {
                val idx = (if (s.repeatN != null) since % n else since) + 1
                idx >= (s.repeatDayFrom ?: 1) && idx <= (s.repeatDayTo ?: 366)
            }
            "month_days" -> date.dayOfMonth >= (s.repeatDayFrom ?: 1) && date.dayOfMonth <= (s.repeatDayTo ?: 31)
            else -> true
        }
    }

    /** 토·일·공휴일(주말 · 공휴일 시각, MN7 CR-13). 목록은 서버 dana/holidays.py와 같다 */
    fun dayOff(date: LocalDate): Boolean = date.dayOfWeek.value >= 6 || date.toString() in HOLIDAYS

    val HOLIDAYS: Set<String> = setOf(
        "2026-01-01",
        "2026-02-16",
        "2026-02-17",
        "2026-02-18",
        "2026-03-01",
        "2026-03-02",
        "2026-05-01",
        "2026-05-05",
        "2026-05-24",
        "2026-05-25",
        "2026-06-03",
        "2026-06-06",
        "2026-07-17",
        "2026-08-15",
        "2026-08-17",
        "2026-09-24",
        "2026-09-25",
        "2026-09-26",
        "2026-10-03",
        "2026-10-05",
        "2026-10-09",
        "2026-12-25",
        "2027-01-01",
        "2027-02-06",
        "2027-02-07",
        "2027-02-08",
        "2027-02-09",
        "2027-03-01",
        "2027-05-01",
        "2027-05-03",
        "2027-05-05",
        "2027-05-13",
        "2027-06-06",
        "2027-07-17",
        "2027-07-19",
        "2027-08-15",
        "2027-08-16",
        "2027-09-14",
        "2027-09-15",
        "2027-09-16",
        "2027-10-03",
        "2027-10-04",
        "2027-10-09",
        "2027-10-11",
        "2027-12-25",
        "2027-12-27"
    )

    fun paused(p: Pause, bundleId: String, date: LocalDate): Boolean =
        (p.bundleId == null || p.bundleId == bundleId) && !date.isBefore(p.startsOn) && !date.isAfter(p.endsOn)

    /** 서버 plan.py · 화면 planner.ts와 같은 규칙. 둘 다 빈 줄은 아무것도 쉬지 않는다(알람이 울리는 쪽) */
    fun paused(p: TimePause, s: Schedule, date: LocalDate): Boolean {
        if (date.isBefore(p.startsOn) || date.isAfter(p.endsOn)) return false
        if (s.slot != null) return p.slot == s.slot
        return p.slot == null && p.fixedTime != null && p.fixedTime == s.fixedTime
    }

    fun inBusy(b: Busy, day: DayOfWeek, at: LocalTime): Boolean {
        val bit = 1 shl (day.value - 1)
        return b.weekdays and bit != 0 && !at.isBefore(b.start) && at.isBefore(b.end)
    }

    /** 알림 제목(B5 N1·K2). 때만 쓰고 약 이름은 넣지 않는다(R22). 아이 폰은 묻는 말 */
    fun title(slot: String?, child: Boolean = false): String {
        val time = when (slot) {
            "before_breakfast" -> "아침 식전 약"
            "morning" -> "아침 약"
            "lunch" -> "점심 약"
            "dinner" -> "저녁 약"
            "bedtime" -> "자기 전 약"
            else -> "약"
        }
        return if (child) "$time 먹었어요?" else "여남이: $time 시간이에요"
    }

    /** X5 10분 전 미리 알림 제목(약 이름 없음) */
    fun preTitle(slot: String?): String = title(slot, child = true).removeSuffix(" 먹었어요?").let { "10분 뒤 $it 시간이에요" }
}
