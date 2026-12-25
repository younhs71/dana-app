package com.yoonmaru.dana.dose

import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId

/**
 * 알림 판단 규칙 모음(순수 함수, JVM 단위 시험 대상). AlarmScheduler·Receivers는 여기 답대로 예약·울리기만 한다.
 * 규칙을 고칠 때는 이 파일과 AlarmRulesTest만 보면 되고, 안드로이드 기기 시험은 예약·울림 연결 확인으로 줄인다.
 */
object AlarmRules {
    /** 더 답할 것이 없는 회차 상태 */
    val FINAL: Set<String> = setOf("taken", "not_taken", "no_record")

    /** 놓친 지 이 시간 안이면 늦게라도 한 번 울린다 */
    const val LATE_WINDOW_MS = 30 * 60 * 1000L

    /** 예약 대상인가: 끝난 회차는 제외 */
    fun isOpen(status: String?): Boolean = status == null || status !in FINAL

    /** D-617-02: 알림 버튼은 답이 없거나 미룬 회차에만 쓴다 */
    fun buttonMayAnswer(status: String?): Boolean = status == null || status == "postponed"

    /** 울리는 순간: 답이 없으면 울림. 미룬 회차는 미룬 시각 알람에서만(다시 묻기 알람은 답이 아예 없을 때만) */
    fun shouldRing(status: String?, again: Boolean): Boolean = status == null || (status == "postponed" && !again)

    /** 본 알람 시각. 정각을 끄면 미리 알림 시각이 본 알람(미룬 회차는 미룬 시각 그대로) */
    fun mainAt(planned: Long, postponedAt: Long?, onTime: Boolean, preMs: Long): Long =
        if (!onTime && postponedAt == null) planned - preMs else planned

    /** 본 알람을 걸 것인가 */
    fun scheduleMain(at: Long, now: Long): Boolean = at >= now - LATE_WINDOW_MS

    /**
     * 4회차 시험(12/20): 지난 회차를 늦게 울리는 것은 그 시각에 한 번도 안 울렸을 때만(폰이 꺼져 있었음 등).
     * 이미 울린 회차를 앱을 열 때 · 저장할 때마다(다시 걸기) 또 울리지 않는다. 앞으로 올 시각은 늘 건다
     */
    fun lateRing(at: Long, now: Long, rang: Boolean): Boolean = at > now || !rang

    /** 울린 기록 열쇠(미룬 회차는 미룬 시각마다 따로) */
    fun rangKey(occurrenceId: String, at: Long): String = "$occurrenceId@$at"

    /** 울린 기록은 최근 것만 남긴다 */
    const val RANG_KEEP = 60

    fun addRang(list: List<String>, key: String): List<String> = (list.filter { it != key } + key).takeLast(RANG_KEEP)

    /** 이미 지난 시각이면 1초 뒤로 */
    fun fireAt(at: Long, now: Long): Long = maxOf(at, now + 1_000)

    /** 정각도 켰을 때만 따로 거는 미리 알림 */
    fun scheduleExtraPre(
        preOn: Boolean,
        onTime: Boolean,
        postponedAt: Long?,
        planned: Long,
        preMs: Long,
        now: Long
    ): Boolean = preOn && onTime && postponedAt == null && planned - preMs > now

    /** 답이 없으면 정한 분 뒤 한 번 더 */
    fun scheduleAgain(againOn: Boolean, planned: Long, againMs: Long, now: Long): Boolean =
        againOn && planned + againMs > now

    /** K-01 하루 한 번 다시 거는 시각 */
    private val KEEP_TIME: LocalTime = LocalTime.of(3, 10)

    /** 다음 다시 걸기 시각. 지금이 바로 그 시각이면 내일(방금 울린 것을 또 걸지 않게) */
    fun nextKeepAt(now: Long, zone: ZoneId): Long {
        val local = Instant.ofEpochMilli(now).atZone(zone)
        val day = local.toLocalDate().plusDays(if (local.toLocalTime().isBefore(KEEP_TIME)) 0 else 1)
        return day.atTime(KEEP_TIME).atZone(zone).toInstant().toEpochMilli()
    }
}
