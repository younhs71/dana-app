package com.yoonmaru.dana

import com.yoonmaru.dana.sync.ReleaseRules
import com.yoonmaru.dana.sync.ReleaseRules.Sent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** WDR-1 풀린 폰(D-1226-58): 서버의 답 → 올릴지 · 알림 글 · 다시 해 볼지 */
class ReleaseRulesTest {
    private fun answer(reason: String, upload: Boolean) =
        """{"code":"DEV0003","reason":"$reason","revoked_at":"2026-12-27T09:30:00Z","new_phone":null,"upload":$upload}"""

    @Test
    fun refusesTapsOnlyAfterTheMovedPhoneIsEmptied() {
        for (r in listOf("transfer", "account")) {
            assertTrue(r, ReleaseRules.tooLate(true, r))
            assertFalse(r, ReleaseRules.tooLate(false, r)) // 비우기 전에 누른 것은 적고 마지막으로 올린다
        }
        // 까닭 화면에서 [확인]을 누른 뒤(까닭 없음)와 스스로 초기화한 폰의 새 가입은 막지 않는다
        for (r in listOf(null, "erase", "unknown", "expired")) assertFalse(ReleaseRules.tooLate(true, r))
    }

    @Test
    fun uploadsOnlyWhenMovedAndAllowed() {
        assertTrue(ReleaseRules.mayUpload(answer("account", true)))
        assertTrue(ReleaseRules.mayUpload(answer("transfer", true)))
        assertFalse(ReleaseRules.mayUpload(answer("transfer", false)))
        // 지워진 사람 · 운영팀이 푼 폰은 서버가 된다고 해도 올리지 않는다
        for (r in listOf("erase", "guardian", "idle", "admin")) assertFalse(r, ReleaseRules.mayUpload(answer(r, true)))
        // 까닭을 안 주는 옛 서버 · 읽지 못한 답
        assertFalse(ReleaseRules.mayUpload("""{"code":"DEV0003"}"""))
        assertFalse(ReleaseRules.mayUpload(""))
    }

    @Test
    fun whyKeepsOnlyWhatTheScreenNeeds() {
        val why = ReleaseRules.why(answer("account", true))
        assertEquals(setOf("reason", "revoked_at"), why.keys().asSequence().toSet())
        assertEquals("unknown", ReleaseRules.why("<html>").getString("reason"))
    }

    @Test
    fun noticeSaysMovedOnlyWhenMoved() {
        assertEquals("새 폰으로 옮겼어요", ReleaseRules.notice("transfer").first)
        assertEquals("이 폰의 약 알람이 꺼졌어요", ReleaseRules.notice("erase").first)
        assertEquals("이 폰의 약 알람이 꺼졌어요", ReleaseRules.notice(null).first)
    }

    @Test
    fun retriesUntilTheServerAnswers() {
        assertEquals(Sent.RETRY, ReleaseRules.afterSend(null, true))
        assertEquals(Sent.RETRY, ReleaseRules.afterSend(503, true))
        assertEquals(Sent.MORE, ReleaseRules.afterSend(200, false))
        assertEquals(Sent.DONE, ReleaseRules.afterSend(200, true))
        assertEquals(Sent.REFUSED, ReleaseRules.afterSend(401, true))
    }
}
