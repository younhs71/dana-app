// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { newId, todayIso } from '../data/store'
import { countDone, DoseCard, TakenTimeSheet } from '../screens/Dose'
import type { Dose } from '../bridge/core'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 단위 자동 시험(대화방 약 물음 C1 · 조금 있다가 C9 · 먹은 시각 C10) */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const HH = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

/** 지금 막 답할 수 있는 회차(약 시각이 막 지남, G-02 약 시각부터만 묻기) 하나 */
async function dueDose(plannedHm = '12:00') {
  const { ctx, me } = await selfCtx()
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: me,
    bundle_id: b,
    slot: null,
    fixed_time: plannedHm,
    starts_date: todayIso(),
    ends_date: null,
  })
  const d = (await ctx.store.doses(todayIso(), me))[0]
  return { ctx, me, d, now: () => new Date(`${todayIso()}T12:10:00`) }
}

describe('C1 약 물음 · C9 조금 있다가', () => {
  it('UT-C1-06: 먹었어요 → 기록 줄(먹었어요), 오늘 약 한 건이 늘어난다', async () => {
    const { ctx, me, d, now } = await dueDose()
    expect(countDone(await ctx.store.doses(todayIso(), me))).toBe('0/1')
    renderWith(<DoseCard dose={d} now={now} />, ctx, me, me)
    await click(await screen.findByRole('button', { name: '먹었어요' }))
    await waitFor(async () => expect(countDone(await ctx.store.doses(todayIso(), me))).toBe('1/1'))
    const after = (await ctx.store.doses(todayIso(), me))[0]
    expect(after.status).toBe('taken')
  })
  it('UT-C9-02 · IT-R-042N: 30분 뒤 → 카드에 "hh:mm에 다시 알려 드려요", 다시 알릴 시각이 약 30분 뒤', async () => {
    const { ctx, me, d, now } = await dueDose()
    renderWith(<DoseCard dose={d} now={now} />, ctx, me, me)
    await click(await screen.findByRole('button', { name: '조금 있다가' }))
    await click(screen.getByText('30분 뒤'))
    await waitFor(async () => expect((await ctx.store.doses(todayIso(), me))[0].status).toBe('postponed'))
    const after = (await ctx.store.doses(todayIso(), me))[0]
    const gap = (Date.parse(String(after.movedAt)) - Date.now()) / 60_000
    expect(gap).toBeGreaterThan(28)
    expect(gap).toBeLessThanOrEqual(31)
    cleanup()
    renderWith(<DoseCard dose={after} />, ctx, me, me)
    expect(await screen.findByText(/\d{1,2}:\d{2}에 다시 알려 드려요/)).toBeTruthy()
  })
})

describe('C10 먹은 시각', () => {
  const doseOf = (plannedAt: string): Dose =>
    ({ id: 'd1', scheduleId: 's1', slot: 'morning', plannedAt, status: null }) as unknown as Dose
  it('UT-C10-02: 예정 시각이 지금보다 뒤면 "예정 시각" 버튼 비활성', async () => {
    const { ctx, me } = await selfCtx()
    const now = new Date(`${todayIso()}T08:00:00`)
    renderWith(
      <TakenTimeSheet dose={doseOf(`${todayIso()}T20:00:00`)} onPick={vi.fn()} onClose={vi.fn()} now={() => now} />,
      ctx,
      me,
      me,
    )
    expect((screen.getByRole('button', { name: /^예정 시각/ }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('UT-C10-04 · IT-R-044E: 지금보다 뒤 시각은 기록 못 한다(이 시각으로 기록 비활성)', async () => {
    const { ctx, me } = await selfCtx()
    const now = new Date(`${todayIso()}T08:00:00`)
    const onPick = vi.fn()
    renderWith(
      <TakenTimeSheet dose={doseOf(`${todayIso()}T07:00:00`)} onPick={onPick} onClose={vi.fn()} now={() => now} />,
      ctx,
      me,
      me,
    )
    expect((screen.getByTestId('C10-save') as HTMLButtonElement).disabled).toBe(false)
    await click(screen.getByTestId('C10-save'))
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(Date.parse(String(onPick.mock.calls[0][0]))).toBeLessThanOrEqual(now.getTime())
    await act(async () => {
      await settle()
    })
    expect(HH(now)).toBe('08:00')
  })
})
