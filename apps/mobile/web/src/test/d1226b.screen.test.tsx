// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, hhmm } from '../app/time'
import { newId, todayIso } from '../data/store'
import { MedNew } from '../screens/MedNew'
import { TimeEdit } from '../screens/MedEdit'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 실기기 결함 D-1226-21 · 22(12/26 밤 시험). 23 openTarget.test · 24 history · 26 idn3 · 27 appInfoVersion */
const clock = (h: number, m = 0) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, h, m) })
const flush = (ms = 60) => act(async () => void (await settle(ms)))
const tap = async (id: string) => {
  await act(async () => void fireEvent.click(screen.getByTestId(id)))
}
beforeEach(() => localStorage.clear())
afterEach(() => vi.useRealTimers())

describe('D-1226-21 자기 전 시각이 지난 뒤 약 등록', () => {
  const add = async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await flush()
    await tap('MN1-manual')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
    await tap('MNA1-slot-bedtime')
    await tap('MNA1-done')
    await flush()
    return screen.getByTestId('MN31-summary').textContent
  }
  it('UT-MN31-CR08: 밤 11시 50분이면 요약이 "12월 27일 자기 전부터"', async () => {
    clock(23, 50)
    expect(await add()).toContain('12월 27일 자기 전부터')
  })
  it('자기 전이 아직이면 오늘부터', async () => {
    clock(19, 30)
    expect(await add()).toContain('12월 26일 자기 전부터')
  })
})

describe("D-1226-22 M7 '이번만'은 옮길 회차가 있을 때만", () => {
  const setup = async (ctx: Ctx, me: string, at: string) => {
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '아침 약', status: 'active' })
    const med = newId()
    await ctx.store.write('medication', { id: med, person_id: me, bundle_id: b, name: 'A약', amount: 1, unit: '정' })
    const sch = newId()
    await ctx.store.write('dose_schedule', {
      id: sch,
      person_id: me,
      bundle_id: b,
      fixed_time: at,
      starts_date: addDays(todayIso(), -1),
      ends_date: null,
    })
    await ctx.store.write('schedule_item', {
      id: newId(),
      person_id: me,
      schedule_id: sch,
      medication_id: med,
      amount: 1,
    })
    return sch
  }
  const once = () => screen.getByTestId('M7-once') as HTMLButtonElement
  it('오늘 회차를 이미 적었으면 꺼지고 이유 한 줄, 이후 모두는 그대로', async () => {
    clock(12)
    const { ctx, me } = await selfCtx()
    const sch = await setup(ctx, me, '08:00')
    const dose = (await ctx.store.doses(todayIso(), me)).find((d) => d.scheduleId === sch)!
    await ctx.store.answer(dose.id, 'taken', { personId: me })
    renderWith(<TimeEdit scheduleIds={[sch]} onBack={vi.fn()} history={vi.fn()} />, ctx, me, me)
    await flush()
    expect(once().disabled).toBe(true)
    expect(screen.getByTestId('M7-no-once').textContent).toBe('오늘 남은 약이 없어 이번만은 바꿀 수 없어요')
    expect((screen.getByTestId('M7-save') as HTMLButtonElement).disabled).toBe(false)
  })
  it('남은 회차가 있으면 켜져 있고 저장하면 그 회차만 옮긴다', async () => {
    clock(12)
    const { ctx, me } = await selfCtx()
    const sch = await setup(ctx, me, '19:00')
    renderWith(<TimeEdit scheduleIds={[sch]} onBack={vi.fn()} history={vi.fn()} />, ctx, me, me)
    await flush()
    expect(once().disabled).toBe(false)
    expect(screen.queryByTestId('M7-no-once')).toBeNull()
    fireEvent.click(once())
    fireEvent.click(screen.getByLabelText('30분 뒤로'))
    await tap('M7-save')
    await flush()
    const d = (await ctx.store.doses(todayIso(), me)).find((x) => x.scheduleId === sch)!
    expect(d.status).toBe('postponed')
    expect(hhmm(d.movedAt!)).toBe('19:30')
    expect((await ctx.store.select('dose_schedule', { id: sch }))[0].fixed_time).toBe('19:00')
  })
  it("이미 지난 시각으로 고르면 '이번만'으로 저장되지 않는다(조용히 넘어가지 않음)", async () => {
    clock(18, 45)
    const { ctx, me } = await selfCtx()
    const sch = await setup(ctx, me, '19:00')
    renderWith(<TimeEdit scheduleIds={[sch]} onBack={vi.fn()} history={vi.fn()} />, ctx, me, me)
    await flush()
    fireEvent.click(once())
    fireEvent.click(screen.getByLabelText('30분 앞으로'))
    expect(screen.getByTestId('M7-no-once').textContent).toContain('이미 지난 시각')
    expect((screen.getByTestId('M7-save') as HTMLButtonElement).disabled).toBe(true)
  })
})
