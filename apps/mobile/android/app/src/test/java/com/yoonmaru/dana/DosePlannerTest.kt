package com.yoonmaru.dana

import com.yoonmaru.dana.dose.DoseActions
import com.yoonmaru.dana.dose.DosePlanner
import com.yoonmaru.dana.dose.DosePlanner.Busy
import com.yoonmaru.dana.dose.DosePlanner.Schedule
import com.yoonmaru.dana.sync.Convert
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DosePlannerTest {
    private val seoul = ZoneId.of("Asia/Seoul")
    private val fri = LocalDate.of(2026, 12, 4)
    private val sat = LocalDate.of(2026, 12, 5)
    private val morning = Schedule("s1", "b1", "morning", null, "sound", LocalDate.of(2026, 12, 1), null)
    private val fixed = Schedule("s2", "b2", null, LocalTime.of(14, 0), "sound", LocalDate.of(2026, 12, 1), null)

    @Test
    fun slotFollowsLifeTime_fixedStays() {
        val life = mapOf("morning" to LocalTime.of(7, 30))
        val occ = DosePlanner.plan(fri, seoul, listOf(fixed, morning), life, emptyList())
        assertEquals(listOf("s1", "s2"), occ.map { it.scheduleId })
        assertEquals(fri.atTime(7, 30).atZone(seoul).toInstant().toEpochMilli(), occ[0].plannedAtMillis)
        assertEquals(fri.atTime(14, 0).atZone(seoul).toInstant().toEpochMilli(), occ[1].plannedAtMillis)
        assertEquals(Convert.occurrenceId("s1", "2026-12-04"), occ[0].id)
    }

    @Test
    fun busyTimeForcesQuietOnWeekdaysOnly() {
        val school = Busy(weekdays = 31, start = LocalTime.of(9, 0), end = LocalTime.of(15, 0))
        val onFri = DosePlanner.plan(fri, seoul, listOf(fixed), emptyMap(), listOf(school)).single()
        assertTrue(onFri.quiet && onFri.quietForced)
        val onSat = DosePlanner.plan(sat, seoul, listOf(fixed), emptyMap(), listOf(school)).single()
        assertFalse(onSat.quiet)
    }

    @Test
    fun outsideScheduleRangeHasNoOccurrence() {
        val ended = morning.copy(endsOn = LocalDate.of(2026, 12, 3))
        assertTrue(DosePlanner.plan(fri, seoul, listOf(ended), emptyMap(), emptyList()).isEmpty())
        val later = morning.copy(startsOn = sat)
        assertTrue(DosePlanner.plan(fri, seoul, listOf(later), emptyMap(), emptyList()).isEmpty())
    }

    @Test
    fun pausedBundleHasNoOccurrence() {
        val pause = DosePlanner.Pause(morning.bundleId, fri, sat)
        assertTrue(DosePlanner.plan(fri, seoul, listOf(morning), emptyMap(), emptyList(), listOf(pause)).isEmpty())
        val other = DosePlanner.Pause("other", fri, sat)
        assertEquals(1, DosePlanner.plan(fri, seoul, listOf(morning), emptyMap(), emptyList(), listOf(other)).size)
        val all = DosePlanner.Pause(null, fri, fri)
        assertTrue(DosePlanner.plan(fri, seoul, listOf(morning), emptyMap(), emptyList(), listOf(all)).isEmpty())
        assertEquals(1, DosePlanner.plan(sat, seoul, listOf(morning), emptyMap(), emptyList(), listOf(all)).size)
    }

    /** M10 시간 묶음 쉬기: 같은 때 약은 처방 묶음을 넘어 모두 쉬고, 다른 때는 그대로 울린다 */
    @Test
    fun pausedTimeCell_acrossBundles() {
        val other = morning.copy(id = "s3", bundleId = "b9")
        val dinner = morning.copy(id = "s4", slot = "dinner")
        val list = listOf(morning, other, dinner, fixed)
        fun left(p: DosePlanner.TimePause, day: LocalDate = fri) =
            DosePlanner.plan(day, seoul, list, emptyMap(), emptyList(), emptyList(), listOf(p)).map { it.scheduleId }
        assertEquals(listOf("s2", "s4"), left(DosePlanner.TimePause("morning", null, fri, fri)))
        assertEquals(4, left(DosePlanner.TimePause("morning", null, fri, fri), sat).size)
        assertEquals(listOf("s1", "s3", "s4"), left(DosePlanner.TimePause(null, LocalTime.of(14, 0), fri, sat)))
        // 칸이 빈 줄은 아무것도 끄지 않는다
        assertEquals(4, left(DosePlanner.TimePause(null, null, fri, sat)).size)
    }

    /** 폰 DB: 새 표만 더해지면 사본을 비우지 않고, 꼭 있어야 하는 칸 · 색인이 바뀌면 예전처럼 비운다 */
    @Test
    fun schema_additions() {
        val a = "CREATE TABLE IF NOT EXISTS a (\n  id TEXT PRIMARY KEY\n)"
        val ix = "CREATE INDEX IF NOT EXISTS ix_a ON a (id)"
        val b = "CREATE TABLE IF NOT EXISTS b (id TEXT PRIMARY KEY)"
        val stored = mapOf("a" to a.replace("IF NOT EXISTS ", ""), "ix_a" to ix.replace("IF NOT EXISTS ", ""))
        val copies = setOf("a", "b")
        assertEquals(emptyList<String>(), Convert.additions(stored, listOf(a, ix, b), copies))
        assertNull(Convert.additions(stored, listOf(a.replace("KEY", "KEY,\n  x TEXT NOT NULL"), ix, b), copies))
        assertNull(Convert.additions(stored, listOf(a, ix.replace("(id)", "(x)"), b), copies))
        assertNull(Convert.additions(emptyMap(), listOf(a, ix, b), copies)) // 처음 깔았을 때
    }

    @Test
    fun titleHasNoMedicineName() {
        assertEquals("여남이: 아침 약 시간이에요", DosePlanner.title("morning"))
        assertEquals("저녁 약 먹었어요?", DosePlanner.title("dinner", child = true))
    }

    @Test
    fun specialRepeat_ut_mn321a() {
        val start = LocalDate.of(2026, 12, 1) // 화요일
        fun s(kind: String, n: Int? = null, wd: Int? = null, from: Int? = null, to: Int? = null) =
            Schedule("r", "b", "morning", null, "sound", start, null, kind, n, wd, from, to)
        assertTrue(DosePlanner.runsOn(s("every_n_days", 2), LocalDate.of(2026, 12, 3)))
        assertFalse(DosePlanner.runsOn(s("every_n_days", 2), LocalDate.of(2026, 12, 4)))
        assertTrue(DosePlanner.runsOn(s("weekdays", wd = 1 or 4), LocalDate.of(2026, 12, 7))) // 월
        assertFalse(DosePlanner.runsOn(s("weekdays", wd = 1 or 4), LocalDate.of(2026, 12, 8)))
        assertTrue(DosePlanner.runsOn(s("every_n_weeks", 2), LocalDate.of(2026, 12, 15)))
        assertFalse(DosePlanner.runsOn(s("every_n_weeks", 2), LocalDate.of(2026, 12, 8)))
        assertTrue(DosePlanner.runsOn(s("cycle_days", from = 10, to = 23), LocalDate.of(2026, 12, 10)))
        assertFalse(DosePlanner.runsOn(s("cycle_days", from = 10, to = 23), LocalDate.of(2026, 12, 9)))
        assertTrue(DosePlanner.runsOn(s("month_days", from = 10, to = 23), LocalDate.of(2027, 1, 23)))
        assertFalse(DosePlanner.runsOn(s("month_days", from = 10, to = 23), LocalDate.of(2027, 1, 24)))
        assertTrue(DosePlanner.dayOff(LocalDate.of(2026, 12, 25)))
        assertFalse(DosePlanner.dayOff(LocalDate.of(2026, 12, 24)))
    }

    /** D-617-02: 지난 알림 버튼은 답 없음·미룸에만 쓰이고, 이미 적힌 '먹었어요'·'안 먹어요'를 덮어쓰지 않는다 */
    @Test
    fun notificationButtons_neverOverwriteAnsweredDose() {
        assertTrue(DoseActions.notificationMayAnswer(null))
        assertTrue(DoseActions.notificationMayAnswer("postponed"))
        assertFalse(DoseActions.notificationMayAnswer("not_taken"))
        assertFalse(DoseActions.notificationMayAnswer("taken"))
    }

    /** D-634-02 · I-030: 8:01에 등록한 약의 8:00 회차는 알람을 걸지 않는다(오늘 목록에 없으니) */
    @Test
    fun alarm_skipsDoseBeforeScheduleMade() {
        val life = DosePlanner.DEFAULT_LIFE_TIME
        val o = DosePlanner.plan(fri, seoul, listOf(morning), life, emptyList()).single()
        val eight = o.plannedAtMillis
        assertTrue(DosePlanner.beforeMade(o, mapOf("s1" to eight + 60_000)))
        assertFalse(DosePlanner.beforeMade(o, mapOf("s1" to eight)))
        assertFalse(DosePlanner.beforeMade(o, mapOf("s1" to eight - 60_000)))
        assertFalse(DosePlanner.beforeMade(o, emptyMap()))
    }

    /** D-1226-54: 일정(묶음 b1)에 b1 · b2 약이 함께 — 한 묶음을 쉬어도 남은 약이 있으면 묻는다 */
    @Test
    fun sharedScheduleRingsWhileOneBundleIsNotPaused() {
        val shared = morning.copy(owners = listOf("b1", "b2"))
        fun ring(vararg paused: String): List<String> {
            val pauses = paused.map { DosePlanner.Pause(it, fri, fri) }
            return DosePlanner.plan(fri, seoul, listOf(shared), emptyMap(), emptyList(), pauses).map { it.bundleId }
        }
        assertEquals(listOf("b1"), ring())
        assertEquals(listOf("b2"), ring("b1"))
        assertEquals(listOf("b1"), ring("b2"))
        assertEquals(emptyList<String>(), ring("b1", "b2"))
    }
}
