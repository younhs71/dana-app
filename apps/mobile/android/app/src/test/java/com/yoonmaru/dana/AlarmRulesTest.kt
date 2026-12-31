package com.yoonmaru.dana

import com.yoonmaru.dana.dose.AlarmRules
import com.yoonmaru.dana.dose.BootRules
import com.yoonmaru.dana.dose.RingRules
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlarmRulesTest {
    private val min = 60_000L
    private val now = 1_000_000_000L

    @Test
    fun finalStatusesAreNotScheduled() {
        assertTrue(AlarmRules.isOpen(null))
        assertTrue(AlarmRules.isOpen("postponed"))
        for (s in listOf("taken", "not_taken", "no_record")) assertFalse(AlarmRules.isOpen(s))
    }

    @Test
    fun buttonOnlyAnswersOpenOrPostponed() {
        assertTrue(AlarmRules.buttonMayAnswer(null))
        assertTrue(AlarmRules.buttonMayAnswer("postponed"))
        assertFalse(AlarmRules.buttonMayAnswer("taken"))
        assertFalse(AlarmRules.buttonMayAnswer("not_taken"))
    }

    @Test
    fun ringOnlyWhenNoAnswer_againOnlyWhenNoAnswerAtAll() {
        assertTrue(AlarmRules.shouldRing(null, again = false))
        assertTrue(AlarmRules.shouldRing(null, again = true))
        assertTrue(AlarmRules.shouldRing("postponed", again = false))
        assertFalse(AlarmRules.shouldRing("postponed", again = true))
        assertFalse(AlarmRules.shouldRing("taken", again = false))
        assertFalse(AlarmRules.shouldRing("not_taken", again = true))
    }

    @Test
    fun mainAlarmMovesEarlierOnlyWhenOnTimeOffAndNotPostponed() {
        val planned = now + 60 * min
        assertEquals(planned, AlarmRules.mainAt(planned, null, onTime = true, preMs = 10 * min))
        assertEquals(planned - 10 * min, AlarmRules.mainAt(planned, null, onTime = false, preMs = 10 * min))
        assertEquals(planned, AlarmRules.mainAt(planned, planned, onTime = false, preMs = 10 * min))
    }

    @Test
    fun lateWindowIs30Minutes() {
        assertTrue(AlarmRules.scheduleMain(now - 30 * min, now, 30 * min))
        assertFalse(AlarmRules.scheduleMain(now - 31 * min, now, 30 * min))
        assertEquals(now + 1_000, AlarmRules.fireAt(now - 5 * min, now))
        assertEquals(now + 5 * min, AlarmRules.fireAt(now + 5 * min, now))
    }

    @Test
    fun extraPreAndAgainRules() {
        val planned = now + 60 * min
        assertTrue(AlarmRules.scheduleExtraPre(true, true, null, planned, 10 * min, now))
        assertFalse(AlarmRules.scheduleExtraPre(true, false, null, planned, 10 * min, now))
        assertFalse(AlarmRules.scheduleExtraPre(true, true, planned, planned, 10 * min, now))
        assertFalse(AlarmRules.scheduleExtraPre(true, true, null, now + 5 * min, 10 * min, now))
        assertTrue(AlarmRules.scheduleAgain(true, planned, 30 * min, now))
        assertFalse(AlarmRules.scheduleAgain(false, planned, 30 * min, now))
        assertFalse(AlarmRules.scheduleAgain(true, now - 60 * min, 30 * min, now))
    }

    @Test
    fun pastDoseRingsLateOnlyIfNeverRung() {
        // 4회차 시험: 13:00 알림이 앱을 열 때마다 13:15 · 13:16 ... 다시 울리던 것
        val at = now - 15 * min
        assertTrue(AlarmRules.lateRing(at, now, rang = false))
        assertFalse(AlarmRules.lateRing(at, now, rang = true))
        assertTrue(AlarmRules.lateRing(now + min, now, rang = true))
    }

    @Test
    fun rangListKeepsRecentAndPostponedTimesSeparately() {
        val a = AlarmRules.rangKey("occ", now)
        val b = AlarmRules.rangKey("occ", now + 10 * min)
        assertTrue(a != b)
        var list = emptyList<String>()
        list = AlarmRules.addRang(list, a)
        list = AlarmRules.addRang(list, a)
        assertEquals(listOf(a), list)
        repeat(AlarmRules.RANG_KEEP + 5) { list = AlarmRules.addRang(list, AlarmRules.rangKey("o$it", now)) }
        assertEquals(AlarmRules.RANG_KEEP, list.size)
        assertFalse(a in list)
    }

    @Test
    fun keepAlarmAlwaysPointsToNextDawn() {
        // K-01: 앱을 며칠 안 열어도 새벽마다 다음 다시 걸기가 이어진다
        val seoul = ZoneId.of("Asia/Seoul")
        fun at(day: Int, h: Int, m: Int) = ZonedDateTime.of(2026, 12, day, h, m, 0, 0, seoul).toInstant().toEpochMilli()
        assertEquals(at(25, 3, 10), AlarmRules.nextKeepAt(at(25, 3, 9), seoul))
        assertEquals(at(26, 3, 10), AlarmRules.nextKeepAt(at(25, 3, 10), seoul))
        assertEquals(at(26, 3, 10), AlarmRules.nextKeepAt(at(25, 22, 0), seoul))
        var t = at(20, 12, 0)
        for (day in 21..30) {
            t = AlarmRules.nextKeepAt(t, seoul)
            assertEquals(at(day, 3, 10), t)
        }
    }

    @Test
    fun ringModeDecidesSoundAndVibration() {
        // R-1220-05 2차: 앱이 직접 울릴 때도 FR-NTF-014 울리는 방식을 따른다
        assertTrue(RingRules.sound("sv") && RingRules.vibrate("sv"))
        assertTrue(!RingRules.sound("v") && RingRules.vibrate("v"))
        assertTrue(RingRules.sound("s") && !RingRules.vibrate("s"))
        assertTrue(RingRules.MAX_MS <= 3 * 60_000L) // shortService 3분 한도 안
    }

    @Test
    fun `D-1226-07 전체화면 알람이 띄운 화면은 울림을 멈추지 않고 사람이 열면 멈춘다`() {
        assertTrue(RingRules.stopOnOpen(null, 5_000))
        assertTrue(!RingRules.stopOnOpen(5_000, 5_000))
        assertTrue(!RingRules.stopOnOpen(5_000, 5_000 + RingRules.MAX_MS))
        assertTrue(RingRules.stopOnOpen(5_000, 5_001 + RingRules.MAX_MS))
        // 앱이 뒤에 켜져 있을 때(재시험 12/26 15:30): 울리기 시작한 바로 뒤의 신호는 2초 자리 잡은 뒤에 정한다
        assertEquals(RingRules.SETTLE_MS, RingRules.settleLeft(5_000, 5_000))
        assertEquals(RingRules.SETTLE_MS - 362, RingRules.settleLeft(5_000, 5_362))
        assertEquals(0L, RingRules.settleLeft(5_000, 5_000 + RingRules.SETTLE_MS))
        // 울린 적이 없거나 오래됐으면 기다리지 않는다(사람이 열면 바로 멈춤)
        assertEquals(0L, RingRules.settleLeft(null, 5_000))
        assertEquals(0L, RingRules.settleLeft(5_000, 4_000))
        // 화면이 꺼졌거나 잠긴 채 울리면 알람이 화면을 스스로 띄운다. 폰을 쓰는 중이면 여는 것은 사람이다
        assertTrue(RingRules.opensItself(screenOn = false, locked = true))
        assertTrue(RingRules.opensItself(screenOn = false, locked = false))
        assertTrue(RingRules.opensItself(screenOn = true, locked = true))
        assertTrue(!RingRules.opensItself(screenOn = true, locked = false))
    }

    @Test
    fun `D-1226-67 같은 시각 묶음이 둘이면 앞 알람이 띄운 화면을 사람이 연 것으로 보지 않는다`() {
        // S22 로그(12/28 01:20): 첫 알람이 화면을 켜고 302ms 뒤 둘째 알람이 울림(화면이 켜져 있어 스스로 띄우지 않음)
        val first = RingRules.openedOnStart(opens = true, before = null, now = 33_638)
        val second = RingRules.openedOnStart(opens = false, before = first, now = 33_940)
        assertTrue(!RingRules.stopOnOpen(second, 35_941))
        // 둘째가 다 울릴 때까지 이어지고, 그 뒤에 여는 것은 사람이다
        assertTrue(!RingRules.stopOnOpen(second, 33_940 + RingRules.MAX_MS))
        assertTrue(RingRules.stopOnOpen(second, 33_941 + RingRules.MAX_MS))
    }

    @Test
    fun `D-1226-67 묶음이 하나이거나 사람이 폰을 쓰는 중이면 전과 같다`() {
        // 화면이 꺼졌거나 잠김: 알람이 띄운 화면
        assertEquals(5_000L, RingRules.openedOnStart(opens = true, before = null, now = 5_000))
        // 폰을 쓰는 중이거나 전체화면을 껐음, 앞 알람 화면에서 사람이 나감(비워짐): 여는 것은 사람 → 멈춘다
        assertEquals(null, RingRules.openedOnStart(opens = false, before = null, now = 5_000))
        // 한참 전 알람(어제 아침 약 등)은 잇지 않는다
        assertEquals(null, RingRules.openedOnStart(opens = false, before = 5_000, now = 5_001 + RingRules.MAX_MS))
    }

    @Test
    fun `D-1226-09 폰 설정에서 고른 소리로 울리고 못 열면 기본, 무음을 고르면 소리 없음`() {
        assertEquals(listOf("고른 소리", "기본"), RingRules.sounds(true, "고른 소리", "기본"))
        assertEquals(listOf("기본"), RingRules.sounds(true, "기본", "기본"))
        assertEquals(emptyList<String>(), RingRules.sounds(true, null, "기본"))
        assertEquals(listOf("기본"), RingRules.sounds(false, null, "기본"))
    }

    private val asks = listOf(30, 60)
    private fun pain(id: String, at: Long, place: String = "head") = AlarmRules.PainRecord(id, place, at * min)
    private fun ask(id: String, k: Int, at: Long) = AlarmRules.PainAsk(id, k, at * min)

    @Test
    fun `E2rL 처음 기록에서 30분과 1시간, 답한 차례 뒤만 남고 나아졌으면 없다`() {
        val r = listOf(pain("a", 0))
        assertEquals(listOf(ask("a", 1, 30), ask("a", 2, 60)), AlarmRules.elderAsks(r, emptyList(), asks))
        assertEquals(listOf(ask("a", 2, 60)), AlarmRules.elderAsks(r, listOf("recheck:a:1" to 31 * min), asks))
        assertEquals(emptyList<Any>(), AlarmRules.elderAsks(r, listOf("recheck:a:2" to 61 * min), asks))
        assertEquals(emptyList<Any>(), AlarmRules.elderAsks(r, listOf("recheck:a:done" to 31 * min), asks))
        assertEquals(2, AlarmRules.elderAsks(r, listOf("recheck:b:done" to 31 * min, "recheck:x" to 0L), asks).size)
    }

    @Test
    fun `E2rL 아직 아파요 뒤에 이어 적은 기록에서는 새로 시작하지 않는다`() {
        val said = listOf("recheck:a:1" to 31 * min)
        val left = listOf(ask("a", 2, 60))
        assertEquals(left, AlarmRules.elderAsks(listOf(pain("b", 32), pain("a", 0)), said, asks))
        // 다른 곳 · 10분이 지나 따로 적은 것 · 답하기 전에 적은 것은 새 기록
        for (b in listOf(pain("b", 32, "leg"), pain("b", 42), pain("b", 30))) {
            assertEquals(left.size + 2, AlarmRules.elderAsks(listOf(b, pain("a", 0)), said, asks).size)
        }
    }

    @Test
    fun `E2rL 인터넷 없이 적은 기록은 적은 때부터 센다`() {
        // 0분에 적고 200분에 올라감. 31분에 답하고 32분에 이어 적은 것도 함께 올라감
        val first = AlarmRules.PainRecord("a", "head", 0, 200 * min)
        val next = AlarmRules.PainRecord("b", "head", 32 * min, 200 * min + 2)
        assertEquals(listOf(ask("a", 1, 30), ask("a", 2, 60)), AlarmRules.elderAsks(listOf(first), emptyList(), asks))
        val said = listOf("recheck:a:1" to 200 * min + 1)
        assertEquals(listOf(ask("a", 2, 60)), AlarmRules.elderAsks(listOf(next, first), said, asks))
    }

    @Test
    fun `D-1226-87 다시 걸기 뒤에는 이번에 안 건 것만 거두고, 막 지난 것은 취소하지 않는다`() {
        val old = listOf(1 to 500L, 2 to 2_000L, 3 to 3_000L)
        val got = AlarmRules.stale(old, setOf(3), now = 1_000L)
        assertEquals(listOf(2), got.cancel)
        assertEquals(listOf(1, 2), got.forget)
        assertEquals(emptyList<Int>(), AlarmRules.stale(old, setOf(1, 2, 3), now = 1_000L).forget)
    }

    @Test
    fun `D-1226-87 약이 아주 많아도 가까운 때부터 폰의 한도 안에서 건다`() {
        val many = (1L..600L).shuffled()
        assertEquals((1L..AlarmRules.MAX_ARMED).toList(), AlarmRules.nearest(many) { it })
        assertEquals(listOf(1L, 2L), AlarmRules.nearest(listOf(2L, 1L)) { it })
    }

    @Test
    fun `자정을 넘겨 울릴 어제 약의 알람도 다시 걸 때 남는다`() {
        val today = LocalDate.of(2026, 12, 29)
        assertEquals(LocalDate.of(2026, 12, 28), AlarmRules.days(today).first())
        assertEquals(LocalDate.of(2027, 1, 5), AlarmRules.days(today).last())
        // 23:50 약의 다시 묻기(15분 뒤 00:05)를 00:01에 다시 건다
        val planned = 0L
        assertTrue(AlarmRules.scheduleAgain(true, planned, 15 * 60_000L, 11 * 60_000L))
    }

    @Test
    fun `E2L 알림 단추의 분`() {
        assertEquals("15분 뒤에", AlarmRules.laterText(15))
        assertEquals("1시간 뒤에", AlarmRules.laterText(60))
    }

    @Test
    fun `D-1226-98 늦은 알람 시간을 넘겨 온 알람은 울리지 않는다`() {
        val late = 30 * 60_000L
        val now = 10 * 60 * 60_000L
        assertFalse(AlarmRules.tooLate(now - late, now, late, exact = true))
        assertTrue(AlarmRules.tooLate(now - late - 61_000L, now, late, exact = true))
        // 정확한 알람을 허락하지 않은 폰은 원래 1시간까지 늦을 수 있다
        assertFalse(AlarmRules.tooLate(now - 80 * 60_000L, now, late, exact = false))
        assertTrue(AlarmRules.tooLate(now - 91 * 60_000L, now, late, exact = false))
        // 때를 모르는 옛 알람은 그대로 울린다
        assertFalse(AlarmRules.tooLate(0L, now, late, exact = true))
    }

    @Test
    fun `D-1226-92 풀기 전 알람은 같은 시각을 하나로, 놓친 지 얼마 안 된 것부터 건다`() {
        val ring = { at: Long, quiet: Boolean -> BootRules.Ring(at, quiet) }
        val all = BootRules.merge(listOf(ring(200, true), ring(100, true), ring(200, false)))
        assertEquals(listOf(ring(100, true), ring(200, false)), all)
        assertEquals(all, BootRules.decode(BootRules.encode(all)))
        assertEquals(emptyList<BootRules.Ring>(), BootRules.decode(null))
        assertEquals(emptyList<BootRules.Ring>(), BootRules.decode(""))
        assertEquals(listOf(ring(200, false)), BootRules.pick(all, now = 250, lateMs = 100))
        val many = (1L..500L).map { ring(it, false) }
        assertEquals((1L..BootRules.MAX).toList(), BootRules.pick(many, now = 0, lateMs = 0).map { it.at })
    }
}
