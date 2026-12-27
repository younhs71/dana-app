// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { currentItems } from '../data/medPeriod'
import { newId, todayIso } from '../data/store'
import { SelfFirstCard } from '../screens/HomeFirst'
import { TimeEdit } from '../screens/MedEdit'
import { PauseBand, PauseSheet } from '../screens/Pause'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** M10 알림 쉬기 · M7 끌어서 다른 묶음으로: 처방 묶음이 아니라 아침 · 저녁 같은 시간 묶음(B4 v4.94) */

const flush = () => act(async () => await settle())
const today = () => todayIso()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 27, 7, 0))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function bundle(ctx: Ctx, me: string, name = '묶음') {
  const id = newId()
  await ctx.store.write('med_bundle', { id, person_id: me, kind: 'bundle', name, status: 'active' })
  return id
}
async function sched(ctx: Ctx, me: string, b: string, cell: object, more: object = {}) {
  const id = newId()
  await ctx.store.write('dose_schedule', {
    id,
    person_id: me,
    bundle_id: b,
    slot: null,
    fixed_time: null,
    meal: 'after',
    alert_mode: 'sound',
    starts_date: addDays(today(), -10),
    ends_date: null,
    ...cell,
    ...more,
  })
  return id
}
async function med(ctx: Ctx, me: string, b: string, name: string, schedules: string[]) {
  const id = newId()
  await ctx.store.write('medication', { id, person_id: me, bundle_id: b, name, amount: 1, unit: '정' })
  for (const schedule_id of schedules)
    await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id, medication_id: id, amount: 1 })
  return id
}
async function world() {
  const { ctx, me } = await selfCtx()
  for (const [slot, at_time] of [
    ['morning', '08:00'],
    ['dinner', '19:00'],
  ])
    await ctx.store.write('life_time', { id: newId(), person_id: me, slot, at_time })
  const b1 = await bundle(ctx, me, '12/20 받은 약')
  const b2 = await bundle(ctx, me, '12/21 받은 약')
  const am = await sched(ctx, me, b1, { slot: 'morning' })
  const am2 = await sched(ctx, me, b2, { slot: 'morning' })
  const pm = await sched(ctx, me, b1, { slot: 'dinner' })
  const a = await med(ctx, me, b1, 'A약', [am])
  const c = await med(ctx, me, b1, 'C약', [am, pm])
  await med(ctx, me, b2, 'B약', [am2])
  return { ctx, me, b1, b2, am, am2, pm, a, c }
}
type W = Awaited<ReturnType<typeof world>>
const onDay = async (w: W, day = today()) =>
  (await w.ctx.store.doses(day, w.me)).map((d) => d.slot ?? d.plannedAt.slice(11, 16))
const press = async (el: HTMLElement) => {
  fireEvent.click(el)
  await flush()
}

