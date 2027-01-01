// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { setAlertLevel } from '../app/guardianRoles'
import type { Row } from '../bridge/core'
import { saveLifeTimes } from '../data/lifeTimes'
import { memoryPeople } from '../data/people'
import {
  joinChanges,
  lineBy,
  lineKindOf,
  lineText,
  lineVisible,
  writeLine,
  applyLineOverrides,
} from '../data/recordLines'
import { newId, todayIso } from '../data/store'
import { ChatRoom } from '../screens/ChatRoom'
import { takenAt } from '../screens/Dose'
import { makeCtx, renderWith } from './render'
import { selfCtx } from './scenarioKit'

const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const lines = async (store: { select: (t: string, w?: Record<string, unknown>) => Promise<Row[]> }, person: string) =>
  (await store.select('chat_message', { person_id: person })).filter((m) => lineKindOf(m))

/** 명세 v4.29 'v4.28 변경' 2·3절 · B4 v4.24 C2: 사용자 입력 → 대화창 기록 줄 */
describe('UT-C2-RL-01 기록 줄 문구 틀', () => {
  it('틀에 값을 넣고 빈 꼬리는 지운다 · 같은 때 여러 바뀜은 한 줄', () => {
    expect(lineText('med_edit', { what: '점심 약', before: '12:30', after: '13:00', at: '14:02' })).toBe(
      '점심 약 12:30 → 13:00 · 14:02 바뀜',
    )
    expect(lineText('no_pain', { at: '21:30' })).toBe('오늘 아픈 곳 없음 · 21:30 기록됨')
    expect(lineText('med_add', { what: '약 3개' })).toBe('약 3개 등록')
    const v = joinChanges([
      { what: '점심', before: '12:30', after: '13:00' },
      { what: '저녁', before: '18:30', after: '19:00' },
    ])!
    expect(lineText('life_time', v)).toBe('점심 12:30 → 13:00, 저녁 18:30 → 19:00 · 바뀜')
  })
  it('관리자 값으로 덮으면(켜짐 · 문구) 그 값을 쓰고, 모르는 종류는 버린다', async () => {
    applyLineOverrides([
      { code: 'visit', tpl: '진료 {무엇} {이후}' },
      { code: 'nope', on: false },
    ])
    expect(lineText('visit', { what: '12/27 10:00', after: '적음' })).toBe('진료 12/27 10:00 적음')
    applyLineOverrides([{ code: 'prn', on: false }])
    const { ctx, me } = await selfCtx()
    await writeLine(ctx.store, { person: me, me, kind: 'prn', vals: { what: '두통약 1정' } })
    expect(await lines(ctx.store, me)).toHaveLength(0)
    applyLineOverrides([])
  })
})

describe('UT-C2-RL-02 보호자 폰 노출 · 누가', () => {
  const row = (kind: string, sender: string, target = '') =>
    ({
      id: 'x',
      kind: 'recorded_line',
      sender_id: sender,
      subject_key: `line:${kind}${target ? `:${target}` : ''}`,
    }) as Row
  it('all은 모두 · pair는 환자와 그 보호자 · self는 적은 사람만', () => {
    expect(lineVisible(row('visit', 'mom'), 'kid', 'kid')).toBe(true)
    expect(lineVisible(row('role', 'kid', 'dad'), 'dad', 'kid')).toBe(true)
    expect(lineVisible(row('role', 'kid', 'dad'), 'kid', 'kid')).toBe(true)
    expect(lineVisible(row('role', 'kid', 'dad'), 'mom', 'kid')).toBe(false)
    expect(lineVisible(row('alarm_set', 'mom'), 'mom', 'kid')).toBe(true)
    expect(lineVisible(row('alarm_set', 'mom'), 'kid', 'kid')).toBe(false)
    // 기록 줄이 아닌 말(옛 기록 줄 · 아픈 곳 줄)은 늘 보임
    expect(lineVisible({ id: 'y', kind: 'recorded_line', body: '머리 · 보통' } as Row, 'mom', 'kid')).toBe(true)
  })
  it('본인이 적으면 생략 · 다른 사람이 적으면 대신 적음 · 연결 줄은 붙이지 않음', () => {
    const name = () => '엄마'
    expect(lineBy(row('visit', 'kid'), 'kid', name)).toBe('')
    expect(lineBy(row('visit', 'mom'), 'kid', name)).toBe(' · 엄마가 대신 적음')
    expect(lineBy(row('link_on', 'mom'), 'kid', name)).toBe('')
    // D-1226-13: 가족이 자기 알림을 바꾼 것은 대신이 아님 · 남의 알림을 바꾸면 그대로 붙음
    expect(lineBy(row('role', 'mom', 'mom'), 'kid', name)).toBe('')
    expect(lineBy(row('role', 'mom', 'dad'), 'kid', name)).toBe(' · 엄마가 대신 적음')
  })
})

