package com.yoonmaru.dana

import com.yoonmaru.dana.sync.MoveRules
import com.yoonmaru.dana.sync.ReleaseRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** WDR-2 두 단계 옮기기: 새 폰이 알람을 거는 때 · 이전 폰에 묻는 알림(N5j) · 알람 상태 알리기 */
class MoveRulesTest {
    private val now = 1_000_000_000L

    @Test
    fun `마치기를 누르고 10분이 지났는데 아직 옮기는 중이라면 걸어 둔 알람을 거둔다`() {
        assertFalse(MoveRules.armedOver(null, now))
        assertFalse(MoveRules.armedOver(now, now))
        assertFalse(MoveRules.armedOver(now - 599_999, now))
        assertTrue(MoveRules.armedOver(now - 600_000, now))
        // 폰 시계를 뒤로 돌려도 걸린 채 남지 않는다
        assertTrue(MoveRules.armedOver(now + 60_000, now))
    }

    @Test
    fun `같은 물음은 한 번만, 앱을 보고 있으면 알리지 않는다`() {
        assertTrue(MoveRules.askNew("t1", null, front = false))
        assertTrue(MoveRules.askNew("t2", "t1", front = false))
        assertFalse(MoveRules.askNew("t1", "t1", front = false))
        assertFalse(MoveRules.askNew("t1", null, front = true))
        assertFalse(MoveRules.askNew(null, null, front = false))
    }

    @Test
    fun `알람 상태는 바뀌었거나 하루가 지났을 때만 알린다`() {
        assertTrue(MoveRules.reportDue("a", null, null, now))
        assertFalse(MoveRules.reportDue("a", "a", now - 1_000, now))
        assertTrue(MoveRules.reportDue("b", "a", now - 1_000, now))
        assertTrue(MoveRules.reportDue("a", "a", now - 86_400_000L, now))
    }

    @Test
    fun `마치지 않은 새 폰은 까닭만 적고 기록은 올리지 않는다`() {
        val body = """{"code":"DEV0003","reason":"expired","upload":false}"""
        assertEquals("expired", ReleaseRules.why(body).getString("reason"))
        assertFalse(ReleaseRules.mayUpload(body))
        assertTrue(ReleaseRules.neverRang("expired"))
        assertTrue(ReleaseRules.neverRang("refused"))
        assertFalse(ReleaseRules.neverRang("transfer"))
    }
}
