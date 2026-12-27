// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { BundleEdit } from '../screens/Meds'
import { MyMeds } from '../screens/MyMeds'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 3차(내 약 M6 · 약 고치기 M7 · 그만 먹기 M9): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
async function bundleOf(
  ctx: Ctx,
  me: string,
  fixed: string | null,
  extra: { slot?: string | null; ends?: string | null } = {},
) {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음 A', status: 'active' })
  const m = newId()
  await ctx.store.write('medication', {
    id: m,
    person_id: me,
    bundle_id: b,
    name: '약A',
    amount: 1,
    unit: '정',
    source: 'manual',
    prescribed_date: todayIso(),
    days_supply: 30,
  })
  const sc = newId()
  await ctx.store.write('dose_schedule', {
    id: sc,
    person_id: me,
    bundle_id: b,
    slot: extra.slot ?? null,
    fixed_time: fixed,
    starts_date: todayIso(),
    ends_date: extra.ends ?? null,
  })
  await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id: sc, medication_id: m, amount: 1 })
  return { b, m, sc }
}
const myMeds = () => <MyMeds tab={vi.fn()} addMed={vi.fn()} open={vi.fn()} editTime={vi.fn()} prn={vi.fn()} />

describe('M6 내 약', () => {
  it('UT-M6-02 · IT-R-004E: 약이 없으면 "먹는 중" 빈 상태', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(myMeds(), ctx, me, me)
    await settle()
    expect(screen.getByText(/아직 적은 약이 없어요/)).toBeTruthy()
  })
  it('UT-M6-03 · IT-R-004E: 끝난 약이 없으면 "끝난 약" 빈 상태', async () => {
    const { ctx, me } = await selfCtx()
    await bundleOf(ctx, me, '08:00')
    renderWith(myMeds(), ctx, me, me)
    await settle()
    await click(screen.getByRole('tab', { name: /끝난 약/ }))
    expect(screen.getByText('끝난 약이 없어요')).toBeTruthy()
  })
  it('UT-M6-04: 때 표시는 생활 시간 시각, fixed_time이 있으면 그 시각', async () => {
    const { ctx, me } = await selfCtx()
    await bundleOf(ctx, me, '09:40', { slot: null })
    // 아침(slot)은 생활 시간 칸(08:00)을 따른다
    await bundleOf(ctx, me, null, { slot: 'morning' })
    renderWith(myMeds(), ctx, me, me)
    await settle()
    const cards = screen.getAllByTestId('M6-card').map((c) => c.textContent ?? '')
    expect(cards.some((t) => t.includes('9:40'))).toBe(true)
    expect(cards.some((t) => t.includes('8:00'))).toBe(true)
  })
  it('UT-M6-06: 끝난 약 카드를 누르면 그 묶음 고치기(open)로', async () => {
    const { ctx, me } = await selfCtx()
    const { b } = await bundleOf(ctx, me, '08:00')
    await ctx.store.write('med_bundle', { id: b, status: 'ended' })
    const open = vi.fn()
    renderWith(<MyMeds tab={vi.fn()} addMed={vi.fn()} open={open} editTime={vi.fn()} prn={vi.fn()} />, ctx, me, me)
    await settle()
    await click(screen.getByRole('tab', { name: /끝난 약/ }))
    await click(screen.getByText('묶음 A').closest('button') as HTMLElement)
    expect(open).toHaveBeenCalledWith(b)
  })
})

