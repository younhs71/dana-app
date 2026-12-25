package com.yoonmaru.dana

import com.yoonmaru.dana.sync.TokenLoss
import com.yoonmaru.dana.sync.TokenLoss.Action
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** IDN-2 C1 · C6: 토큰을 잃어도 '새 사람'이 되지 않고 안 보낸 기록을 지우지 않는다. 페르소나와 무관(이 폰의 사람 하나) */
class TokenLossTest {
    @Test
    fun lostOnlyWhenPersonExistedAndNotRevoked() {
        // 환자 혼자 · 보호자 · 아이 폰 모두 '이 폰의 사람'이 있으면 분실로 적는다
        assertEquals("p1", TokenLoss.markLost("p1", revoked = false, alreadyLost = null))
        // 처음 설치(사람 없음)는 분실이 아니다
        assertNull(TokenLoss.markLost(null, revoked = false, alreadyLost = null))
        // 서버가 푼 폰(새 폰으로 옮김 · 운영자 해제 · 모두 지우기)은 지금처럼 새로 시작(O00r)
        assertNull(TokenLoss.markLost("p1", revoked = true, alreadyLost = null))
        // 분실 중에 또 잃어도 처음 잃은 사람을 지킨다
        assertEquals("p1", TokenLoss.markLost(null, revoked = false, alreadyLost = "p1"))
        assertEquals("p1", TokenLoss.markLost("p2", revoked = true, alreadyLost = "p1"))
    }

    @Test
    fun holdKeepsEverythingWhileLost() {
        // 토큰 잃고 새 기기: 서버엔 사람 없음 → 지우지 않고 멈춤(예전엔 wipe로 outbox까지 지움)
        assertEquals(Action.HOLD, TokenLoss.afterMe(null, "p1", "p1"))
    }

    @Test
    fun revokedOrErasedStillWipes() {
        // 분실 표시 없이 사람이 사라짐 = 서버가 거둠(기록 모두 지우기 · 해제) → 지금처럼 비움
        assertEquals(Action.WIPE, TokenLoss.afterMe(null, "p1", null))
    }

    @Test
    fun freshPhoneIsIdleThenRuns() {
        assertEquals(Action.IDLE, TokenLoss.afterMe(null, null, null))
        // 첫 사람이 생김(OGN) · 평소
        assertEquals(Action.RUN, TokenLoss.afterMe("p1", null, null))
        assertEquals(Action.RUN, TokenLoss.afterMe("p1", "p1", null))
    }

    @Test
    fun sameAccountRestoreResumesAndSendsKeptRows() {
        // Google로 쓰던 기록 불러오기 · 옮기기로 같은 사람에 돌아옴 → 분실 표시 지우고 안 보낸 기록을 올림
        assertEquals(Action.RESUME, TokenLoss.afterMe("p1", "p1", "p1"))
    }

    @Test
    fun otherPersonSwitchesButKeepsOutbox() {
        // 분실 뒤 다른 사람이 됨 · 분실 없이 사람이 바뀜(AC2 '예전 기록으로 돌아가기') → 사본만 비우고 안 보낸 기록은 보관
        assertEquals(Action.SWITCH, TokenLoss.afterMe("p2", "p1", "p1"))
        assertEquals(Action.SWITCH, TokenLoss.afterMe("p2", "p1", null))
        assertEquals(Action.SWITCH, TokenLoss.afterMe("p2", null, "p1"))
    }
}
