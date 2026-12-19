// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { useDoses } from '../screens/Dose'
import { makeCtx, renderWith } from './render'

/** 0.1.643 실기기 재시험 결함(결함대장 v4.32 D-643-01) */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

describe('D-643-01 덮어 설치 직후 대화방 0/0', () => {
  it('오늘 약 읽기가 여러 번(4번) 실패해도 계속 다시 읽어 약이 보인다', async () => {
    const ctx = makeCtx()
    const me = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '나',
      birth_year: 1990,
      relation: 'self',
      phone_kind: 'own',
    })
    ctx.me.id = me
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'single', name: 'x', status: 'active' })
    const m = newId()
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: b, name: 'x', amount: 1, unit: '정' })
    const sc = newId()
    await ctx.store.write('dose_schedule', {
      id: sc,
      person_id: me,
      bundle_id: b,
      slot: null,
      fixed_time: '23:59',
      starts_date: todayIso(),
      ends_date: null,
      created_at: `${todayIso()}T00:00:00`,
    })
    await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id: sc, medication_id: m })
    const real = ctx.store.doses.bind(ctx.store)
    // 처음 10초 동안 읽기 실패(폰이 일정 · 알람을 다시 짜는 동안). 전에는 4.5초 안에 세 번만 다시 읽고 멈췄다
    let start = 0
    ctx.store.doses = (d, p) => (Date.now() - start < 10_000 ? Promise.reject(new Error('busy')) : real(d, p))
    function Count() {
      return <p data-testid="n">{useDoses().length}</p>
    }
    vi.useFakeTimers({ shouldAdvanceTime: true })
    start = Date.now()
    renderWith(<Count />, ctx, me, me)
    await settle()
    for (let i = 0; i < 6; i++)
      await act(async () => {
        vi.advanceTimersByTime(6000)
      })
    await settle()
    vi.useRealTimers()
    expect(screen.getByTestId('n').textContent).toBe('1')
  })

  it('일정이 있는데 처음 읽기가 비어 오면 잠깐 뒤 다시 확인한다', async () => {
    const ctx = makeCtx()
    const me = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '나',
      birth_year: 1990,
      relation: 'self',
      phone_kind: 'own',
    })
    ctx.me.id = me
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'single', name: 'x', status: 'active' })
    const m = newId()
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: b, name: 'x', amount: 1, unit: '정' })
    const sc = newId()
    await ctx.store.write('dose_schedule', {
      id: sc,
      person_id: me,
      bundle_id: b,
      slot: null,
      fixed_time: '23:59',
      starts_date: todayIso(),
      ends_date: null,
      created_at: `${todayIso()}T00:00:00`,
    })
    await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id: sc, medication_id: m })
    const real = ctx.store.doses.bind(ctx.store)
    // 처음 1초 동안은 빈 값(덮어 설치 직후 첫 읽기)
    let start = 0
    ctx.store.doses = (d, p) => (Date.now() - start < 1000 ? Promise.resolve([]) : real(d, p))
    function Count() {
      return <p data-testid="n">{useDoses().length}</p>
    }
    vi.useFakeTimers({ shouldAdvanceTime: true })
    start = Date.now()
    renderWith(<Count />, ctx, me, me)
    await settle()
    await act(async () => {
      vi.advanceTimersByTime(3500)
    })
    await settle()
    vi.useRealTimers()
    expect(screen.getByTestId('n').textContent).toBe('1')
  })
})
