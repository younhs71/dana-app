// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { undecided, type DraftMed } from '../data/medDraft'
import { afterLines, madeAtOf } from '../screens/Dose'
import { Home } from '../screens/Home'
import type { Dose } from '../bridge/core'
import { makeCtx, renderWith } from './render'

/** 0.1.634 실기기 재시험 결함(결함대장 v4.28 D-617-03 · D-617-04 · D-634-01) */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const day = '2026-12-19'
const dose = (id: string, hm: string, status: Dose['status'] = null): Dose => ({
  id,
  scheduleId: `s-${id}`,
  bundleId: `b-${id}`,
  slot: null,
  plannedAt: `${day}T${hm}:00`,
  quiet: false,
  status,
  movedAt: null,
})
const ms = (hm: string) => new Date(`${day}T${hm}:00`).getTime()

describe('D-634 재시험 결함', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 7, 8, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('D-617-03: 홈 오늘 카드는 미룬 약을 약 시각(8:10)으로 두고, 미룬 시각은 오른쪽에 h:mm에 다시', async () => {
    const ctx = makeCtx()
    const me = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '하늘',
      birth_year: 1980,
      relation: 'self',
      phone_kind: 'own',
    })
    ctx.me.id = me
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음', status: 'active' })
    for (const at of ['08:10', '19:00'])
      await ctx.store.write('dose_schedule', {
        id: newId(),
        person_id: me,
        bundle_id: b,
        slot: null,
        fixed_time: at,
        starts_date: todayIso(),
        ends_date: null,
      })
    const [first] = await ctx.store.doses(undefined, me)
    await ctx.store.answer(first.id, 'later', { minutes: 10, personId: me })
    renderWith(<Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={vi.fn()} />, ctx, me, me)
    await settle()
    const rows = [...screen.getByTestId('H1-today').querySelectorAll('.tc-row')].map((r) => r.textContent)
    expect(rows[0]).toMatch(/^8:10아침 약/)
    expect(rows[0]).toMatch(/8:22에 다시$/)
    expect(rows[1]).toMatch(/^19:00/)
  })

  it('D-617-04: 답한 뒤에 넣은 약(8:30)은 지난 말의 뒤 약이 되지 않는다 — 8:12 말은 저녁 19:00 그대로', () => {
    const list = [dose('a', '08:10', 'not_taken'), dose('n', '08:30'), dose('c', '19:00')]
    const answered = { a: ms('08:12') }
    const made = madeAtOf([
      { id: 's-a', created_at: ms('07:50') },
      { id: 's-c', created_at: new Date(ms('07:50')).toISOString() },
      { id: 's-n', created_at: new Date(ms('08:25')).toISOString() },
    ])
    expect(afterLines(list, answered, made).map((l) => [l.done.id, l.then?.id])).toEqual([['a', 'c']])
    // 약을 넣은 뒤에 답했으면 그 약이 뒤 약
    expect(afterLines(list, { a: ms('08:26') }, made)[0].then?.id).toBe('n')
  })

  it('D-634-01: 언제 먹는지 모르는 약이 남으면 요약(MN31)으로 가지 않고 MN32에서 정한다', () => {
    const m = (unknown: boolean): DraftMed => ({
      id: newId(),
      name: 'A약',
      unit: '정',
      days: null,
      repeat: { kind: 'daily' },
      lines: [],
      unknown,
    })
    expect(undecided({ meds: [m(false), m(true)] })).toBe(true)
    expect(undecided({ meds: [m(false)] })).toBe(false)
  })
})
