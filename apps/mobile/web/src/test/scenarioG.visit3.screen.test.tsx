// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays, monthDay } from '../app/time'
import { newId, todayIso } from '../data/store'
import { VisitEdit, VisitSheet } from '../screens/Visit'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 3차(진료 일정 X8 · 보여 줄 한 장 X9): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const type = async (el: HTMLElement, value: string) => {
  await act(async () => {
    fireEvent.change(el, { target: { value } })
  })
}
const visitAt = async (ctx: Ctx, person: string, date: string, extra: Record<string, unknown> = {}) => {
  const id = newId()
  await ctx.store.write('visit', { id, person_id: person, starts_at: `${date}T10:00:00+09:00`, ...extra })
  return id
}
const visits = async (ctx: Ctx, person: string) =>
  (await ctx.store.select('visit', { person_id: person })).filter((v) => !v.deleted_at)

describe('X8 진료 일정', () => {
  it('UT-X8-03: 알림 "하루 전"을 켜고 저장하면 remind에 day가 들어감', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<VisitEdit visitId={null} onDone={vi.fn()} />, ctx, me, me)
    await settle()
    await click(screen.getByRole('button', { name: '하루 전' }))
    await click(screen.getByRole('button', { name: '저장' }))
    await waitFor(async () => expect((await visits(ctx, me)).length).toBe(1))
    expect(String((await visits(ctx, me))[0].remind)).toContain('day')
  })
  it('UT-X8-04: 병원 칸이 공백뿐이면 null로 저장', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<VisitEdit visitId={null} onDone={vi.fn()} />, ctx, me, me)
    await settle()
    await type(screen.getByLabelText('병원'), '   ')
    await click(screen.getByRole('button', { name: '저장' }))
    await waitFor(async () => expect((await visits(ctx, me)).length).toBe(1))
    expect((await visits(ctx, me))[0].hospital).toBeNull()
  })
  it('UT-X8-05: 지우기 → 지울게요 → 목록에서 사라짐', async () => {
    const { ctx, me } = await selfCtx()
    const id = await visitAt(ctx, me, addDays(todayIso(), 5))
    renderWith(<VisitEdit visitId={id} onDone={vi.fn()} />, ctx, me, me)
    await settle()
    await click(screen.getByTestId('X8-remove'))
    await click(screen.getByTestId('X8-remove-yes'))
    await waitFor(async () => expect((await visits(ctx, me)).length).toBe(0))
  })
  it('UT-X8-06 · IT-R-070E: 없는 진료 id로 열면 오류 없이 빈 화면', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<VisitEdit visitId="nope" onDone={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByText('진료 일정')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
  })
  it('UT-X8-07 · IT-R-070E: 날짜를 비우면 저장이 막히고 안내가 보임', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<VisitEdit visitId={null} onDone={vi.fn()} />, ctx, me, me)
    await settle()
    await type(screen.getByLabelText('날짜'), '')
    expect((screen.getByRole('button', { name: '저장' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('날짜와 시각을 골라 주세요')).toBeTruthy()
  })
  it('UT-X8-08: 날짜 칸을 지우고 저장하려 해도 저장되지 않고 안내(예외 없음)', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<VisitEdit visitId={null} onDone={vi.fn()} />, ctx, me, me)
    await settle()
    await type(screen.getByLabelText('날짜'), '')
    await click(screen.getByRole('button', { name: '저장' }))
    expect((await visits(ctx, me)).length).toBe(0)
    expect(screen.getByText('날짜와 시각을 골라 주세요')).toBeTruthy()
  })
})

