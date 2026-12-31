package com.yoonmaru.dana.dose

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * 알림 판단 규칙 모음(순수 함수, JVM 단위 시험 대상). AlarmScheduler·Receivers는 여기 답대로 예약·울리기만 한다.
 * 규칙을 고칠 때는 이 파일과 AlarmRulesTest만 보면 되고, 안드로이드 기기 시험은 예약·울림 연결 확인으로 줄인다.
 */
object AlarmRules {
    /** 더 답할 것이 없는 회차 상태 */
    val FINAL: Set<String> = setOf("taken", "not_taken", "no_record")

    /** 예약 대상인가: 끝난 회차는 제외 */
    fun isOpen(status: String?): Boolean = status == null || status !in FINAL

    /** D-617-02: 알림 버튼은 답이 없거나 미룬 회차에만 쓴다 */
    fun buttonMayAnswer(status: String?): Boolean = status == null || status == "postponed"

    /** 울리는 순간: 답이 없으면 울림. 미룬 회차는 미룬 시각 알람에서만(다시 묻기 알람은 답이 아예 없을 때만) */
    fun shouldRing(status: String?, again: Boolean): Boolean = status == null || (status == "postponed" && !again)

    /** 본 알람 시각. 정각을 끄면 미리 알림 시각이 본 알람(미룬 회차는 미룬 시각 그대로) */
    fun mainAt(planned: Long, postponedAt: Long?, onTime: Boolean, preMs: Long): Long =
        if (!onTime && postponedAt == null) planned - preMs else planned

    /** 본 알람을 걸 것인가: 놓친 지 lateMs(설정 late_window_min) 안이면 늦게라도 한 번 울린다 */
    fun scheduleMain(at: Long, now: Long, lateMs: Long): Boolean = at >= now - lateMs

    /**
     * 4회차 시험(12/20): 지난 회차를 늦게 울리는 것은 그 시각에 한 번도 안 울렸을 때만(폰이 꺼져 있었음 등).
     * 이미 울린 회차를 앱을 열 때 · 저장할 때마다(다시 걸기) 또 울리지 않는다. 앞으로 올 시각은 늘 건다
     */
    fun lateRing(at: Long, now: Long, rang: Boolean): Boolean = at > now || !rang

    /**
     * 한 번에 걸어 두는 약 알람 수. 안드로이드는 앱마다 500개까지만 받고 넘으면 거절한다 →
     * 밤 정리 · 진료 · 다시 여쭤보기의 자리를 남기고 가까운 때부터 이만큼만 건다
     */
    const val MAX_ARMED = 400

    fun <T> nearest(all: List<T>, at: (T) -> Long): List<T> = all.sortedBy(at).take(MAX_ARMED)

    private const val AHEAD = 7L

    /**
     * 알람을 걸 날들. 밤늦은 약의 다시 묻기 · 미룬 알람은 자정을 넘겨 울린다 → 어제 회차도 본다.
     * 오늘부터만 보면 자정 뒤 첫 다시 걸기(앱 열기 · 받기)가 아직 안 울린 그 알람을 거둔다
     */
    fun days(today: LocalDate): List<LocalDate> = (-1L..AHEAD).map(today::plusDays)

    data class Stale(val cancel: List<Int>, val forget: List<Int>)

    /**
     * 다시 걸기 뒤 거둘 지난번 알람. [old] = (알람 번호, 울릴 때), [kept] = 이번에 건 번호.
     * 때가 막 지난 것은 취소하지 않고 줄만 지운다 — 폰이 지금 건네주는 중일 수 있다(울릴 때 답이 있는지 다시 본다)
     */
    fun stale(old: List<Pair<Int, Long>>, kept: Set<Int>, now: Long): Stale {
        val gone = old.filter { it.first !in kept }
        return Stale(gone.filter { it.second > now }.map { it.first }, gone.map { it.first })
    }

    /**
     * 너무 늦게 온 알람인가(D-1226-98). 폰 시각이 앞으로 크게 바뀌면 밀린 알람이 한꺼번에 온다 → 늦은 알람 시간을 넘긴 것은 울리지 않는다.
     * 정확한 알람을 허락하지 않은 폰([exact]=false)은 원래 1시간까지 늦게 올 수 있어 그만큼 더 기다린다. [at] 0 = 때를 모름(옛 알람)
     */
    fun tooLate(at: Long, now: Long, lateMs: Long, exact: Boolean): Boolean =
        at > 0L && now - at > lateMs + if (exact) 60_000L else 60 * 60_000L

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

    /** 어르신 화면 약 알림의 단추 '15분 뒤에' · '1시간 뒤에' */
    fun laterText(minutes: Int): String = if (minutes % 60 == 0) "${minutes / 60}시간 뒤에" else "${minutes}분 뒤에"

    /** 어르신 화면에서 본인이 적은, 세기가 기준 이상인 아픈 곳 기록([at] 적은 때 ms, [up] 서버가 받은 때 ms) */
    data class PainRecord(val id: String, val place: String, val at: Long, val up: Long = at)

    /** 다시 여쭤보기 [k]번째([at] 울릴 때 ms) */
    data class PainAsk(val record: String, val k: Int, val at: Long)

    /** '아직 아파요' 뒤 이 안에 같은 곳을 다시 적으면 이어 적은 것 */
    private const val FOLLOW_MS = 10 * 60_000L

    /**
     * E2rL 다시 여쭤보기: 처음 기록에서 [mins]분 뒤마다. 나아졌다고 했으면 없고, 답한 차례 뒤 것만 남는다.
     * '아직 아파요' 뒤에 이어 적은 기록에서는 새로 시작하지 않는다. 답한 때는 서버가 받은 때라, 인터넷 없이
     * 적어 함께 올라간 것은 받은 때끼리 견준다.
     * [answers]는 chat_message 열쇠('recheck:{기록}:{차례}' · 'recheck:{기록}:done')와 답한 때.
     * 화면(web data/elderCheck.ts)과 같은 규칙이라 같이 고친다
     */
    fun elderAsks(records: List<PainRecord>, answers: List<Pair<String, Long>>, mins: List<Int>): List<PainAsk> {
        val said = answers.mapNotNull { (key, at) ->
            key.split(':').takeIf { it.size == 3 }?.let { Triple(it[1], it[2], at) }
        }
        return records.filterNot { r ->
            records.any { first ->
                first.id != r.id &&
                    first.place == r.place &&
                    said.any { (id, turn, at) ->
                        id == first.id && turn != "done" && (r.at - at in 0..FOLLOW_MS || r.up - at in 0..FOLLOW_MS)
                    }
            }
        }.flatMap { r ->
            val turns = said.filter { it.first == r.id }.map { it.second }
            val last = turns.mapNotNull { it.toIntOrNull() }.maxOrNull() ?: 0
            if ("done" in turns) {
                emptyList()
            } else {
                mins.mapIndexed { i, m -> PainAsk(r.id, i + 1, r.at + m * 60_000L) }.filter { it.k > last }
            }
        }
    }

    /** K-01 하루 한 번 다시 거는 시각 */
    private val KEEP_TIME: LocalTime = LocalTime.of(3, 10)

    /** 다음 다시 걸기 시각. 지금이 바로 그 시각이면 내일(방금 울린 것을 또 걸지 않게) */
    fun nextKeepAt(now: Long, zone: ZoneId): Long {
        val local = Instant.ofEpochMilli(now).atZone(zone)
        val day = local.toLocalDate().plusDays(if (local.toLocalTime().isBefore(KEEP_TIME)) 0 else 1)
        return day.atTime(KEEP_TIME).atZone(zone).toInstant().toEpochMilli()
    }
}
