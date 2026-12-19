package com.yoonmaru.dana.dose

import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * 진료 · 약 끝나기 전 폰 알림(알림 비교검토 v4.0 K-03, 희성님 12/19 22:38 승인).
 * 대화방 카드(SC14 · SC15)와 같은 날에, 앱을 열지 않아도 폰이 알린다. 순수 함수(JVM 단위 시험 대상).
 * 잠금 화면 · 알림에 병원 · 약 이름은 넣지 않는다(R22).
 */
object CareRules {
    data class Visit(val id: String, val startsAt: Long, val remind: List<String>)

    data class Ending(val bundleId: String, val endsOn: LocalDate)

    data class Note(val key: String, val at: Long, val title: String, val text: String)

    /** 진료 일주일 전 · 전날 알림 시각, 진료 당일 아침, 약 끝나기 전 알림 시각(아침 약 알람과 겹치지 않게 9시) */
    val EVENING: LocalTime = LocalTime.of(20, 0)
    val MORNING: LocalTime = LocalTime.of(8, 0)
    val END_AT: LocalTime = LocalTime.of(9, 0)

    /** 앞으로 이 기간 안의 것만 건다(약 알람과 같은 지평, 매일 다시 건다) */
    const val HORIZON_MS = 8L * 24 * 60 * 60 * 1000

    private const val VISIT_TEXT = "눌러서 보여 줄 한 장을 준비해요"
    private const val END_TEXT = "약을 더 받을지 확인해요"

    fun plan(visits: List<Visit>, endings: List<Ending>, zone: ZoneId, now: Long): List<Note> {
        val out = mutableListOf<Note>()
        fun at(day: LocalDate, time: LocalTime) = day.atTime(time).atZone(zone).toInstant().toEpochMilli()
        fun add(key: String, ms: Long, title: String, text: String) {
            if (ms > now && ms <= now + HORIZON_MS) out += Note(key, ms, title, text)
        }
        for (v in visits) {
            val day = java.time.Instant.ofEpochMilli(v.startsAt).atZone(zone).toLocalDate()
            // X8 알림 고르기: 비면 일주일 전만(SC14와 같게, 전날에도 한 번)
            val remind = v.remind.ifEmpty { listOf("week") }
            if ("week" in remind) add("visit:${v.id}:week", at(day.minusDays(7), EVENING), "진료가 일주일 남았어요", VISIT_TEXT)
            if ("day" in remind ||
                "week" in remind
            ) {
                add("visit:${v.id}:day", at(day.minusDays(1), EVENING), "내일 진료가 있어요", VISIT_TEXT)
            }
            val morning = at(day, MORNING)
            if ("morning" in remind && morning < v.startsAt) add("visit:${v.id}:am", morning, "오늘 진료가 있어요", VISIT_TEXT)
        }
        // SC15: 약 끝나는 날 3일 전 · 하루 전 · 당일(묶음마다)
        for (e in endings) {
            for ((d, title) in listOf(3L to "약이 3일 뒤 떨어져요", 1L to "약이 내일 떨어져요", 0L to "약이 오늘 떨어져요")) {
                add("end:${e.bundleId}:${e.endsOn}:$d", at(e.endsOn.minusDays(d), END_AT), title, END_TEXT)
            }
        }
        return out
    }
}
