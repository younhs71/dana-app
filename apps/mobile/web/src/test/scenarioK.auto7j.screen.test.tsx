// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'
import { ask, med, room } from './scenarioH.kit'

afterEach(() => vi.useRealTimers())

describe('자정 넘김', () => {
  it('IT-S-001E: 00:10에 방을 열면 어제 답 안 한 약은 이어서 답하기에 없고 오늘 회차가 새로 생김', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(new Date().setHours(0, 10, 0, 0)) })
    const { ctx, me } = await selfCtx()
    const yesterday = addDays(todayIso(), -1)
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음', status: 'active' })
    await ctx.store.write('medication', {
      id: newId(),
      person_id: me,
      bundle_id: b,
      name: '약A',
      source: 'manual',
      prescribed_date: yesterday,
      days_supply: 30,
    })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: me,
      bundle_id: b,
      slot: null,
      fixed_time: '23:00',
      starts_date: yesterday,
      ends_date: null,
    })
    expect(await ctx.store.doses(yesterday, me)).toHaveLength(1)
    // 열린 여남이 물음 1개만 셈(어제 23:00 약이 들어가면 2)
    await ask(ctx, me, 'SC07', '오늘 몸 상태를 적어 둘까요?')
    renderWith(room(), ctx, me, me)
    await settle()
    expect(screen.getByRole('button', { name: /답 안 한 물음/ }).textContent).toContain('답 안 한 물음 1')
    const today = await ctx.store.doses(todayIso(), me)
    expect(today).toHaveLength(1)
    expect(today[0].plannedAt.startsWith(todayIso())).toBe(true)
  })
})

describe('알림 쉬는 중', () => {
  it('IT-S-010E: 모든 약 알림을 쉬는 중에 새 약을 등록해도 쉬는 동안 회차(알림)가 없음', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('med_pause', {
      id: newId(),
      person_id: me,
      bundle_id: null,
      starts_date: todayIso(),
      ends_date: addDays(todayIso(), 2),
    })
    await med(ctx, me, '08:00')
    for (const n of [0, 1, 2]) expect(await ctx.store.doses(addDays(todayIso(), n), me)).toHaveLength(0)
    expect(await ctx.store.doses(addDays(todayIso(), 3), me)).toHaveLength(1)
  })
})