describe('X9 보여 줄 한 장', () => {
  it('UT-X9-02 · IT-R-073E: 기록이 없으면 아픈 곳 · 약 모두 "기록이 없어요"', async () => {
    const { ctx, me } = await selfCtx()
    const id = await visitAt(ctx, me, addDays(todayIso(), 3))
    renderWith(<VisitSheet visitId={id} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getAllByText('기록이 없어요').length).toBe(2)
  })
  it('UT-X9-03: 기간은 지난 진료 다음 날부터 오늘(이번 진료가 앞이면 그날)까지', async () => {
    const { ctx, me } = await selfCtx()
    const prev = addDays(todayIso(), -10)
    await visitAt(ctx, me, prev)
    const id = await visitAt(ctx, me, addDays(todayIso(), 3))
    renderWith(<VisitSheet visitId={id} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('X9-range').textContent).toContain(
      `이번: ${monthDay(addDays(prev, 1))} ~ ${monthDay(todayIso())} · 10일 (지난 진료 다음 날부터)`,
    )
  })
  it('UT-X9-04: 전체 화면으로 → 글자 1.25배, 뒤로 → 일반 화면', async () => {
    const { ctx, me } = await selfCtx()
    const id = await visitAt(ctx, me, addDays(todayIso(), 3))
    renderWith(<VisitSheet visitId={id} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    await click(screen.getByRole('button', { name: '전체 화면으로' }))
    const full = document.querySelector('.sheet-full') as HTMLElement
    expect(full.style.fontSize).toBe('1.25em')
    await click(screen.getByLabelText('뒤로'))
    expect(document.querySelector('.sheet-full')).toBeNull()
    // D-1226-24: 전체 화면으로는 진한 주 단추, PDF · 공유는 흰 단추
    expect(screen.getByRole('button', { name: '전체 화면으로' }).className).toContain('primary')
    expect(screen.getByRole('button', { name: 'PDF · 공유' }).className).not.toContain('primary')
  })
  it('UT-X9-06: "도움 됐나요" 네 → "알려 주셔서 고마워요", 답이 저장됨', async () => {
    const { ctx, me } = await selfCtx()
    const id = await visitAt(ctx, me, addDays(todayIso(), 3))
    renderWith(<VisitSheet visitId={id} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    await click(screen.getByRole('button', { name: '네' }))
    expect(await screen.findByText('알려 주셔서 고마워요')).toBeTruthy()
    expect((await ctx.store.select('visit_sheet', { visit_id: id }))[0].helpful).toBe(true)
  })
  it('UT-X9-07: 알림 쉰 기간이 겹치면 "알림 쉼: 모든 약 · 기간"', async () => {
    const { ctx, me } = await selfCtx()
    const id = await visitAt(ctx, me, addDays(todayIso(), 3))
    await ctx.store.write('med_pause', {
      id: newId(),
      person_id: me,
      starts_date: addDays(todayIso(), -3),
      ends_date: addDays(todayIso(), -1),
    })
    renderWith(<VisitSheet visitId={id} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByText(/알림 쉼: 모든 약 ·/)).toBeTruthy()
  })
  it('UT-X9-08: 보호자가 적은 기록은 "적은 이 · 본인 n · 보호자가 대신 m"에 따로 셈', async () => {
    const { ctx, me } = await selfCtx()
    const id = await visitAt(ctx, me, addDays(todayIso(), 3))
    const place = newId()
    const rec = (by: string) => ({
      id: newId(),
      person_id: me,
      place_id: place,
      place_name: '머리',
      local_date: todayIso(),
      severity: 2,
      entered_by: by,
    })
    await ctx.store.write('symptom_record', rec(me))
    await ctx.store.write('symptom_record', rec('guardian-x'))
    renderWith(<VisitSheet visitId={id} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('X9-writers').textContent).toMatch(/^적은 이 · 본인 1 · .+ 대신 1$/)
  })
})

describe('통합(진료 뒤 메모 · 한 장 피드백)', () => {
  it('IT-R-074N: 지난 진료에 적은 메모가 다음 진료 한 장에 "지난 진료 때 들은 말"로 보임', async () => {
    const { ctx, me } = await selfCtx()
    const past = await visitAt(ctx, me, addDays(todayIso(), -7))
    renderWith(<VisitEdit visitId={past} memo onDone={vi.fn()} />, ctx, me, me)
    await settle()
    await type(screen.getByLabelText('진료 뒤 메모'), '짠 음식 줄이기')
    await click(screen.getByRole('button', { name: '저장' }))
    await waitFor(async () => expect((await visits(ctx, me))[0].memo).toBe('짠 음식 줄이기'))
    cleanup()
    const next = await visitAt(ctx, me, addDays(todayIso(), 5))
    renderWith(<VisitSheet visitId={next} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('X9-prev-memo').textContent).toContain('짠 음식 줄이기')
  })
  it('IT-R-132E: 한 장 피드백은 한 번 누르면 끝(두 번째 누름이 없음), 마지막 값 하나만 저장', async () => {
    const { ctx, me } = await selfCtx()
    const id = await visitAt(ctx, me, addDays(todayIso(), 3))
    renderWith(<VisitSheet visitId={id} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    await click(screen.getByRole('button', { name: '네' }))
    expect(await screen.findByText('알려 주셔서 고마워요')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '아니요' })).toBeNull()
    expect((await ctx.store.select('visit_sheet', { visit_id: id })).length).toBe(1)
  })
})
