// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { todayIso, newId } from '../data/store'
import { serverSupport } from '../data/support'
import { NightClose } from '../screens/Body'
import { Onboarding } from '../screens/Onboarding'
import { SeverityHelp } from '../ui/SeverityHelp'
import { makeCtx, renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 6차(그 밖): 인트로 이동 · 아픈 정도 설명 · 밤 정리 · 오프라인 도움말 */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const press = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const back = () => press(screen.getByRole('button', { name: '뒤로' }))

describe('O03a · O03b 이동', () => {
  async function toO03a() {
    renderWith(<Onboarding onDone={vi.fn()} />, makeCtx())
    for (const id of ['O00-next', 'O01-next', 'O02-next']) await tap(id)
    await press(screen.getByText('기존 사용자이신가요?'))
    await tap('O03-next')
    await tap('O03g-move')
    await tap('O03g-next')
    expect(at()).toBe('O03a')
  }
  it('UT-O03a-V02 · UT-O03a-V06: 번호 칸은 숫자 자판, ‹ 는 이전 화면으로', async () => {
    await toO03a()
    expect(screen.getByTestId('O03a-code').getAttribute('inputmode')).toBe('numeric')
    await back()
    expect(at()).toBe('O03g')
  })
  it('UT-O03b-V02 · UT-O03b-V03: ‹ 는 O03a로, "처음부터 시작하기"는 O03으로', async () => {
    await toO03a()
    await tap('O03a-no-old')
    expect(at()).toBe('O03b')
    await back()
    expect(at()).toBe('O03a')
    await tap('O03a-no-old')
    await press(screen.getByText('처음부터 시작하기'))
    expect(at()).toBe('O03')
  })
})

describe('아픈 정도 설명 창', () => {
  it('UT-S1i-V01: 1~5가 약함 · 중간 · 심함 · 매우 심함 · 극심, 단계마다 설명, 닫기', async () => {
    renderWith(<SeverityHelp />, makeCtx())
    await press(screen.getByText('ⓘ 단계 보기'))
    const items = Array.from(screen.getByTestId('S1i').querySelectorAll('li'))
    expect(items.map((li) => li.querySelector('b')!.textContent)).toEqual([
      '1 약함',
      '2 중간',
      '3 심함',
      '4 매우 심함',
      '5 극심',
    ])
    for (const li of items) expect(li.querySelector('small')!.textContent!.length).toBeGreaterThan(0)
    await press(screen.getByRole('button', { name: '닫기', hidden: false }))
    expect(screen.queryByTestId('S1i')).toBeNull()
  })
  it('UT-K6i-V01: 아이 폰 설명 창 "얼마나 아파?" — 얼굴 3단계와 쉬운 말', async () => {
    renderWith(<SeverityHelp kid />, makeCtx())
    await press(screen.getByText('ⓘ 단계 보기'))
    expect(screen.getByText('얼마나 아파?')).toBeTruthy()
    const items = screen.getByTestId('K6i').querySelectorAll('li')
    expect(items).toHaveLength(3)
    for (const li of items) {
      expect(li.querySelector('img')).toBeTruthy()
      expect(li.textContent).not.toContain('눈물')
    }
  })
})

describe('밤 정리 · 도움말', () => {
  it('IT-R-123E: 낮에 두통을 적은 날은 "아픈 곳 없었어요"를 고를 수 없고 적은 것이 그대로', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_name: '머리',
      severity: 3,
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: me,
    })
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await act(async () => void (await settle(60)))
    expect((screen.getAllByTestId('S8-no-pain')[0] as HTMLButtonElement).disabled).toBe(true)
    expect(await ctx.store.select('no_symptom_day', { person_id: me })).toHaveLength(0)
    expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1)
  })
  it('UT-X11-03: 연결이 없어도 자주 묻는 질문은 폰에 받아 둔 내용으로 열린다', async () => {
    const item = { id: 'f1', category: 'start', question: '어떻게 시작해요?', answer: '약부터 적어요' }
    localStorage.setItem('dana.faq', JSON.stringify({ at: '2026-12-20T00:00:00Z', items: [item] }))
    const offline = serverSupport(async () => Promise.reject(new Error('offline')))
    expect((await offline.faq()).map((f) => f.question)).toEqual(['어떻게 시작해요?'])
  })
})
