// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { DoseCard, TakenTimeSheet } from '../screens/Dose'
import type { Dose } from '../bridge/core'
import { makeCtx, renderWith } from './render'
import { selfCtx } from './scenarioKit'

/** 시나리오 연결 2차(대화방 약 물음 C1 · 조금 있다가 C9 · 먹은 시각 C10): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
async function schedule(ctx: ReturnType<typeof makeCtx>, person: string, hm = '12:00') {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: person, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: person,
    bundle_id: b,
    slot: null,
    fixed_time: hm,
    starts_date: todayIso(),
    ends_date: null,
  })
  return (await ctx.store.doses(todayIso(), person))[0]
}
const now = () => new Date(`${todayIso()}T12:10:00`)

describe('C9 조금 있다가', () => {
  it('UT-C9-03: 직접 45분 → 45분 뒤 다시', async () => {
    const { ctx, me } = await selfCtx()
    const d = await schedule(ctx, me)
    renderWith(<DoseCard dose={d} now={now} />, ctx, me, me)
    await click(await screen.findByRole('button', { name: '조금 있다가' }))
    await click(screen.getByTestId('C9-direct'))
    await click(screen.getByTestId('C9-custom'))
    await waitFor(async () => expect((await ctx.store.doses(todayIso(), me))[0].status).toBe('postponed'))
    const after = (await ctx.store.doses(todayIso(), me))[0]
    const gap = (Date.parse(String(after.movedAt)) - Date.now()) / 60_000
    expect(gap).toBeGreaterThan(43)
    expect(gap).toBeLessThanOrEqual(46)
  })
  it('UT-C9-05: 아이 방(보호자) → 버튼 말 "조금 뒤에", 어른은 "조금 있다가"', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = mom
    const kid = await people.createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    const d = await schedule(ctx, kid)
    renderWith(<DoseCard dose={d} now={now} />, ctx, mom, kid)
    expect(await screen.findByRole('button', { name: '조금 뒤에' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '조금 있다가' })).toBeNull()
  })
})

describe('C10 먹은 시각', () => {
  const doseOf = (plannedAt: string): Dose =>
    ({ id: 'd1', scheduleId: 's1', slot: 'morning', plannedAt, status: null }) as unknown as Dose
  it('UT-C10-03: 예정 시각이 지금보다 앞이면 "예정 시각" 버튼이 켜져 있다', async () => {
    const { ctx, me } = await selfCtx()
    const at = new Date(`${todayIso()}T08:00:00`)
    renderWith(
      <TakenTimeSheet dose={doseOf(`${todayIso()}T07:00:00`)} onPick={vi.fn()} onClose={vi.fn()} now={() => at} />,
      ctx,
      me,
      me,
    )
    expect((screen.getByRole('button', { name: /^예정 시각/ }) as HTMLButtonElement).disabled).toBe(false)
  })
})
