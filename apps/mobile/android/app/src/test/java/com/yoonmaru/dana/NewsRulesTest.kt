package com.yoonmaru.dana

import com.yoonmaru.dana.push.NewsRules
import java.time.LocalTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NewsRulesTest {
    private val me = "00000000-0000-0000-0000-00000000000a"
    private val other = "00000000-0000-0000-0000-00000000000b"
    private val record = "00000000-0000-0000-0000-00000000000c"

    @Test
    fun alertGoesOnlyToTheGuardianItNames() {
        assertTrue(NewsRules.forMe("alert:risk:$record:$me", me))
        assertFalse(NewsRules.forMe("alert:risk:$record:$other", me))
        assertTrue(NewsRules.forMe("invite:ack:$record", me))
        assertTrue(NewsRules.forMe(null, me))
    }

    @Test
    fun newsBeforeTheFamilyLinkIsNotNotified() {
        assertFalse(NewsRules.afterLink(999, 1_000))
        assertTrue(NewsRules.afterLink(1_000, 1_000))
        assertTrue(NewsRules.afterLink(999, null)) // 전부터 이어져 있던 가족은 그대로
    }

    @Test
    fun quietHoursCrossMidnight() {
        val start = LocalTime.of(22, 0)
        val end = LocalTime.of(7, 0)
        assertTrue(NewsRules.quietAt(LocalTime.of(22, 0), start, end))
        assertTrue(NewsRules.quietAt(LocalTime.of(3, 0), start, end))
        assertFalse(NewsRules.quietAt(LocalTime.of(7, 0), start, end))
        assertFalse(NewsRules.quietAt(LocalTime.of(12, 0), start, end))
        assertTrue(NewsRules.quietAt(LocalTime.of(13, 0), LocalTime.of(12, 0), LocalTime.of(14, 0)))
        assertFalse(NewsRules.quietAt(LocalTime.of(12, 0), start, start))
    }

    @Test
    fun cheerTitleNamesTheSenderOnly() {
        assertEquals("엄마의 응원이 왔어요", NewsRules.cheerTitle("엄마"))
        assertEquals("가족의 응원이 왔어요", NewsRules.cheerTitle(null))
        assertEquals("가족의 응원이 왔어요", NewsRules.cheerTitle(" "))
    }
}
