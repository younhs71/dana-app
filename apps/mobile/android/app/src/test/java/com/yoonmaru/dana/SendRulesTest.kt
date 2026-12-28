package com.yoonmaru.dana

import com.yoonmaru.dana.sync.SendRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 보내는 동안 폰에서 또 고친 줄: 마지막에 누른 답이 사라지지 않아야 한다 */
class SendRulesTest {
    private val sent = """{"id":"o1","person_id":"p1","status":"postponed","moved_at":"2026-12-28T09:15:00Z"}"""

    @Test
    fun unchanged_isDone() {
        assertNull(SendRules.later("upsert", sent, "upsert", sent))
        // 칸 순서만 다른 것은 같은 것
        val shuffled = """{"status":"postponed","id":"o1","moved_at":"2026-12-28T09:15:00Z","person_id":"p1"}"""
        assertNull(SendRules.later("upsert", sent, "upsert", shuffled))
    }

    @Test
    fun answeredWhileSending_keepsOnlyNewFields() {
        val now = """{"id":"o1","person_id":"p1","status":"taken","moved_at":"2026-12-28T09:15:00Z",""" +
            """"taken_at":"2026-12-28T09:03:00Z"}"""
        val more = SendRules.later("upsert", sent, "upsert", now)!!
        assertEquals("taken", more.getString("status"))
        assertEquals("2026-12-28T09:03:00Z", more.getString("taken_at"))
        assertEquals("p1", more.getString("person_id"))
        assertTrue(!more.has("moved_at"))
    }

    @Test
    fun clearedField_isChange() {
        val now = """{"id":"o1","person_id":"p1","status":"postponed","moved_at":null}"""
        assertTrue(SendRules.later("upsert", sent, "upsert", now)!!.isNull("moved_at"))
    }

    @Test
    fun deletedWhileSending_isKept() {
        assertTrue(SendRules.later("upsert", sent, "delete", sent) != null)
    }
}