describe('UT-C2-RL-03 환자 혼자 · 입력 지점 → 대화방 알약 줄', () => {
  it('생활 시간을 바꾸면 C2에 가운데 알약 줄(처음 채움은 줄 없음)', async () => {
    const { ctx, me } = await selfCtx()
    await saveLifeTimes(ctx.store, me, { lunch: { at: '12:30', weekend: null } }, false, me)
    expect(await lines(ctx.store, me)).toHaveLength(0)
    await saveLifeTimes(ctx.store, me, { lunch: { at: '13:00', weekend: null } }, false, me)
    const got = await lines(ctx.store, me)
    expect(got.map((m) => m.body)).toEqual(['점심 12:30 → 13:00 · 바뀜'])
    renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, me)
    await settle()
    const pill = screen.getByTestId('C2-record-line')
    expect(pill.className).toBe('pill-note')
    expect(pill.textContent).toBe('점심 12:30 → 13:00 · 바뀜')
  })
  it('먹은 시각을 고치면 "아침 약 8:12 → 8:30 고침"', async () => {
    const { ctx, me } = await selfCtx()
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: 'x', status: 'active' })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: me,
      bundle_id: b,
      slot: 'morning',
      starts_date: todayIso(),
      ends_date: null,
    })
    const d = (await ctx.store.doses(todayIso(), me))[0]
    await takenAt(ctx.store, d, `${todayIso()}T08:12:00`, me, me)
    expect(await lines(ctx.store, me)).toHaveLength(0) // 처음 답은 답 말풍선(#1)
    const again = (await ctx.store.doses(todayIso(), me))[0]
    await takenAt(ctx.store, again, `${todayIso()}T08:30:00`, me, me)
    expect((await lines(ctx.store, me)).map((m) => m.body)).toEqual(['아침 약 8:12 → 8:30 고침'])
  })
})

describe('UT-C2-RL-04 보호자 · 아이(보호자 폰에서 대신)', () => {
  async function family() {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = mom
    const kid = await people.createOther({
      display_name: '하늘이',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    return { ctx, mom, kid }
  }
  it('보호자가 아이 방에 적으면 "엄마가 대신 적음"이 붙는다', async () => {
    const { ctx, mom, kid } = await family()
    await writeLine(ctx.store, { person: kid, me: mom, kind: 'visit', vals: { what: '12/27 10:00', after: '적음' } })
    renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, mom, kid)
    await settle()
    expect(screen.getByTestId('C2-record-line').textContent).toMatch(/^12\/27 10:00 진료 일정 적음 · .+ 대신 적음$/)
  })
  it('알림 받기 수준을 바꾸면 역할 줄(같은 값이면 없음) · 받는 보호자 id를 키에', async () => {
    const { ctx, mom, kid } = await family()
    const prefs = () => ctx.store.select('alert_pref', { person_id: kid, receiver_id: mom })
    await setAlertLevel(ctx.store, await prefs(), { person: kid, receiver: mom }, 'missed')
    await setAlertLevel(ctx.store, await prefs(), { person: kid, receiver: mom }, 'missed', mom)
    expect(await lines(ctx.store, kid)).toHaveLength(0)
    await setAlertLevel(ctx.store, await prefs(), { person: kid, receiver: mom }, 'every', mom)
    const got = await lines(ctx.store, kid)
    expect(got).toHaveLength(1)
    expect(String(got[0].body)).toMatch(/알림: 약을 안 먹었을 때만 → 약 시간마다$/)
    expect(got[0].subject_key).toBe(`line:role:${mom}`)
  })
})
