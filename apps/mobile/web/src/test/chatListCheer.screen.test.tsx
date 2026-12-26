// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { markRead, unreadOf } from '../data/reads'
import { ChatList } from '../screens/ChatList'
import { ChatRoom } from '../screens/ChatRoom'
import { renderWith } from './render'
import { selfCtx } from './scenarioKit'

/** D-1226-29: 응원(가족 방 줄)이 대화 목록 미리보기 · 안 읽음 수에 들어간다. 단독 · 보호자 폰 회귀 포함 */
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))))
const none = () => undefined
const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString()

async function setup() {
  const { ctx, me } = await selfCtx()
  const rooms = await ctx.store.select('chat_room', { person_id: me })
  const id = (kind: string) => rooms.find((r) => r.kind === kind)!.id
  const say = (kind: string, row: Record<string, unknown>) =>
    ctx.store.write('chat_message', { id: newId(), person_id: me, room_id: id(kind), quiet: false, ...row })
  return { ctx, me, say, yeonami: rooms.find((r) => r.kind === 'yeonami')! }
}

describe('D-1226-29 받은 응원과 대화 목록', () => {
  it('UT-C7-29: 받은 응원이 미리보기와 안 읽음 수에 보이고, 방을 열면 0', async () => {
    const { ctx, me, say, yeonami } = await setup()
    await say('yeonami', { sender_kind: 'yeonami', kind: 'card', body: '안녕하세요', created_at: at(9) })
    await say('family', { sender_kind: 'guardian', sender_id: 'mom', kind: 'cheer', body: '힘내', created_at: at(1) })
    renderWith(<ChatList tab={none} open={none} family={none} />, ctx, me, me)
    await flush()
    expect(screen.getByText('힘내')).toBeTruthy()
    expect(screen.getByLabelText('안 읽은 말 2개')).toBeTruthy()
    await markRead(ctx.store, yeonami, me)
    expect(await unreadOf(ctx.store, me, me)).toBe(0)
  })
  it('UT-C7-29b: 내 방에 안 보이는 가족용 소식은 미리보기 · 수에 없다(혼자 쓰는 폰은 그대로 0)', async () => {
    const { ctx, me, say } = await setup()
    expect(await unreadOf(ctx.store, me, me)).toBe(0)
    await say('yeonami', {
      sender_kind: 'system',
      kind: 'news',
      subject_key: 'alert:risk:r1:mom',
      body: '많이 아프대요',
      created_at: at(1),
    })
    renderWith(<ChatList tab={none} open={none} family={none} />, ctx, me, me)
    await flush()
    expect(screen.queryByText('많이 아프대요')).toBeNull()
    expect(screen.getByText('오늘 먹을 약 없음')).toBeTruthy()
    expect(await unreadOf(ctx.store, me, 'mom')).toBe(1)
  })
})

describe("D-1226-30 '○○가 대신 적음'", () => {
  it.each([
    ['엄마', '엄마가 대신 적음'],
    [null, '가족이 대신 적음'],
  ])('UT-C2-30: 관계 %s → 환자 폰 · 보호자 폰 모두 "%s"(실명은 안 보임)', async (guardian_name, want) => {
    const { ctx, me, say } = await setup()
    const mom = await memoryPeople(ctx.store, { id: null }).createMe({
      display_name: '서연',
      birth_year: 1985,
      relation: 'self',
      phone_kind: 'own',
    })
    await ctx.store.write('care_link', {
      id: newId(),
      person_id: me,
      guardian_id: mom,
      guardian_name,
      permission: 'manage',
    })
    await say('yeonami', {
      sender_kind: 'system',
      sender_id: mom,
      kind: 'recorded_line',
      subject_key: 'line:med_edit',
      body: '아침 약 8:00 → 9:00 · 바뀜',
      created_at: at(2),
    })
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_id: 'p',
      place_name: '배',
      severity: 3,
      severity_word: 'a3',
      started_at: at(1),
      created_at: at(1),
      local_date: todayIso(),
      entered_by: mom,
      entered_via: 'guardian',
    })
    for (const viewer of [me, mom]) {
      const r = renderWith(<ChatRoom onBack={none} addMed={none} go={none} />, ctx, viewer, me)
      await flush()
      expect(screen.getByTestId('C2-record-line').textContent).toContain(` · ${want}`)
      expect(screen.getByTestId('C2-symptom-line').textContent).toContain(` · ${want}`)
      r.unmount()
    }
  })
})
