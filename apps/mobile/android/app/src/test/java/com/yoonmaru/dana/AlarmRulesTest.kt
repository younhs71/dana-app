package com.yoonmaru.dana

import com.yoonmaru.dana.dose.AlarmRules
import com.yoonmaru.dana.dose.RingRules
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
    fun `D-1226-09 폰 설정에서 고른 소리로 울리고 못 열면 기본, 무음을 고르면 소리 없음`() {
        assertEquals(listOf("고른 소리", "기본"), RingRules.sounds(true, "고른 소리", "기본"))
        assertEquals(listOf("기본"), RingRules.sounds(true, "기본", "기본"))
        assertEquals(emptyList<String>(), RingRules.sounds(true, null, "기본"))
        assertEquals(listOf("기본"), RingRules.sounds(false, null, "기본"))
    }
}
