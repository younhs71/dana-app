// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { keepLonger } from '../data/medDraft'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { PartialSheet } from '../screens/Partial'
import { makeCtx, renderWith } from './render'

/** D-1226-53: 같은 때에 따로 넣은 약 — 일정은 하나, 묶음은 둘 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

describe('일부만 창', () => {
  it('먼저 넣은 약도 이름이 나온다', async () => {
    const ctx = makeCtx()
    const me = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '하늘이',
      birth_year: 1990,
      relation: 'self',
      phone_kind: 'own',
    })
    ctx.me.id = me
    const schedule = newId()
    const bundles = [newId(), newId()]
    for (const [i, name] of ['A약', 'B약'].entries()) {
      const med = newId()
      await ctx.store.write('medication', { id: med, person_id: me, bundle_id: bundles[i], name })
      await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id: schedule, medication_id: med })
    }
    const dose = {
      id: newId(),
      scheduleId: schedule,
      bundleId: bundles[1],
      plannedAt: `${todayIso()}T12:00:00`,
      status: null,
      slot: 'noon',
    }
    renderWith(<PartialSheet dose={dose as never} personId={me} onDone={vi.fn()} onClose={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByText('A약')).toBeTruthy()
    expect(screen.getByText('B약')).toBeTruthy()
  })
})

describe('나중에 넣은 짧은 처방이 일정을 줄이지 않는다', () => {
  it('앞 일정의 끝날이 더 늦거나 없으면 그대로', () => {
    expect(keepLonger({ ends_date: '2026-12-29' }, { ends_date: '2027-01-05' }).ends_date).toBe('2027-01-05')
    expect(keepLonger({ ends_date: '2026-12-29' }, { ends_date: null }).ends_date).toBeNull()
    expect(keepLonger({ ends_date: null }, { ends_date: '2027-01-05' }).ends_date).toBeNull()
    expect(keepLonger({ ends_date: '2026-12-29' }, { ends_date: '2027-01-05', deleted_at: 'x' }).ends_date).toBe(
      '2026-12-29',
    )
    expect(keepLonger({ ends_date: '2026-12-29' }, undefined).ends_date).toBe('2026-12-29')
  })
})
