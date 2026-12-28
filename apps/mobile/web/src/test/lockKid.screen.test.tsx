// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const phone = vi.hoisted(() => ({ id: null as string | null }))
vi.mock('../app/phoneOpen', async (orig) => ({
  ...((await orig()) as object),
  // 폰은 회차를 한 번만 건넨다
  takeLockAlarm: async () => {
    const { id } = phone
    phone.id = null
    return id
  },
}))

import { Capacitor } from '@capacitor/core'
import { Shell } from '../App'
import { NO_LOCK } from '../app/useLockAlarm'
import { saveElderAnswer } from '../app/elder'
import { noteSwitches } from '../app/switches'
import { setFor } from '../app/personKeys'
import { memoryPeople } from '../data/people'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { AlarmFull } from '../screens/AlarmFull'
import { KidShell } from '../screens/Kid'
import { DEFAULT_LOOK, setLook } from '../ui/look'
import { makeCtx, renderWith, type Ctx } from './render'
import { settle } from './scenarioKit'

const flush = () => act(async () => void (await settle(120)))

/** 앞 약에 답하지 않은 채 다음 약이 울린다: C약 00:00 · D약 00:05 */
async function twoDoses(ctx: Ctx, me: string, day = todayIso()) {
  for (const [name, fixed_time] of [
    ['C약', '00:00'],
    ['D약', '00:05'],
  ]) {
    const [bundle_id, schedule_id, medication_id] = [newId(), newId(), newId()]
    await ctx.store.write('med_bundle', { id: bundle_id, person_id: me, name, status: 'active' })
    await ctx.store.write('dose_schedule', {
      id: schedule_id,
      person_id: me,
      bundle_id,
      slot: null,
      fixed_time,
      starts_date: day,
      created_at: `${day}T00:00:00+09:00`,
      ends_date: null,
    })
    await ctx.store.write('medication', { id: medication_id, person_id: me, bundle_id, name, amount: 1, unit: '정' })
    await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id, medication_id, amount: 1 })
  }
  const doses = await ctx.store.doses(day, me)
  return [doses.find((d) => d.plannedAt.includes('T00:00'))!.id, doses.find((d) => d.plannedAt.includes('T00:05'))!.id]
}

async function person(relation: 'self' | 'child') {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = mom
  if (relation === 'self') return { ctx, me: mom }
  const me = await people.createOther({ display_name: '하늘', birth_year: 2016, relation, phone_kind: 'child' })
  setFor('dana.kidIntro', me, '1')
  return { ctx, me }
}

const status = async (ctx: Ctx, id: string) => (await ctx.store.select('dose_occurrence', { id }))[0]?.status

describe('D-1226-84 이어서: 알람 화면의 약은 울린 회차의 약이다', () => {
  beforeEach(() => void localStorage.clear())
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    noteSwitches({ elder_ui: false })
    setLook({ ...DEFAULT_LOOK })
  })

  it('아이 폰(K2L): 앞 약이 남아 있어도 울린 약을 보이고, 그 약에만 적는다', async () => {
    const { ctx, me } = await person('child')
    const [c, d] = await twoDoses(ctx, me)
    renderWith(<KidShell lock={{ ...NO_LOCK, lockOcc: d }} />, ctx, me, me)
    await flush()
    const text = screen.getByTestId('screen-K2L').textContent
    expect(text).toContain('D약 1정')
    expect(text).not.toContain('C약')
    await act(async () => void fireEvent.click(screen.getByTestId('K2L-took')))
    await flush()
    expect(await status(ctx, d)).toBe('taken')
    expect((await status(ctx, c)) ?? null).toBeNull()
  })

  it.each([
    ['아이 화면을 연 적이 있는 폰', '1'],
    ['아직 아이 폰인지 모르는 폰(사람을 늦게 읽음)', null],
  ])('D-1226-87 앱이 꺼진 채 알람으로 켜져도 K2L이 뜬다: %s', async (_, known) => {
    const { ctx, me } = await person('child')
    const [, d] = await twoDoses(ctx, me)
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    phone.id = d
    if (!known) setFor('dana.kidIntro', me, '')
    const { select } = ctx.store
    ctx.store.select = async (...a) => {
      if (a[0] === 'person') {
        await new Promise((r) => setTimeout(r, 40))
        setFor('dana.kidIntro', me, '1')
      }
      return select(...a)
    }
    renderWith(<Shell firstTime={false} />, ctx, me, me)
    expect(screen.queryByTestId('screen-H1') === null).toBe(Boolean(known))
    await flush()
    await flush()
    expect(screen.getByTestId('screen-K2L').textContent).toContain('D약 1정')
  })

  // 23:50 약의 '다시 묻기'가 00:05에 울린 것처럼, 울린 회차가 어제 것
  it.each(['self', 'child'] as const)('자정을 넘겨 울린 어제 약도 열리고 그 약에 적는다: %s', async (who) => {
    const { ctx, me } = await person(who)
    const [, d] = await twoDoses(ctx, me, addDays(todayIso(), -1))
    const closed = vi.fn()
    if (who === 'child') renderWith(<KidShell lock={{ ...NO_LOCK, lockOcc: d, closeLock: closed }} />, ctx, me, me)
    else renderWith(<AlarmFull occurrenceId={d} onClose={closed} />, ctx, me, me)
    await flush()
    await flush()
    await act(async () => void fireEvent.click(screen.getByTestId(who === 'child' ? 'K2L-took' : 'N2-taken')))
    await flush()
    await flush()
    expect(await status(ctx, d)).toBe('taken')
    expect(closed).toHaveBeenCalled()
  })

  it('울린 약을 끝내 못 찾으면 알람 화면에 갇히지 않고 스스로 닫힌다', async () => {
    const { ctx, me } = await person('self')
    await twoDoses(ctx, me)
    const closed = vi.fn()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      renderWith(<AlarmFull occurrenceId="없는-회차" onClose={closed} />, ctx, me, me)
      await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)))
      expect(screen.getByTestId('screen-lockWait')).toBeTruthy()
      expect(closed).not.toHaveBeenCalled()
      await act(async () => void (await vi.advanceTimersByTimeAsync(6_000)))
      expect(closed).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('어르신 화면(E2L): 앞 약이 남아 있어도 울린 약을 보이고, 그 약에만 적는다', async () => {
    const { ctx, me } = await person('self')
    const [c, d] = await twoDoses(ctx, me)
    // D-1226-53: 같은 때에 따로 넣은 약은 묶음이 달라도 일정 하나에 모인다
    const at = (await ctx.store.doses(todayIso(), me)).find((x) => x.id === d)!
    const extra = newId()
    await ctx.store.write('medication', { id: extra, person_id: me, bundle_id: newId(), name: 'E약', amount: 1 })
    await ctx.store.write('schedule_item', {
      id: newId(),
      person_id: me,
      schedule_id: at.scheduleId,
      medication_id: extra,
      amount: 1,
    })
    noteSwitches({ elder_ui: true })
    setLook({ ...DEFAULT_LOOK, large: true })
    saveElderAnswer('large')
    renderWith(<AlarmFull occurrenceId={d} onClose={vi.fn()} />, ctx, me, me)
    await flush()
    const text = screen.getByTestId('screen-E2L').textContent
    expect(text).toContain('D약 1정 · E약 1정')
    expect(text).not.toContain('C약')
    await act(async () => void fireEvent.click(screen.getByTestId('E2L-taken')))
    await flush()
    expect(await status(ctx, d)).toBe('taken')
    expect((await status(ctx, c)) ?? null).toBeNull()
  })
})
