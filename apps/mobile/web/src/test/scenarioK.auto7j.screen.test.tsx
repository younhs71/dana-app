// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'
import { ask, room } from './scenarioH.kit'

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
