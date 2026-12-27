package com.yoonmaru.dana

import com.yoonmaru.dana.push.ClubRules
import com.yoonmaru.dana.push.OpenTarget
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** COM-6 모임 알림(명세 '모임 알림' 표) */
class ClubRulesTest {
    private val a = "club:0b1c2d3e-0000-4000-8000-000000000001"
    private val b = "club:0b1c2d3e-0000-4000-8000-000000000002"

    @Test
    fun linesAreFixedAndUnknownIsSilent() {
        assertEquals("모임에 새 이야기가 왔어요", ClubRules.line("talk"))
        assertEquals("다나에서 알려 드릴 것이 있어요", ClubRules.line("peer"))
        assertNull(ClubRules.line("later"))
        assertNull(ClubRules.line(null))
    }

    @Test
    fun chatterKeepsOneNotice() {
        assertEquals(ClubRules.id("talk", a), ClubRules.id("talk", b))
        assertNotEquals(ClubRules.id("talk", a), ClubRules.id("reply", a))
        assertNotEquals(ClubRules.id("held", a), ClubRules.id("held", b))
        assertTrue(ClubRules.isChatter("comment"))
        assertFalse(ClubRules.isChatter("lived"))
    }

    @Test
    fun targetIsOnlyANumber() {
        assertEquals(a, OpenTarget.valid(a))
        assertNull(OpenTarget.valid("club:"))
        assertNull(OpenTarget.valid("club:null"))
        assertNull(OpenTarget.valid("club:x');alert(1);('"))
    }
}
