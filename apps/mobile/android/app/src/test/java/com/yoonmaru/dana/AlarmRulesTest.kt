package com.yoonmaru.dana

import com.yoonmaru.dana.dose.AlarmRules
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
        assertTrue(AlarmRules.scheduleMain(now - 30 * min, now))
        assertFalse(AlarmRules.scheduleMain(now - 31 * min, now))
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
}