describe('M10 시간 묶음 알림 쉬기', () => {
  it('UT-M10-28: 칩은 모든 약 · 아침 묶음 · 저녁 묶음(처방 이름 아님)이고, 아침을 쉬면 처방이 달라도 아침만 쉰다', async () => {
    const w = await world()
    const r = renderWith(<PauseSheet person={w.me} onClose={vi.fn()} />, w.ctx, w.me, w.me)
    await flush()
    expect(screen.getAllByTestId('M10-cell').map((x) => x.textContent)).toEqual(['아침 묶음', '저녁 묶음'])
    expect(screen.queryByText(/받은 약/)).toBeNull()
    await press(screen.getByText('아침 묶음'))
    await press(screen.getByText('검사 전 금식'))
    await press(screen.getByText('쉬기 시작'))
    expect(await onDay(w)).toEqual(['dinner'])
    expect(await onDay(w, addDays(today(), 1))).toEqual(['morning', 'morning', 'dinner'])
    const [row] = await w.ctx.store.select('med_pause_time', { person_id: w.me })
    expect(row).toMatchObject({ slot: 'morning', fixed_time: null, ends_date: today(), reason: '검사 전 금식' })
    expect(await w.ctx.store.select('med_pause', { person_id: w.me })).toHaveLength(0)
    r.unmount()
    renderWith(<PauseBand person={w.me} />, w.ctx, w.me, w.me)
    expect(await screen.findByText(/아침 묶음 알림 쉬는 중/)).toBeTruthy()
    await press(screen.getByText('그만 쉬기'))
    expect(await onDay(w)).toEqual(['morning', 'morning', 'dinner'])
  })
  it("UT-M10-29: 저녁에 아침 묶음을 '내일 아침까지'로 쉬면 내일 아침 회차가 쉰다 · 지난 저녁 묶음은 날짜를 고르게", async () => {
    vi.setSystemTime(new Date(2026, 11, 27, 20, 0))
    const w = await world()
    renderWith(<PauseSheet person={w.me} onClose={vi.fn()} />, w.ctx, w.me, w.me)
    await flush()
    await press(screen.getByText('저녁 묶음'))
    expect(screen.getByTestId('M10-nothing').textContent).toContain('저녁 묶음 시간은 지났어요')
    expect((screen.getByText('쉬기 시작') as HTMLButtonElement).disabled).toBe(true)
    await press(screen.getByText('아침 묶음'))
    expect(screen.getByText(/12월 28일까지 알림이 오지 않아요/)).toBeTruthy()
    await press(screen.getByText('쉬기 시작'))
    expect(await onDay(w, addDays(today(), 1))).toEqual(['dinner'])
    expect(await onDay(w, addDays(today(), 2))).toHaveLength(3)
  })
  it('UT-M10-30: 새 표를 모르는 옛 앱이면 예전처럼 처방 묶음으로 고르고, 예전에 쉰 줄도 그대로 보인다', async () => {
    const w = await world()
    const select = w.ctx.store.select.bind(w.ctx.store)
    const old: Ctx = {
      ...w.ctx,
      store: {
        ...w.ctx.store,
        select: (t: string, ...x: [Record<string, unknown>?, string?, number?]) =>
          t === 'med_pause_time' ? Promise.reject(new Error('no such table')) : select(t, ...x),
      },
    }
    const r = renderWith(<PauseSheet person={w.me} onClose={vi.fn()} />, old, w.me, w.me)
    await flush()
    expect(screen.queryByTestId('M10-cell')).toBeNull()
    await press(screen.getByText('12/21 받은 약'))
    await press(screen.getByText('쉬기 시작'))
    expect((await select('med_pause', { person_id: w.me }))[0].bundle_id).toBe(w.b2)
    r.unmount()
    renderWith(<PauseBand person={w.me} />, old, w.me, w.me)
    expect(await screen.findByText(/12\/21 받은 약 알림 쉬는 중/)).toBeTruthy()
  })
  it('UT-M10-31: 한 묶음뿐인 약을 쉬면 홈이 약 없는 사람처럼 보이지 않는다', async () => {
    const { ctx, me } = await selfCtx()
    const b = await bundle(ctx, me)
    await med(ctx, me, b, 'A약', [await sched(ctx, me, b, { fixed_time: '13:30' })])
    await ctx.store.write('med_pause_time', {
      id: newId(),
      person_id: me,
      slot: null,
      fixed_time: '13:30',
      starts_date: today(),
      ends_date: addDays(today(), 3),
    })
    renderWith(<SelfFirstCard addMed={vi.fn()} />, ctx, me, me)
    expect(await screen.findByText('오후 1:30 묶음 알림 쉬는 중')).toBeTruthy()
    await press(screen.getByTestId('H1-pause-stop'))
    expect(await ctx.store.doses(today(), me)).toHaveLength(1)
  })
})

