package com.yoonmaru.dana

import com.yoonmaru.dana.dose.NightRules
import com.yoonmaru.dana.dose.NightRules.Cared
import com.yoonmaru.dana.dose.NightRules.Subject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 밤 정리(S8a)를 누구 기록으로 울리나: 환자 혼자 · 환자+보호자 · 보호자 · 아이 폰 */
class NightRulesTest {
    private fun who(child: Boolean = false, cared: List<Cared> = emptyList(), was: Boolean = false) =
        NightRules.subject("me", child, cared, was)

    @Test
    fun `환자 폰은 혼자여도 보호자가 있어도 본인 기록`() {
        // 보호자가 이어져도 환자 폰에는 '내가 챙기는 사람'이 없다
        assertEquals(Subject("me", false), who())
    }

    @Test
    fun `보호자 폰은 챙기는 사람의 기록`() {
        assertEquals(Subject("kid", true), who(cared = listOf(Cared("kid", true))))
    }

    @Test
    fun `보기만 하는 보호자 · 아이 폰 · 챙길 가족이 없어진 보호자는 울리지 않는다`() {
        assertNull(who(cared = listOf(Cared("kid", false))))
        assertNull(who(child = true))
        assertNull(who(was = true))
    }

    @Test
    fun `여러 명이면 대신 적을 수 있는 첫 사람`() {
        assertEquals(Subject("b", true), who(cared = listOf(Cared("a", false), Cared("b", true), Cared("c", true))))
    }

    @Test
    fun `다 적은 날은 울리지 않는다`() {
        assertFalse(NightRules.due(0, 1))
        assertTrue(NightRules.due(1, 1))
        assertTrue(NightRules.due(0, 0))
    }

    @Test
    fun `보호자 폰이 세는 약은 지금 적을 수 있는데 안 적은 것`() {
        assertTrue(NightRules.missing(null, 100, false, 200))
        assertTrue(NightRules.missing("no_record", 100, false, 200))
        assertFalse(NightRules.missing("taken", 100, false, 200))
        assertFalse(NightRules.missing("not_taken", 100, false, 200))
        // 아직 안 온 시각 · 뒤로 미룬 약 · 등록 전 시각
        assertFalse(NightRules.missing(null, 300, false, 200))
        assertFalse(NightRules.missing("postponed", 300, false, 200))
        assertFalse(NightRules.missing(null, 100, true, 200))
    }

    @Test
    fun `글은 보호자 폰에만 이름이 붙는다`() {
        assertEquals("오늘 정리할 시간이에요", NightRules.title(null))
        assertEquals("하늘이 오늘 정리할 시간이에요", NightRules.title("하늘이"))
        assertEquals("약 기록이 없는 것 2개", NightRules.text(2))
        assertEquals("오늘 몸 상태 아직 없음", NightRules.text(0))
    }
}
