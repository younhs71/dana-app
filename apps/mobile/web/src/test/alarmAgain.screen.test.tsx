// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newId, todayIso } from '../data/store'
import { AlarmFull } from '../screens/AlarmFull'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** D-1226-60: 미룬 약이 다시 울릴 때 알람 화면이 바로 닫혀 앱이 잠금 위에 남던 것 */
const flush = () => act(async () => void (await settle(120)))

async function dose(ctx: Ctx, me: string) {
  const [bundle_id, schedule_id, medication_id] = [newId(), newId(), newId()]
  await ctx.store.write('med_bundle', { id: bundle_id, person_id: me, name: '아침', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: schedule_id,
    person_id: me,
    bundle_id,
    slot: 'morning',
    fixed_time: '00:00',
    starts_date: todayIso(),
    ends_date: null,
  })
  await ctx.store.write('medication', { id: medication_id, person_id: me, bundle_id, name: 'A약', amount: 1 })
  await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id, medication_id, amount: 1 })
  const [d] = await ctx.store.doses(todayIso(), me)
  await ctx.store.answer(d.id, 'later', { minutes: 0, personId: me, dose: d, me })
  return d.id
}

describe('AlarmFull 다시 울림', () => {
  afterEach(cleanup)

  it('미룬 약이 다시 울리면 알람 화면이 남고, 또 미루면 닫힌다', async () => {
    const { ctx, me } = await selfCtx()
    const id = await dose(ctx, me)
    const onClose = vi.fn()
    renderWith(<AlarmFull occurrenceId={id} onClose={onClose} />, ctx, me, me)
    await flush()
    expect(screen.getByTestId('screen-N2')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => void fireEvent.click(screen.getByTestId('N2-later')))
    await act(async () => void fireEvent.click(screen.getAllByRole('button', { name: /분|시간/ })[0]))
    await flush()
    expect(onClose).toHaveBeenCalled()
  })

  it('회차를 못 찾으면 덮개 화면을 띄우고 끄기로 닫는다', async () => {
    const { ctx, me } = await selfCtx()
    const onClose = vi.fn()
    renderWith(<AlarmFull occurrenceId="none" onClose={onClose} />, ctx, me, me)
    await flush()
    fireEvent.click(screen.getByTestId('lockWait-off'))
    expect(onClose).toHaveBeenCalled()
  })
})
