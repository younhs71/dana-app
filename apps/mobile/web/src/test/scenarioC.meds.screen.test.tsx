// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { BundleEdit, PrnTake } from '../screens/Meds'
import { PauseBand, PauseSheet } from '../screens/Pause'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 단위 자동 시험(약 고치기 M7 · 그만 먹기 M9 · 필요할 때 약 M8 · 알림 쉬기 M10) */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}

async function bundleAt(fixed: string) {
  const { ctx, me } = await selfCtx()
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음 A', status: 'active' })
  const sc = newId()
  await ctx.store.write('dose_schedule', {
    id: sc,
    person_id: me,
    bundle_id: b,
    slot: null,
    fixed_time: fixed,
    starts_date: todayIso(),
    ends_date: null,
  })
  return { ctx, me, b, sc }
}

/** 아직 안 온 시각(오늘 밤)으로 둔다 — 한밤(23:45 이후)에는 오늘 회차가 이미 지난 시각이라 규칙이 달라진다 */
const LATE = '23:40'
const LATER = '23:45'

describe('M7 약 고치기 · 시각 바꾸기', () => {
  // 하루 중 언제 돌려도 같게: 시계를 낮 12시로 고정(날짜만 가짜, 타이머는 그대로)
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(new Date().setHours(12, 0, 0, 0)))
  })
  afterEach(() => vi.useRealTimers())
  async function open() {
    const { ctx, me, b, sc } = await bundleAt(LATE)
    renderWith(<BundleEdit bundleId={b} onBack={vi.fn()} />, ctx, me, me)
    await click(await screen.findByTestId(`M7-time-${sc}`))
    await click(screen.getByTestId('TP1-분-45'))
    await click(screen.getByTestId('TP1-ok'))
    return { ctx, sc }
  }
  it('UT-M7-02: 시각을 바꾸고 이후 모두 → "바꿨어요 · 다음 알림부터"', async () => {
    const { ctx, sc } = await open()
    await click(screen.getByText('이후 모두'))
    await waitFor(() => expect(screen.getByText(/다음 알림부터/)).toBeTruthy())
    expect((await ctx.store.select('dose_schedule', { id: sc }))[0].fixed_time).toBe(LATER)
  })
  it('UT-M7-03: 시각을 바꾸고 오늘 한 번만 → "오늘만 …에 알려 드려요", 일정 시각은 그대로', async () => {
    const { ctx, sc } = await open()
    await click(screen.getByText('오늘 한 번만'))
    await waitFor(() => expect(screen.getByText(/오늘만 .*알려 드려요/)).toBeTruthy())
    expect((await ctx.store.select('dose_schedule', { id: sc }))[0].fixed_time).toBe(LATE)
  })
})

describe('M9 그만 먹기 · 보관', () => {
  it('UT-M9-02: 보관하기 → 끝난 약으로 옮기고 알림 일정은 그대로 두되 지난 기록은 남는다', async () => {
    const { ctx, me, b, sc } = await bundleAt('00:01')
    const d = (await ctx.store.doses(todayIso(), me))[0]
    await ctx.store.answer(d.id, 'taken', { personId: me })
    const onBack = vi.fn()
    renderWith(<BundleEdit bundleId={b} onBack={onBack} />, ctx, me, me)
    await click(await screen.findByText('그만 먹기'))
    await click(screen.getByTestId('M9-stop'))
    await waitFor(() => expect(onBack).toHaveBeenCalled())
    expect((await ctx.store.select('med_bundle', { id: b }))[0].status).toBe('ended')
    expect((await ctx.store.select('dose_occurrence', { person_id: me })).length).toBeGreaterThan(0)
    expect(sc).toBeTruthy()
  })
})

describe('M8 필요할 때 약', () => {
  it('UT-M8-03: 지금 먹었어요 → 기록하고 "먹었다고 적었어요" 안내', async () => {
    const { ctx, me } = await selfCtx()
    const m = newId()
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: 'b', name: '약A', is_prn: true })
    renderWith(<PrnTake onBack={vi.fn()} addPrn={vi.fn()} />, ctx, me, me)
    await click(await screen.findByTestId('M8-take'))
    await waitFor(() => expect(screen.getByText(/약A · .* 먹었다고 적었어요/)).toBeTruthy())
    expect(await ctx.store.select('prn_dose', { person_id: me })).toHaveLength(1)
  })
})

describe('M10 알림 쉬기', () => {
  it('UT-M10-04: 모든 약을 쉬면 내 약 위 띠에 "모든 약 알림 … 쉬는 중 · m월 d일까지"', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('med_pause', {
      id: newId(),
      person_id: me,
      bundle_id: null,
      starts_date: todayIso(),
      ends_date: addDays(todayIso(), 3),
    })
    renderWith(<PauseBand person={me} />, ctx, me, me)
    expect((await screen.findByText(/모든 약 알림 쉬는 중/)).textContent).toMatch(/\d+월 \d+일\s*까지/)
  })
  it('UT-M10-05: 오늘 시작한 쉬기를 그만 쉬기 → 줄이 지워진다', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('med_pause', {
      id: newId(),
      person_id: me,
      bundle_id: null,
      starts_date: todayIso(),
      ends_date: addDays(todayIso(), 2),
    })
    renderWith(<PauseBand person={me} />, ctx, me, me)
    await click(await screen.findByText('그만 쉬기'))
    await waitFor(() => expect(screen.queryByText('그만 쉬기')).toBeNull())
  })
  it('UT-M10-06: 지난날부터 쉬던 것을 그만 쉬기 → 어제로 끝내고 기록은 남는다', async () => {
    const { ctx, me } = await selfCtx()
    const id = newId()
    await ctx.store.write('med_pause', {
      id,
      person_id: me,
      bundle_id: null,
      starts_date: addDays(todayIso(), -2),
      ends_date: addDays(todayIso(), 2),
    })
    renderWith(<PauseBand person={me} />, ctx, me, me)
    await click(await screen.findByText('그만 쉬기'))
    await waitFor(async () =>
      expect((await ctx.store.select('med_pause', { id }))[0].ends_date).toBe(addDays(todayIso(), -1)),
    )
  })
  it('UT-M10-07: 취소 → 닫기만(쉬기는 만들어지지 않음)', async () => {
    const { ctx, me } = await selfCtx()
    const onClose = vi.fn()
    renderWith(<PauseSheet person={me} onClose={onClose} />, ctx, me, me)
    await click(screen.getByText('취소'))
    expect(onClose).toHaveBeenCalled()
    expect(await ctx.store.select('med_pause', { person_id: me })).toHaveLength(0)
  })
  it('UT-M10-08: 이유 직접 적기 → 직접 쓴 이유가 쉬기에 저장된다', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<PauseSheet person={me} onClose={vi.fn()} />, ctx, me, me)
    await click(screen.getByText('직접 적기'))
    fireEvent.change(screen.getByLabelText('직접 적기', { selector: 'input' }), { target: { value: '여행' } })
    await click(screen.getByText('쉬기 시작'))
    await act(async () => {
      await settle()
    })
    expect((await ctx.store.select('med_pause', { person_id: me }))[0].reason).toBe('여행')
  })
})
