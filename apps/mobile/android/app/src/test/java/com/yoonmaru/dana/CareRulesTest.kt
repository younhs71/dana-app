package com.yoonmaru.dana

import com.yoonmaru.dana.dose.CareRules
import java.time.LocalDate
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CareRulesTest {
    private val zone = ZoneId.of("Asia/Seoul")
    private val today = LocalDate.of(2026, 12, 7)
    private val now = today.atTime(9, 30).atZone(zone).toInstant().toEpochMilli()

    private fun ms(day: LocalDate, h: Int, m: Int = 0) = day.atTime(h, m).atZone(zone).toInstant().toEpochMilli()

    @Test
    fun visitDefaultIsWeekAndDayBeforeAtEight() {
        val v = CareRules.Visit("v1", ms(today.plusDays(7), 10, 30), emptyList())
        val got = CareRules.plan(listOf(v), emptyList(), zone, now, Knobs.parse(null))
        assertEquals(listOf("visit:v1:week", "visit:v1:day"), got.map { it.key })
        assertEquals(ms(today, 20), got[0].at)
        assertEquals(ms(today.plusDays(6), 20), got[1].at)
        assertEquals("내일 진료가 있어요", got[1].title)
    }

    @Test
    fun morningOnlyWhenChosenAndBeforeVisit() {
        val early = CareRules.Visit("v2", ms(today.plusDays(2), 7, 30), listOf("morning"))
        val late = CareRules.Visit("v3", ms(today.plusDays(2), 11, 0), listOf("morning"))
        val got = CareRules.plan(listOf(early, late), emptyList(), zone, now, Knobs.parse(null)).map { it.key }
        assertEquals(listOf("visit:v3:am"), got)
    }

    @Test
    fun endingThreeOneZeroDaysAtNineAndNoPast() {
        val e = CareRules.Ending("b1", today.plusDays(1))
        val got = CareRules.plan(emptyList(), listOf(e), zone, now, Knobs.parse(null))
        // 3일 전(어제)은 지났다 · 오늘 9시도 지났다(지금 9:30) → 내일 9시 '오늘 떨어져요'만
        assertEquals(listOf("end:b1:${today.plusDays(1)}:0"), got.map { it.key })
        assertEquals(ms(today.plusDays(1), 9), got[0].at)
        assertTrue(got.none { it.title.contains("약A") })
    }

    @Test
    fun farFutureWaitsForLaterReschedule() {
        val v = CareRules.Visit("v4", ms(today.plusDays(30), 10), listOf("day"))
        assertTrue(CareRules.plan(listOf(v), emptyList(), zone, now, Knobs.parse(null)).isEmpty())
    }

    @Test
    fun settingsMoveTheEveningAndTheEndNotice() {
        val v = CareRules.Visit("v5", ms(today.plusDays(1), 10), listOf("day"))
        val e = CareRules.Ending("b2", today.plusDays(6))
        val knobs = Knobs.parse("""{"evening_hour": 19, "med_end_days_before": 5}""")
        val got = CareRules.plan(listOf(v), listOf(e), zone, now, knobs)
        assertEquals(ms(today, 19), got[0].at)
        assertEquals("약이 5일 뒤 떨어져요", got[1].title)
        assertEquals(ms(today.plusDays(1), 9), got[1].at)
    }
}
