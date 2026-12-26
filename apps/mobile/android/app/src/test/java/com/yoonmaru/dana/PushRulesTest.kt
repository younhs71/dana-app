package com.yoonmaru.dana

import com.yoonmaru.dana.push.PushRules
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PushRulesTest {
    @Test
    fun `D-1226-17 사람이 막 정해지거나 바뀐 폰만 바로 등록한다`() {
        // 아직 사람이 없는 폰(인트로)은 등록할 수 없다
        assertFalse(PushRules.due(null, null, null, 0))
        // 초대를 수락해 막 연결됨 · 다른 사람이나 새 기기 열쇠로 바뀜
        assertTrue(PushRules.due(null, "mom|1", null, 0))
        assertTrue(PushRules.due("me|1", "mom|1", null, 0))
        assertTrue(PushRules.due("mom|1", "mom|2", null, 0))
        // 환자 혼자 · 이미 등록된 폰은 동기화마다 다시 보내지 않는다
        assertFalse(PushRules.due("me|1", "me|1", null, 0))
    }

    @Test
    fun `D-1226-17 등록이 안 됐으면 30초 뒤에 다시 한다`() {
        assertFalse(PushRules.due(null, "mom|1", 1_000, 1_000 + PushRules.RETRY_MS - 1))
        assertTrue(PushRules.due(null, "mom|1", 1_000, 1_000 + PushRules.RETRY_MS))
    }
}
