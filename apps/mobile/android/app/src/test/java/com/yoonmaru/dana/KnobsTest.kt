package com.yoonmaru.dana

import com.yoonmaru.dana.push.InviteNews
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class KnobsTest {
    private val default = Knobs(30, 10, listOf(5, 10, 15, 30), listOf(15, 30, 60), 20, 8, 3, 90)

    @Test
    fun missingBrokenOrOutOfRangeFallsBackToTheOldValues() {
        assertEquals(default, Knobs.parse(null))
        assertEquals(default, Knobs.parse("망가진 글"))
        val bad = """{"late_window_min": 0, "later_minutes": "10분", "pre_mins_choices": [10, 10],
            "again_mins_choices": [15, 999], "evening_hour": 9, "care_horizon_days": 1, "phone_keep_days": 1,
            "risk_adult_from": 9, "elder_recheck_choices": [5, 60], "handover_retry_days": 0}"""
        assertEquals(default, Knobs.parse(bad))
    }

    @Test
    fun goodValuesAreUsed() {
        val got = Knobs.parse(
            """{"late_window_min": 60, "later_minutes": 5, "pre_mins_choices": [20, 5],
            "risk_adult_from": 3, "elder_recheck_choices": [90], "handover_retry_days": 3}"""
        )
        val want = default.copy(
            lateWindowMin = 60,
            laterMinutes = 5,
            preMins = listOf(5, 20),
            riskFrom = 3,
            elderAskMins = listOf(90),
            handoverRetryDays = 3
        )
        assertEquals(want, got)
    }

    @Test
    fun savedMinutesStayOrMoveToTheNearestChoice() {
        assertEquals(15, Knobs.pick(15, listOf(5, 10, 15, 30), 10))
        assertEquals(10, Knobs.pick(null, listOf(5, 10, 15, 30), 10))
        assertEquals(20, Knobs.pick(15, listOf(5, 20, 40), 10))
        assertEquals(10, Knobs.pick(15, listOf(10, 20), 10))
    }

    @Test
    fun onlyInvitesThatStillNeedAnAnswerAreNews() {
        val a = "00000000-0000-0000-0000-00000000000a"
        val b = "00000000-0000-0000-0000-00000000000b"
        val c = "00000000-0000-0000-0000-00000000000c"
        assertEquals(a, InviteNews.idOf("invite:in:$a"))
        assertEquals(b, InviteNews.idOf("invite:ack:$b"))
        assertNull(InviteNews.idOf("alert:visit:$a"))
        assertNull(InviteNews.idOf(null))
        val inbox = """{"incoming": [{"invite_id": "$a"}], "waiting": [],
            "sent": [{"invite_id": "$b", "state": "confirm"}, {"invite_id": "$c", "state": "waiting"}]}"""
        assertEquals(setOf(a, b), InviteNews.live(inbox))
    }
}
