package com.yoonmaru.dana

import com.yoonmaru.dana.push.OpenTarget
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** D-1225-03 알림이 가리키는 곳 · 읽은 알림 거두기 */
class OpenTargetTest {
    @Test
    fun `정해진 곳만 화면에 건넨다`() {
        val room = OpenTarget.room("0b1c2d3e-0000-4000-8000-000000000001")
        assertEquals(room, OpenTarget.valid(room))
        assertEquals("room:me", OpenTarget.valid(OpenTarget.MY_ROOM))
        assertEquals("news", OpenTarget.valid(OpenTarget.NEWS))
        assertEquals("night", OpenTarget.valid(OpenTarget.NIGHT))
        assertEquals("move", OpenTarget.valid(OpenTarget.MOVE))
        assertNull(OpenTarget.valid(null))
        assertNull(OpenTarget.valid("room:x');alert(1)//"))
        assertNull(OpenTarget.valid("https://example.com"))
    }

    @Test
    fun `그 일이 생긴 뒤에 본 것만 읽은 알림`() {
        assertTrue(OpenTarget.isRead(1_000, 1_000))
        assertTrue(OpenTarget.isRead(1_000, 2_000))
        assertFalse(OpenTarget.isRead(2_000, 1_000))
        assertFalse(OpenTarget.isRead(1_000, null))
        assertFalse(OpenTarget.isRead(0, 1_000))
    }
}
