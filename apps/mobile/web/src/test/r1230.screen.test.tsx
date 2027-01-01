// @vitest-environment jsdom
import { act, cleanup, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newId, todayIso } from '../data/store'
import { oneAfterEach } from '../screens/Dose'
import type { Dose } from '../bridge/core'
import { renderWith } from './render'
import { selfCtx } from './scenarioKit'
import { med, room } from './scenarioH.kit'

/** R-1230-01: 처방이 달라 같은 시각에 회차가 둘이면 여남이 한 마디 · 기록 없음(S7)이 똑같이 두 번 보였다. 예시 이름은 지어낸 것 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const at = (hm: string) => new Date(`${todayIso()}T${hm}:00`).toISOString()
const NO_RECORD = '하늘이의 아침 약 기록이 아직 없어요'

async function setup(status: (string | null)[], noRecordAt: string, joined = false) {
  const { ctx, me } = await selfCtx()
  await med(ctx, me, '09:00')
  await med(ctx, me, '09:00')
  await med(ctx, me, '15:00')
  const twins = (await ctx.store.doses(todayIso(), me)).filter((d) => d.plannedAt.includes('T09:00'))
  expect(twins).toHaveLength(2)
  for (const [i, d] of twins.entries()) {
    if (status[i])
      await ctx.store.write('dose_occurrence', {
        id: d.id,
        person_id: me,
        schedule_id: d.scheduleId,
        local_date: todayIso(),
        status: status[i],
        taken_at: at('09:42'),
        updated_at: at('09:42'),
      })
    if (joined && i) continue
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: me,
      sender_kind: 'system',
      kind: 'news',
      subject_key: `alert:no_record:${joined ? twins.map((x) => x.id).join(',') : d.id}:mom`,
      body: `${NO_RECORD}\n9:00 약 · 30분이 지났어요`,
      created_at: at(noRecordAt),
    })
  }
  return { ctx, me }
}

describe('R-1230-01 같은 시각 회차 둘', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 7, 9, 50))
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })
  it('둘 다 먹었으면 잘 챙기셨어요 · 기록 없음이 한 번씩만(환자 방)', async () => {
    const { ctx, me } = await setup(['taken', 'taken'], '09:40')
    renderWith(room(), ctx, me, me)
    await settle()
    expect(screen.getAllByText(/잘 챙기셨어요/)).toHaveLength(1)
    expect(screen.getAllByText(NO_RECORD)).toHaveLength(1)
  })
  it('가족 폰의 그 방에도 기록 없음이 한 번만', async () => {
    const { ctx, me } = await setup([null, null], '09:40')
    renderWith(room(), ctx, 'mom', me)
    await settle()
    expect(screen.getAllByText(NO_RECORD)).toHaveLength(1)
  })
  it('하나만 기록했고 소식이 그 뒤에 왔으면, 아직 안 적은 회차의 소식은 남는다', async () => {
    const { ctx, me } = await setup(['taken', null], '09:45')
    renderWith(room(), ctx, me, me)
    await settle()
    expect(screen.getAllByText(NO_RECORD)).toHaveLength(1)
  })
  it('D-0101-04 말풍선 하나에 회차 둘: 하나만 기록했으면 남고, 둘 다 기록한 뒤에 온 것만 숨긴다', async () => {
    const one = await setup(['taken', null], '09:45', true)
    renderWith(room(), one.ctx, one.me, one.me)
    await settle()
    expect(screen.getAllByText(NO_RECORD)).toHaveLength(1)
    cleanup()
    const late = await setup(['taken', 'taken'], '09:45', true)
    renderWith(room(), late.ctx, late.me, late.me)
    await settle()
    expect(screen.queryAllByText(NO_RECORD)).toHaveLength(0)
    cleanup()
    const before = await setup(['taken', 'taken'], '09:40', true)
    renderWith(room(), before.ctx, before.me, before.me)
    await settle()
    expect(screen.getAllByText(NO_RECORD)).toHaveLength(1) // 적기 전에 온 말은 남긴다(R-1230-02)
  })
  it('답이 다르면(먹음 · 안 먹음) 두 말 모두 남는다', () => {
    const d = (id: string, hm: string, status: Dose['status']): Dose => ({
      id,
      scheduleId: id,
      bundleId: id,
      slot: null,
      plannedAt: `2026-12-07T${hm}:00`,
      quiet: false,
      status,
      movedAt: null,
    })
    const then = d('z', '15:00', null)
    const lines = [d('a', '09:00', 'taken'), d('b', '09:00', 'taken'), d('c', '09:00', 'not_taken')]
    expect(oneAfterEach(lines.map((done) => ({ done, then }))).map((l) => l.done.id)).toEqual(['a', 'c'])
  })
})
