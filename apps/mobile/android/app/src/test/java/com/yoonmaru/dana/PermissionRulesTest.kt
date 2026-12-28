package com.yoonmaru.dana

import com.yoonmaru.dana.bridge.PermissionRules
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** AT-WDR-O03vx-01: 알림을 두 번 거절한 폰에서 [켜기]를 누르면 폰 설정으로 간다 */
class PermissionRulesTest {
    @Test
    fun `두 번 거절한 뒤에는 창이 뜨지 않으니 설정을 연다`() {
        assertTrue(PermissionRules.blocked(on = false, before = false, after = false))
    }

    @Test
    fun `방금 거절한 사람은 설정으로 보내지 않는다`() {
        assertFalse(PermissionRules.blocked(on = false, before = false, after = true)) // 첫 번째 거절
        assertFalse(PermissionRules.blocked(on = false, before = true, after = false)) // 두 번째 거절
    }

    @Test
    fun `허락했으면 끝`() {
        assertFalse(PermissionRules.blocked(on = true, before = false, after = false))
        assertFalse(PermissionRules.blocked(on = true, before = true, after = false))
    }
}
