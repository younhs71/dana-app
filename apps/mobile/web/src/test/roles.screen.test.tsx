// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { roomName } from '../app/rooms'
import { alertLevel, canSetWrite, setAlertLevel } from '../app/guardianRoles'
import { pickGuide } from '../screens/RoleGuide'
import { FamilyList, PersonAlarm } from '../screens/Settings'
import { memoryPeople } from '../data/people'
import { memoryStore, newId } from '../data/store'
import { makeCtx, renderWith } from './render'

/** 방 구조 · 보호자 역할 설계 v4.0(희성님 12/19) · 와이어프레임 B4 v4.11. 사람 이름은 지어낸 것 */

const persons = [
  { id: 'me', display_name: '엄마', phone_kind: 'own' },
  { id: 'kid', display_name: '하늘이', phone_kind: 'child' },
  { id: 'v', display_name: '하늘이', phone_kind: 'none' },
]
const link = (person: string, guardian: string, extra: Record<string, unknown> = {}) => ({
  id: newId(),
  person_id: person,
  guardian_id: guardian,
  guardian_name: guardian === 'me' ? '엄마' : '아빠',
  permission: 'manage',
  ...extra,
})

describe('UT-RMN-01 방 이름 규칙', () => {
  it('내 방 · 보호자 1명 · 2명 이상 · 가상 환자 · 방 머리', () => {
    expect(roomName({ person: 'me', me: 'me', persons, links: [] })).toBe('엄마 방')
    const one = [link('kid', 'me')]
    expect(roomName({ person: 'kid', me: 'me', persons, links: one })).toBe('하늘이 · 엄마 방')
    expect(roomName({ person: 'kid', me: 'me', persons, links: one, header: true })).toBe('하늘이 · 나 방')
    const two = [link('kid', 'me'), link('kid', 'dad')]
    expect(roomName({ person: 'kid', me: 'me', persons, links: two })).toBe('하늘이 · 가족 방')
    expect(roomName({ person: 'v', me: 'me', persons, links: [link('v', 'me')] })).toBe('하늘이 방')
  })
})

describe('UT-GRD-01 알림 받기 3수준 · 대신 적기 바꾸는 사람', () => {
  it('on_time 켬 = 약 시간마다 · no_record만 = 약을 안 먹었을 때만 · 둘 다 끔 = 안 받음', () => {
    expect(
      alertLevel([
        { id: 'x', kind: 'on_time', enabled: true },
        { id: 'x', kind: 'no_record', enabled: true },
      ]),
    ).toBe('every')
    expect(
      alertLevel([
        { id: 'x', kind: 'on_time', enabled: false },
        { id: 'x', kind: 'no_record', enabled: true },
      ]),
    ).toBe('missed')
    expect(
      alertLevel([
        { id: 'x', kind: 'on_time', enabled: 0 },
        { id: 'x', kind: 'no_record', enabled: false },
      ]),
    ).toBe('off')
  })
  it('고르면 on_time · no_record 줄을 맞춘다', async () => {
    const store = memoryStore('local')
    const a = newId()
    const b = newId()
    await store.write('alert_pref', { id: a, person_id: 'kid', receiver_id: 'me', kind: 'on_time', enabled: false })
    await store.write('alert_pref', { id: b, person_id: 'kid', receiver_id: 'me', kind: 'no_record', enabled: true })
    const rows = () => store.select('alert_pref', { person_id: 'kid' })
    await setAlertLevel(store, await rows(), { person: 'kid', receiver: 'me' }, 'every')
    expect(alertLevel(await rows())).toBe('every')
    await setAlertLevel(store, await rows(), { person: 'kid', receiver: 'me' }, 'off')
    expect(alertLevel(await rows())).toBe('off')
  })
  it('대신 적기: 본인 폰 어른은 본인만, 아이 · 가상 환자는 대신 적기 켠 보호자', () => {
    const adult = { id: 'gm', phone_kind: 'own' }
    expect(canSetWrite(adult, 'gm', [])).toBe(true)
    expect(canSetWrite(adult, 'me', [link('gm', 'me')])).toBe(false)
    expect(canSetWrite(persons[1], 'me', [link('kid', 'me')])).toBe(true)
    expect(canSetWrite(persons[1], 'me', [link('kid', 'me', { permission: 'view' })])).toBe(false)
  })
})

