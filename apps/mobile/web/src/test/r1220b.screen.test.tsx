// @vitest-environment jsdom
import { act, cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { ChatRoom } from '../screens/ChatRoom'
import { makeCtx, renderWith } from './render'

/** 12/20 희성님 캡처: 기록 뒤에 생긴 '기록이 아직 없어요'(S7) 말풍선은 대화방에 보이지 않는다. 예시 이름은 지어낸 것 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const at = (hm: string) => new Date(`${todayIso()}T${hm}:00`).toISOString()

async function setup(alertAt: string) {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '하늘이', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: 'A약 묶음', status: 'active' })
  const m = newId()
  await ctx.store.write('medication', { id: m, person_id: me, bundle_id: b, name: 'A약', amount: 1, unit: '정' })
  const sc = newId()
  await ctx.store.write('dose_schedule', {
    id: sc,
    person_id: me,
    bundle_id: b,
    slot: null,
    fixed_time: '08:00',
    starts_date: todayIso(),
    ends_date: null,
  })
  await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id: sc, medication_id: m })
  const dose = (await ctx.store.doses(todayIso(), me))[0]
  await ctx.store.write('dose_occurrence', {
    id: dose.id,
    person_id: me,
    schedule_id: dose.scheduleId,
    local_date: todayIso(),
    status: 'taken',
    taken_at: at('11:40'),
    updated_at: at('11:40'),
  })
  await ctx.store.write('chat_message', {
    id: newId(),
    person_id: me,
    sender_kind: 'system',
    kind: 'news',
    subject_key: `alert:no_record:${dose.id}:guardian`,
    body: '하늘이의 아침 약 기록이 아직 없어요\n8:00 약 · 30분이 지났어요',
    created_at: alertAt,
  })
  renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, me)
  await settle()
}

describe('UT-C1-S7-01 기록 뒤 S7 말풍선', () => {
  afterEach(cleanup)
  it('기록보다 뒤에 생긴 말풍선은 보이지 않는다', async () => {
    await setup(at('11:41'))
    expect(screen.queryByText(/기록이 아직 없어요/)).toBeNull()
  })
  // R-1230-02(희성님 12/31): 적으면 먼저 온 소식도 치운다(옛 규칙 '기록 전에 온 말풍선은 남는다'를 대신함)
  it('기록 전에 온 말풍선도 적고 나면 치운다', async () => {
    await setup(at('08:30'))
    expect(screen.queryByText(/기록이 아직 없어요/)).toBeNull()
  })
})