describe('M7 끌어서 다른 묶음으로', () => {
  const open = async (w: W, ids: string[]) => {
    renderWith(<TimeEdit scheduleIds={ids} onBack={vi.fn()} history={vi.fn()} />, w.ctx, w.me, w.me)
    await flush()
  }
  const itemsOf = async (w: W, m: string) =>
    (await w.ctx.store.select('schedule_item', { medication_id: m })).map((i) => [i.schedule_id, i.ends_date ?? null])

  it('UT-M7-28: ≡를 누르면 묶음 고르기, 이미 있는 약은 고를 수 없고, 저장해야 옮겨지며 지난 줄은 남는다', async () => {
    const w = await world()
    await open(w, [w.am, w.am2])
    await press(screen.getByLabelText('C약 다른 묶음으로 옮기기'))
    const to = screen.getByTestId('M7-move-to') as HTMLButtonElement
    expect(to.disabled).toBe(true)
    expect(to.textContent).toContain('이미 이 약이 있어요')
    await press(screen.getByText('취소'))
    await press(screen.getByLabelText('A약 다른 묶음으로 옮기기'))
    await press(screen.getByTestId('M7-move-to'))
    expect(screen.getByTestId('M7-to').textContent).toContain('→ 저녁 묶음')
    expect(await itemsOf(w, w.a)).toEqual([[w.am, null]])
    await press(screen.getByTestId('M7-save'))
    // 아침 8시 전이라 오늘부터: 같은 처방 묶음의 저녁 일정에 들어가고 옛 줄은 어제로 끝난다
    expect(await itemsOf(w, w.a)).toEqual([
      [w.am, addDays(today(), -1)],
      [w.pm, null],
    ])
    expect((await w.ctx.store.select('dose_schedule', { id: w.am }))[0].ends_date).toBeNull() // C약이 남음
    const said = JSON.stringify(await w.ctx.store.select('chat_message', { person_id: w.me }))
    expect(said).toContain('A약 아침 → 저녁')
  })
  it('UT-M7-29: 갈 일정이 없으면 본떠 만들고(식후 그대로), 오늘 것을 적었으면 내일부터 · 빈 일정은 끝난다', async () => {
    const w = await world()
    const d = (await w.ctx.store.doses(today(), w.me)).find((x) => x.scheduleId === w.am2)!
    await w.ctx.store.answer(d.id, 'taken', { personId: w.me })
    await open(w, [w.am2])
    await press(screen.getByLabelText('B약 다른 묶음으로 옮기기'))
    await press(screen.getByTestId('M7-move-to'))
    await press(screen.getByTestId('M7-save'))
    const rows = await w.ctx.store.select('dose_schedule', { bundle_id: w.b2 })
    expect(rows).toHaveLength(2)
    expect(rows.find((s) => s.id === w.am2)!.ends_date).toBe(today())
    expect(rows.find((s) => s.id !== w.am2)).toMatchObject({
      slot: 'dinner',
      meal: 'after',
      starts_date: addDays(today(), 1),
    })
    expect((await w.ctx.store.doses(today(), w.me)).find((x) => x.id === d.id)!.status).toBe('taken')
    expect(await onDay(w, addDays(today(), 1))).toEqual(['morning', 'dinner', 'dinner'])
    // 옮긴 약은 내일부터라도 새 묶음에만 보이고, 옛 묶음 화면에는 없다
    const items = currentItems(await w.ctx.store.select('schedule_item', { person_id: w.me }), today())
    expect(items.filter((i) => i.schedule_id === w.am2)).toHaveLength(0)
    cleanup()
    await open(w, [w.pm, String(rows.find((s) => s.id !== w.am2)!.id)])
    expect(screen.getAllByTestId('M7-med').map((x) => x.textContent)).toEqual([
      expect.stringContaining('C약'),
      expect.stringContaining('B약'),
    ])
    // 되돌려 아침으로: 내일부터 다시 아침 하나뿐
    await press(screen.getByLabelText('B약 다른 묶음으로 옮기기'))
    await press(screen.getByTestId('M7-move-to'))
    await press(screen.getByTestId('M7-save'))
    expect(await onDay(w, addDays(today(), 1))).toEqual(['morning', 'morning', 'dinner'])
  })
  it('UT-M7-30: 끌어서 놓으면 그 묶음으로, 빈 곳에 놓으면 그대로 · 되돌리기', async () => {
    const w = await world()
    await open(w, [w.am, w.am2])
    let hit: Element[] = []
    document.elementsFromPoint = () => hit
    const drag = async (drop: () => Element[]) => {
      const grip = screen.getByLabelText('A약 다른 묶음으로 옮기기')
      fireEvent.pointerDown(grip, { clientX: 10, clientY: 10 })
      fireEvent.pointerMove(grip, { clientX: 10, clientY: 60 })
      hit = drop()
      fireEvent.pointerMove(grip, { clientX: 10, clientY: 200 })
      fireEvent.pointerUp(grip, { clientX: 10, clientY: 200 })
      fireEvent.click(grip)
      await flush()
      expect(screen.queryByTestId('M7-dock')).toBeNull()
      expect(screen.queryByTestId('M7-move-to')).toBeNull()
    }
    await drag(() => [document.body])
    expect(screen.queryByTestId('M7-to')).toBeNull()
    await drag(() => [screen.getByTestId('M7-dock').querySelector('[data-cell="dinner"]')!])
    expect(screen.getByTestId('M7-to').textContent).toContain('→ 저녁 묶음')
    await press(screen.getByText('되돌리기'))
    expect(screen.queryByTestId('M7-to')).toBeNull()
  })
  it('UT-M7-31: 이틀에 한 번은 박자를 지키고, 며칠 먹고 쉬는 약은 옮기지 않는다', async () => {
    const w = await world()
    const alt = await sched(
      w.ctx,
      w.me,
      w.b2,
      { slot: 'morning' },
      { repeat_kind: 'every_n_days', repeat_n: 2, starts_date: addDays(today(), -9) },
    )
    const cyc = await sched(
      w.ctx,
      w.me,
      w.b2,
      { slot: 'morning' },
      { repeat_kind: 'cycle_days', repeat_n: 28, repeat_day_from: 1, repeat_day_to: 21 },
    )
    await med(w.ctx, w.me, w.b2, 'D약', [alt])
    await med(w.ctx, w.me, w.b2, 'E약', [cyc])
    await open(w, [alt, cyc])
    await press(screen.getByLabelText('E약 다른 묶음으로 옮기기'))
    expect(screen.getByTestId('M7-move-to').textContent).toContain('쉬는 날이 있는 약')
    await press(screen.getByText('취소'))
    await press(screen.getByLabelText('D약 다른 묶음으로 옮기기'))
    await press(screen.getByTestId('M7-move-to'))
    await press(screen.getByTestId('M7-save'))
    const made = (await w.ctx.store.select('dose_schedule', { bundle_id: w.b2 })).find((s) => s.slot === 'dinner')!
    expect(made).toMatchObject({ repeat_kind: 'every_n_days', repeat_n: 2, starts_date: addDays(today(), 1) })
  })
  it('UT-M7-32: 쉬는 중인 묶음의 시각을 바꾸면 쉬기도 새 시각을 따라간다', async () => {
    const w = await world()
    await w.ctx.store.write('med_pause_time', {
      id: newId(),
      person_id: w.me,
      slot: 'morning',
      fixed_time: null,
      starts_date: today(),
      ends_date: addDays(today(), 2),
    })
    await open(w, [w.am, w.am2])
    await press(screen.getByLabelText('30분 뒤로'))
    await press(screen.getByTestId('M7-save'))
    const rows = await w.ctx.store.select('med_pause_time', { person_id: w.me })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ slot: null, fixed_time: '08:30' })
    expect(await onDay(w)).toEqual(['dinner'])
  })
  it('UT-M7-33: 옮기기와 시각 바꾸기를 함께 저장해도 옮긴 약은 새 시각에 남지 않는다', async () => {
    const w = await world()
    const d = (await w.ctx.store.doses(today(), w.me)).find((x) => x.scheduleId === w.am)!
    await w.ctx.store.answer(d.id, 'taken', { personId: w.me })
    await open(w, [w.am])
    await press(screen.getByLabelText('A약 다른 묶음으로 옮기기'))
    await press(screen.getByTestId('M7-move-to'))
    await press(screen.getByLabelText('30분 뒤로'))
    await press(screen.getByTestId('M7-save'))
    await waitFor(async () => {
      const next = (await w.ctx.store.select('dose_schedule', { person_id: w.me })).find(
        (s) => s.fixed_time === '08:30',
      )!
      const at = await w.ctx.store.select('schedule_item', { schedule_id: next.id })
      expect(at.map((i) => i.medication_id)).toEqual([w.c])
    })
  })
})