describe('M7 약 고치기', () => {
  // 하루 중 언제 돌려도 같게: 시계를 낮 12시로 고정(날짜만 가짜, 타이머는 그대로)
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(new Date().setHours(12, 0, 0, 0)))
  })
  afterEach(() => vi.useRealTimers())
  const edit = (b: string) => <BundleEdit bundleId={b} onBack={vi.fn()} />
  it('UT-M7-04 · IT-R-006E: 오늘 그 때에 이미 답했으면 "오늘 한 번만" → 안내', async () => {
    const { ctx, me } = await selfCtx()
    const { b, sc } = await bundleOf(ctx, me, '12:10')
    const d = (await ctx.store.doses(todayIso(), me))[0]
    await ctx.store.answer(d.id, 'taken', { personId: me })
    renderWith(edit(b), ctx, me, me)
    await click(await screen.findByTestId(`M7-time-${sc}`))
    await click(screen.getByTestId('TP1-step-30'))
    await click(screen.getByTestId('TP1-ok'))
    await click(screen.getByText('오늘 한 번만'))
    await waitFor(() => expect(screen.getByText('오늘 이 때는 이미 답했거나 없어요')).toBeTruthy())
    // 일정은 그대로
    expect((await ctx.store.select('dose_schedule', { id: sc }))[0].fixed_time).toBe('12:10')
  })
  it('UT-M7-05 · IT-R-006E: 고른 시각이 이미 지났으면 "오늘 한 번만" → 안내', async () => {
    const { ctx, me } = await selfCtx()
    const { b, sc } = await bundleOf(ctx, me, '12:10')
    renderWith(edit(b), ctx, me, me)
    await click(await screen.findByTestId(`M7-time-${sc}`))
    await click(screen.getByTestId('TP1-step--30'))
    await click(screen.getByTestId('TP1-ok'))
    await click(screen.getByText('오늘 한 번만'))
    await waitFor(() => expect(screen.getByText(/지난 시각이에요/)).toBeTruthy())
    // 일정은 그대로
    expect((await ctx.store.select('dose_schedule', { id: sc }))[0].fixed_time).toBe('12:10')
  })
  it('UT-M7-06: 조용한 알림으로 → 안내, 저장됨', async () => {
    const { ctx, me } = await selfCtx()
    const { b, sc } = await bundleOf(ctx, me, '12:10')
    renderWith(edit(b), ctx, me, me)
    await click(await screen.findByRole('button', { name: '조용한 알림' }))
    await waitFor(() => expect(screen.getByText('조용한 알림으로 바꿨어요')).toBeTruthy())
    expect((await ctx.store.select('dose_schedule', { id: sc }))[0].alert_mode).toBe('quiet')
  })
  it('UT-M7-07: 소리 알람으로 → 안내, 저장됨', async () => {
    const { ctx, me } = await selfCtx()
    const { b, sc } = await bundleOf(ctx, me, '12:10')
    await ctx.store.write('dose_schedule', { id: sc, alert_mode: 'quiet' })
    renderWith(edit(b), ctx, me, me)
    await click(await screen.findByRole('button', { name: '소리 알람' }))
    await waitFor(() => expect(screen.getByText('소리 알람으로 바꿨어요')).toBeTruthy())
    expect((await ctx.store.select('dose_schedule', { id: sc }))[0].alert_mode).toBe('sound')
  })
  it('UT-M7-08: 양 바뀐 이력이 "약 · 양 바뀜" 줄로 보임', async () => {
    const { ctx, me } = await selfCtx()
    const { b, m } = await bundleOf(ctx, me, '12:10')
    await ctx.store.write('med_change', {
      id: newId(),
      person_id: me,
      bundle_id: b,
      medication_id: m,
      kind: 'dose',
      on_date: todayIso(),
    })
    renderWith(edit(b), ctx, me, me)
    await settle()
    expect(screen.getByText('바뀐 이력')).toBeTruthy()
    expect(screen.getByText(/약A · 양 바뀜/)).toBeTruthy()
  })
  it('UT-M7-09: 없는 묶음 id로 열면 오류 없이 빈 "약 고치기" 화면', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(edit('nope'), ctx, me, me)
    await settle()
    expect(screen.getByText('약 고치기')).toBeTruthy()
  })
})

describe('M9 그만 먹기', () => {
  it('UT-M9-01: 그만 먹기 → 시트에 보관 설명 · 보관하기 · 그만둘래요', async () => {
    const { ctx, me } = await selfCtx()
    const { b } = await bundleOf(ctx, me, '12:10')
    renderWith(<BundleEdit bundleId={b} onBack={vi.fn()} />, ctx, me, me)
    await click(await screen.findByText('그만 먹기'))
    expect(screen.getByText(/지우지 않고/)).toBeTruthy()
    expect(screen.getByTestId('M9-stop').textContent).toMatch(/보관하기/)
    expect(screen.getByRole('button', { name: '그만둘래요' })).toBeTruthy()
  })
  it('UT-M9-03 · IT-R-008E: 그만둘래요 → 변화 없음', async () => {
    const { ctx, me } = await selfCtx()
    const { b } = await bundleOf(ctx, me, '12:10')
    renderWith(<BundleEdit bundleId={b} onBack={vi.fn()} />, ctx, me, me)
    await click(await screen.findByText('그만 먹기'))
    await click(screen.getByRole('button', { name: '그만둘래요' }))
    expect(screen.queryByTestId('M9-stop')).toBeNull()
    expect((await ctx.store.select('med_bundle', { id: b }))[0].status).toBe('active')
  })
  it('UT-M9-04: 끝난 약 → 다시 먹기 시작 → 먹는 중으로, 알림 다시', async () => {
    const { ctx, me } = await selfCtx()
    const { b, sc } = await bundleOf(ctx, me, '12:10', { ends: addDays(todayIso(), -1) })
    await ctx.store.write('med_bundle', { id: b, status: 'ended' })
    renderWith(<BundleEdit bundleId={b} onBack={vi.fn()} />, ctx, me, me)
    await click(await screen.findByRole('button', { name: '다시 먹기 시작' }))
    await waitFor(() => expect(screen.getByText(/알림도 다시 와요/)).toBeTruthy())
    expect((await ctx.store.select('med_bundle', { id: b }))[0].status).toBe('active')
    expect((await ctx.store.select('dose_schedule', { id: sc }))[0].ends_date).toBeNull()
  })
})

describe('통합(남은 양 · 한 장 메모)', () => {
  it('IT-R-016E: 남은 양 정보가 없으면 내 약에 남은 양 띠가 없고 오류도 없음', async () => {
    const { ctx, me } = await selfCtx()
    const { m } = await bundleOf(ctx, me, '08:00')
    await ctx.store.write('medication', { id: m, days_supply: null, ends_date: null })
    renderWith(myMeds(), ctx, me, me)
    await settle()
    expect(screen.getAllByTestId('M6-card').length).toBe(1)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
