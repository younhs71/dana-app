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
        val endsOn: LocalDate?
    )

    /** 알림 쉬기(M10): bundleId가 null이면 모든 약. starts~ends(그날 포함)에는 회차를 만들지 않는다 */
    data class Pause(val bundleId: String?, val startsOn: LocalDate, val endsOn: LocalDate)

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

    val DEFAULT_LIFE_TIME: Map<String, LocalTime> = mapOf(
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
        pauses: List<Pause> = emptyList()
    ): List<Occurrence> = schedules
        .filter { !date.isBefore(it.startsOn) && (it.endsOn == null || !date.isAfter(it.endsOn)) }
        .filter { s -> pauses.none { paused(it, s.bundleId, date) } }
        .mapNotNull { s ->
            val at = s.fixedTime ?: s.slot?.let { lifeTime[it] ?: DEFAULT_LIFE_TIME[it] } ?: return@mapNotNull null
            val forced = busy.any { inBusy(it, date.dayOfWeek, at) }
            Occurrence(
                id = Convert.occurrenceId(s.id, date.toString()),
                scheduleId = s.id,
                bundleId = s.bundleId,
                localDate = date,
                plannedAtMillis = date.atTime(at).atZone(zone).toInstant().toEpochMilli(),
                slot = s.slot,
                quiet = forced || s.alertMode == "quiet",
                quietForced = forced && s.alertMode != "quiet"
            )
        }
        .sortedBy { it.plannedAtMillis }

    fun paused(p: Pause, bundleId: String, date: LocalDate): Boolean =
        (p.bundleId == null || p.bundleId == bundleId) && !date.isBefore(p.startsOn) && !date.isAfter(p.endsOn)

    fun inBusy(b: Busy, day: DayOfWeek, at: LocalTime): Boolean {
        val bit = 1 shl (day.value - 1)
        return b.weekdays and bit != 0 && !at.isBefore(b.start) && at.isBefore(b.end)
    }

    /** 알림 제목(B5 N1·K2). 때만 쓰고 약 이름은 넣지 않는다(R22). 아이 폰은 묻는 말 */
    fun title(slot: String?, child: Boolean = false): String {
        val time = when (slot) {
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
