package com.yoonmaru.dana.dose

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
    ): Boolean =
        preOn && onTime && postponedAt == null && planned - preMs > now

    /** 답이 없으면 정한 분 뒤 한 번 더 */
    fun scheduleAgain(againOn: Boolean, planned: Long, againMs: Long, now: Long): Boolean =
        againOn && planned + againMs > now
}