describe('UT-SC17-01 알림 받기 안내 SC17 · SC18', () => {
  const day = new Date('2026-12-07T10:00:00')
  const base = { persons, prefs: [], msgs: [], now: day, done: [] as string[] }
  it('보호자가 방을 처음 열 때 SC17-a, 본 뒤 첫 알림이 오면 SC17-b', () => {
    const links = [link('kid', 'me')]
    expect(pickGuide({ ...base, me: 'me', person: 'kid', links })?.code).toBe('SC17-a')
    const done = ['SC17-a:me:kid']
    expect(pickGuide({ ...base, me: 'me', person: 'kid', links, done })).toBeNull()
    const msgs = [{ id: 'm', subject_key: 'alert:no_record:o1:me', created_at: day.toISOString() }]
    expect(pickGuide({ ...base, me: 'me', person: 'kid', links, done, msgs })?.code).toBe('SC17-b')
  })
  it("'매번'으로 올린 지 7일 뒤 SC17-c", () => {
    const links = [link('kid', 'me')]
    const done = ['SC17-a:me:kid']
    const prefs = [
      {
        id: 'p',
        person_id: 'kid',
        receiver_id: 'me',
        kind: 'on_time',
        enabled: true,
        updated_at: '2026-11-29T09:00:00Z',
      },
    ]
    expect(pickGuide({ ...base, me: 'me', person: 'kid', links, done, prefs })?.code).toBe('SC17-c')
  })
  it('UT-SC18-01N: 환자 본인 폰은 보호자마다 SC18 한 번 · 아이 폰 · 조용한 시간 · 걱정 소식 뒤에는 없음', () => {
    const links = [link('me', 'dad')]
    expect(pickGuide({ ...base, me: 'me', person: 'me', links })?.code).toBe('SC18')
    expect(pickGuide({ ...base, me: 'me', person: 'me', links, done: ['SC18:me:dad'] })).toBeNull()
    expect(pickGuide({ ...base, me: 'kid', person: 'kid', links: [link('kid', 'me')] })).toBeNull()
    const night = new Date('2026-12-07T23:00:00')
    expect(pickGuide({ ...base, me: 'me', person: 'me', links, now: night })).toBeNull()
    const msgs = [
      { id: 'm', subject_key: 'alert:risk:r1:me', created_at: new Date(day.getTime() - 600_000).toISOString() },
    ]
    expect(pickGuide({ ...base, me: 'me', person: 'me', links, msgs })).toBeNull()
  })
})

describe('UT-GM8-05 · UT-X3-12 화면 용어', () => {
  beforeEach(() => localStorage.clear())
  async function family() {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1985, relation: 'self', phone_kind: 'own' })
    const kid = await people.createOther({
      display_name: '하늘이',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
      guardian_name: '엄마',
    })
    return { ctx, me, kid }
  }
  it('GM8: 알림 받기(처음 약을 안 먹었을 때만) · 매번으로 올리기 · 알림 방식 소리 알림', async () => {
    const { ctx, me, kid } = await family()
    renderWith(<PersonAlarm onBack={vi.fn()} lifeTime={vi.fn()} />, ctx, me, kid)
    const level = await screen.findByTestId('GM8-level')
    expect(level.textContent).toMatch(/약을 안 먹었을 때만 · 약 시각 30분 뒤/)
    expect((await screen.findByTestId('GM8-style')).textContent).toMatch(/소리 알림 ›/)
    fireEvent.click(await screen.findByTestId('GM8-every'))
    await waitFor(async () =>
      expect(alertLevel(await ctx.store.select('alert_pref', { person_id: kid, receiver_id: me }))).toBe('every'),
    )
  })
  it("X3: '대신 적기 켬 · 알림: 약을 안 먹었을 때만', 아이는 대신 적기 켠 보호자가 바꿈", async () => {
    const { ctx, me, kid } = await family()
    const dad = newId()
    await ctx.store.write('person', { id: dad, display_name: '아빠' })
    await ctx.store.write('care_link', {
      id: newId(),
      person_id: kid,
      guardian_id: dad,
      guardian_name: '아빠',
      permission: 'manage',
    })
    renderWith(<FamilyList onBack={vi.fn()} invite={vi.fn()} />, ctx, me, kid)
    expect(await screen.findAllByText(/대신 적기 켬 · 알림: 약을 안 먹었을 때만/)).toHaveLength(1) // 나(엄마)
    expect(screen.getAllByText(/대신 적기 켬 · 알림: 안 받음/)).toHaveLength(1) // 아빠(알림 줄 없음)
    expect(screen.getAllByRole('button', { name: '바꾸기' }).length).toBeGreaterThan(0)
    expect(screen.queryByText(/보기와 같이 기록/)).toBeNull()
  })
})