describe("D-1226-48 옮긴 약은 '내 약' 카드와 [고치기]에 똑같이 보인다", () => {
  it('오늘이 약 떨어지는 날인 약을 아침 약을 적은 뒤 자기 전으로 옮겨도 [고치기]에 있음', async () => {
    vi.setSystemTime(new Date(2026, 11, 27, 11, 26))
    const { ctx, me } = await selfCtx()
    const bundle = newId()
    await ctx.store.write('med_bundle', { id: bundle, person_id: me, kind: 'bundle', name: '처방', status: 'active' })
    const sched = async (at: string) => {
      const id = newId()
      await ctx.store.write('dose_schedule', {
        id,
        person_id: me,
        bundle_id: bundle,
        fixed_time: at,
        starts_date: addDays(today(), -10),
        ends_date: null,
      })
      return id
    }
    const [am, night] = [await sched('08:00'), await sched('23:00')]
    const med = async (name: string, schedule: string, extra = {}) => {
      const id = newId()
      await ctx.store.write('medication', {
        id,
        person_id: me,
        bundle_id: bundle,
        name,
        amount: 1,
        unit: '정',
        ...extra,
      })
      await ctx.store.write('schedule_item', {
        id: newId(),
        person_id: me,
        schedule_id: schedule,
        medication_id: id,
        amount: 1,
      })
    }
    await med('A약', night)
    await med('C약', am)
    await med('B약', am, { ends_date: today() })
    for (const d of await ctx.store.doses(today(), me))
      if (d.scheduleId === am) await ctx.store.answer(d.id, 'taken', { personId: me })
    const open = (id: string) =>
      renderWith(<TimeEdit scheduleIds={[id]} onBack={vi.fn()} history={vi.fn()} />, ctx, me, me)
    open(am)
    await flush()
    await act(async () => void fireEvent.click(screen.getByLabelText('B약 다른 묶음으로 옮기기')))
    await act(async () => void fireEvent.click(screen.getByTestId('M7-move-to')))
    await act(async () => void fireEvent.click(screen.getByTestId('M7-save')))
    await flush()
    cleanup()
    open(night)
    await flush()
    const shown = screen.getAllByTestId('M7-med').map((x) => x.textContent ?? '')
    expect(shown.some((t) => t.includes('B약'))).toBe(true)
  })
})
