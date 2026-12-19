// @vitest-environment jsdom
import { act, fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { memorySupport, setSupport } from '../data/support'
import { AskNew, BugReport, FaqList, FaqView, HelpHome } from '../screens/Help'
import { OFF, makeCtx, renderWith } from './render'

/** 시나리오 연결 2차(도움·문의 X10 · X11 · X12 · X13): 시험 제목에 시나리오 ID를 둔다 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null

async function mom() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me }
}
afterEach(() => setSupport(memorySupport()))

describe('X10 도움 · 문의', () => {
  it('UT-X10-02: 찾기 칸에 낱말을 쓰고 보내면 X11 찾기(search)로 그 낱말이 간다', async () => {
    const { ctx, me } = await mom()
    const search = vi.fn()
    renderWith(<HelpHome onBack={vi.fn()} search={search} faq={vi.fn()} ask={vi.fn()} bug={vi.fn()} />, ctx, me)
    await settle()
    fireEvent.change(byId('X10-search')!, { target: { value: '알림' } })
    await act(async () => {
      fireEvent.submit(byId('X10-search')!.closest('form')!)
    })
    expect(search).toHaveBeenCalledWith('알림')
  })
  it('UT-X10-03: 세 줄 각각 → X11 · X12 · X13으로 가고 뒤로 X10', async () => {
    const { ctx, me } = await mom()
    const [faq, ask, bug, back] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()]
    renderWith(<HelpHome onBack={back} search={vi.fn()} faq={faq} ask={ask} bug={bug} />, ctx, me)
    await settle()
    for (const id of ['X10-faq', 'X10-ask', 'X10-bug']) fireEvent.click(byId(id)!)
    expect([faq, ask, bug].map((f) => f.mock.calls.length)).toEqual([1, 1, 1])
    await act(async () => {
      fireEvent.click(document.querySelector('[aria-label="뒤로"]') as HTMLElement)
    })
    expect(back).toHaveBeenCalled()
  })
})

describe('X11 자주 묻는 질문 · X12 새로 묻기 · X13 오류 신고', () => {
  it('UT-X11-02: 없는 낱말 찾기 → "맞는 질문이 없어요"(앱 문구) + 묻고 답하기로 가는 길', async () => {
    const { ctx, me } = await mom()
    const ask = vi.fn()
    renderWith(<FaqList onBack={vi.fn()} open={vi.fn()} ask={ask} />, ctx, me)
    await settle()
    fireEvent.change(byId('X11-search')!, { target: { value: '쀍쀍쀍' } })
    expect(byId('X11-empty')!.textContent).toContain('맞는 질문이 없어요')
    fireEvent.click(byId('X11-ask')!)
    expect(ask).toHaveBeenCalled()
  })
  it('UT-X11-04: 도움이 됐어요를 눌러도 한 번만 셈(두 번째는 눌린 상태로 버튼이 사라짐)', async () => {
    const s = memorySupport()
    setSupport(s)
    const fb = vi.spyOn(s, 'feedback')
    const { ctx, me } = await mom()
    renderWith(<FaqView id="alarm-silent" onBack={vi.fn()} alarm={vi.fn()} ask={vi.fn()} bug={vi.fn()} />, ctx, me)
    await settle()
    fireEvent.click(byId('X11a-helpful')!)
    expect(byId('X11a-helpful')).toBeNull()
    expect(byId('X11a-voted')).not.toBeNull()
    expect(fb).toHaveBeenCalledTimes(1)
  })
  it('UT-X12-01: 분류를 안 고르고 보내기 → 보내기 꺼짐', async () => {
    const { ctx, me } = await mom()
    renderWith(<AskNew onBack={vi.fn()} sent={vi.fn()} />, ctx, me)
    await settle()
    fireEvent.change(byId('X12a-body')!, { target: { value: '내용만 적음' } })
    expect(byId('X12a-send')!.matches(OFF)).toBe(true)
  })
  it('UT-X12-02: 제목 비움 → 분류와 내용이 있으면 보내기 켜짐(제목은 안 골라도 됨)', async () => {
    const { ctx, me } = await mom()
    renderWith(<AskNew onBack={vi.fn()} sent={vi.fn()} />, ctx, me)
    await settle()
    fireEvent.click(byId('X12a-cat-alarm')!)
    fireEvent.change(byId('X12a-body')!, { target: { value: '알림이 늦어요' } })
    expect(byId('X12a-send')!.matches(OFF)).toBe(false)
    expect((byId('X12a-title') as unknown as HTMLInputElement).value).toBe('')
  })
  it('UT-X12-03: 내용은 1,000자까지(칸이 1,000자에서 막고 글자 수를 보여 줌)', async () => {
    const { ctx, me } = await mom()
    renderWith(<AskNew onBack={vi.fn()} sent={vi.fn()} />, ctx, me)
    await settle()
    const body = byId('X12a-body') as unknown as HTMLTextAreaElement
    expect(body.maxLength).toBe(1000)
    fireEvent.change(body, { target: { value: '가'.repeat(30) } })
    expect(document.body.textContent).toContain('30 / 1,000')
  })
  it('UT-X13-01: 분류를 안 고르고 보내기 → 보내기 꺼짐', async () => {
    const { ctx, me } = await mom()
    renderWith(<BugReport onBack={vi.fn()} sent={vi.fn()} />, ctx, me)
    await settle()
    fireEvent.change(byId('X13-body')!, { target: { value: '화면이 멈춰요' } })
    expect(byId('X13-send')!.matches(OFF)).toBe(true)
  })
})
