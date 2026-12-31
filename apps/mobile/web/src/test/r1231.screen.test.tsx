// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Dose } from '../bridge/core'
import { lastTalk, unreadOf } from '../data/reads'
import { newId, todayIso } from '../data/store'
import { joinDoses, partsOf } from '../data/twins'
import { saveElderAnswer } from '../app/elder'
import { noteSwitches } from '../app/switches'
import { DEFAULT_LOOK, setLook } from '../ui/look'
import { Home } from '../screens/Home'
import { KidRoom } from '../screens/KidRoom'
import { KidShell } from '../screens/Kid'
import { SelfFirstCard, TodayCard } from '../screens/HomeFirst'
import { ThanksRow } from '../screens/HomeCards'
import { AlarmFull } from '../screens/AlarmFull'
import { DoseCard } from '../screens/Dose'
import { renderWith, type Ctx } from './render'
import { selfCtx } from './scenarioKit'
import { room } from './scenarioH.kit'

/** 희성님 12/31 결함: 지난 답 사라짐(D-1231-01) · 고마움 줄(D-1231-02) · 같은 시각 두 처방(D-1231-03) · 적은 뒤 소식(R-1230-02). 이름은 지어낸 것 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const tap = async (el: HTMLElement) => {
  fireEvent.click(el)
  await settle()
}
const count = (text: RegExp) => screen.queryAllByText(text).length
const NEWS = '하늘이의 아침 약 기록이 아직 없어요'

/** 처방 하나(약 여러 가지)를 그 시각에 */
async function rx(ctx: Ctx, person: string, names: string[], hm = '09:00') {
  const bundle = newId()
  const plan = newId()
  await ctx.store.write('med_bundle', {
    id: bundle,
    person_id: person,
    kind: 'bundle',
    name: names[0],
    status: 'active',
  })
  await ctx.store.write('dose_schedule', {
    id: plan,
    person_id: person,
    bundle_id: bundle,
    slot: null,
    fixed_time: hm,
    starts_date: '2026-12-01',
    ends_date: null,
  })
  const meds: string[] = []
  for (const name of names) {
    const id = newId()
    meds.push(id)
    await ctx.store.write('medication', { id, person_id: person, bundle_id: bundle, name, amount: 1, unit: '정' })
    await ctx.store.write('schedule_item', { id: newId(), person_id: person, schedule_id: plan, medication_id: id })
  }
  return meds
}
const occs = (ctx: Ctx, person: string) => ctx.store.select('dose_occurrence', { person_id: person })
const statuses = async (ctx: Ctx, person: string) => (await occs(ctx, person)).map((o) => String(o.status)).sort()
async function noRecord(ctx: Ctx, person: string, id: string) {
  await ctx.store.write('chat_message', {
    id: newId(),
    person_id: person,
    sender_kind: 'system',
    kind: 'news',
    subject_key: `alert:no_record:${id}:mom`,
    body: `${NEWS}\n9:00 약 · 30분이 지났어요`,
    created_at: new Date().toISOString(),
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 7, 9, 40))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('D-1231-01 지난 날의 답이 방에 남는다', () => {
  // 환자 혼자 · 환자+보호자(환자 폰) · 보호자 폰
  for (const [who, viewer, news] of [
    ['환자 혼자', 'self', false],
    ['가족과 이은 환자', 'self', true],
    ['보호자 폰의 그 방', 'mom', true],
  ] as const)
    it(who, async () => {
      const { ctx, me } = await selfCtx()
      await rx(ctx, me, ['A약'])
      const [d] = await ctx.store.doses(todayIso(), me)
      if (news) await noRecord(ctx, me, d.id)
      vi.setSystemTime(new Date(2026, 11, 7, 9, 45))
      await ctx.store.answer(d.id, 'taken', { personId: me })
      vi.setSystemTime(new Date(2026, 11, 8, 8, 0))
      renderWith(room(), ctx, viewer === 'self' ? me : 'mom', me)
      await settle()
      expect(screen.getByTestId('C2-past').textContent).toContain('먹었어요')
      // R-1230-02(12/31 18:33): 적기 전에 온 소식은 그대로 남는다
      expect(count(/기록이 아직 없어요/)).toBe(news ? 1 : 0)
    })

  it('지난 날 아픈 곳을 오늘 적어도 날짜 줄이 섞이지 않는다', async () => {
    const { ctx, me } = await selfCtx()
    const pain = (place_name: string, date: string) =>
      ctx.store.write('symptom_record', {
        id: newId(),
        person_id: me,
        place_name,
        severity: 2,
        started_at: new Date(`${date}T08:00:00`).toISOString(),
        local_date: date,
        created_at: new Date().toISOString(),
      })
    await pain('머리', '2026-12-07')
    await pain('배', '2026-12-05')
    await pain('목', '2026-12-06')
    renderWith(room(), ctx, me, me)
    await settle()
    const days = [...document.querySelectorAll('.day-line')].map((e) => e.textContent)
    expect(days).toEqual(['12월 5일', '12월 6일', '오늘 12월 7일'])
  })

  it('아이 방(보호자 폰)과 아이 폰에도 어제 답이 남는다', async () => {
    const { ctx, me } = await selfCtx(2017)
    await rx(ctx, me, ['A약'])
    const [d] = await ctx.store.doses(todayIso(), me)
    await ctx.store.answer(d.id, 'taken', { personId: me })
    vi.setSystemTime(new Date(2026, 11, 8, 8, 0))
    renderWith(<KidRoom onBack={vi.fn()} settings={vi.fn()} phrases={vi.fn()} />, ctx, 'mom', me)
    await settle()
    expect(screen.getAllByText(/먹었어요\?/).length).toBeGreaterThan(0)
    expect(document.querySelector('main')?.textContent).toContain('✓ 먹')
    cleanup()
    renderWith(<KidShell />, ctx, me, me)
    await settle()
    await tap(screen.getByText('좋아요, 같이 해요'))
    expect(document.body.textContent).toContain('먹었어')
  })
})

describe('D-1231-03 같은 시각 두 처방은 한 번만 묻는다', () => {
  async function two() {
    const { ctx, me } = await selfCtx()
    const a = await rx(ctx, me, ['A약', 'B약'])
    const b = await rx(ctx, me, ['C약'])
    await rx(ctx, me, ['D약'], '15:00')
    return { ctx, me, a, b }
  }
  const nine = async (ctx: Ctx, me: string) =>
    joinDoses(await ctx.store.doses(todayIso(), me)).filter((d) => d.plannedAt.includes('T09:00'))

  it('대화방: 물음 하나, 먹었어요 한 번에 두 처방 모두 적힌다', async () => {
    const { ctx, me } = await two()
    renderWith(room(), ctx, me, me)
    await settle()
    expect(screen.getAllByTestId('C1-ask')).toHaveLength(1)
    expect(screen.getByTestId('C1-ask').textContent).toContain('3가지')
    await tap(screen.getByRole('button', { name: '먹었어요' }))
    expect(await statuses(ctx, me)).toEqual(['taken', 'taken'])
    expect(screen.getAllByTestId('C2-answer')).toHaveLength(1)
  })

  it('조금 있다가도 두 처방 모두 미루고 한 줄로 보인다', async () => {
    const { ctx, me } = await two()
    renderWith(room(), ctx, me, me)
    await settle()
    await tap(screen.getByRole('button', { name: '조금 있다가' }))
    await tap(screen.getByRole('button', { name: '10분 뒤' }))
    expect(await statuses(ctx, me)).toEqual(['postponed', 'postponed'])
    expect(await nine(ctx, me)).toHaveLength(1)
  })

  it('한 처방만 먹었으면 일부만으로: 약마다 자기 처방에 적히고 한 줄로 남는다', async () => {
    const { ctx, me, b } = await two()
    const [d] = await nine(ctx, me)
    renderWith(<DoseCard dose={d} />, ctx, me, me)
    await settle()
    await tap(screen.getByTestId('C1-partial'))
    await tap(screen.getByTestId(`C2-part-${b[0]}`))
    await tap(screen.getByTestId('C2-part-save'))
    expect(await statuses(ctx, me)).toEqual(['not_taken', 'taken'])
    cleanup()
    const after = await nine(ctx, me)
    expect(after).toHaveLength(1)
    renderWith(<DoseCard dose={after[0]} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('C2-partial').textContent).toContain('3가지 중 2가지 먹음 · C약 안 먹음')
    // 먹은 약 고치기: C약도 켜면 둘 다 먹음
    await tap(screen.getByTestId('C2-part-fix'))
    await tap(screen.getByTestId(`C2-part-${b[0]}`))
    await tap(screen.getByTestId('C2-part-save'))
    expect(await statuses(ctx, me)).toEqual(['taken', 'taken'])
  })

  it('처방 하나 안에서 약 하나만 빼도 그 처방에만 예외가 남는다', async () => {
    const { ctx, me, a } = await two()
    const [d] = await nine(ctx, me)
    renderWith(<DoseCard dose={d} />, ctx, me, me)
    await settle()
    await tap(screen.getByTestId('C1-partial'))
    await tap(screen.getByTestId(`C2-part-${a[1]}`))
    await tap(screen.getByTestId('C2-part-save'))
    expect(await statuses(ctx, me)).toEqual(['taken', 'taken'])
    const ex = (await ctx.store.select('dose_exception', { person_id: me })).filter((e) => !e.deleted_at)
    expect(ex.map((e) => e.medication_id)).toEqual([a[1]])
  })

  it('알림 단추로 한 처방만 답했으면 남은 처방을 따로 묻는다', async () => {
    const { ctx, me } = await two()
    const raw = (await ctx.store.doses(todayIso(), me)).filter((d) => d.plannedAt.includes('T09:00'))
    await ctx.store.answer(raw[0].id, 'taken', { personId: me })
    renderWith(room(), ctx, me, me)
    await settle()
    expect(screen.getAllByTestId('C1-ask')).toHaveLength(1)
    await tap(screen.getByRole('button', { name: '먹었어요' }))
    expect(await statuses(ctx, me)).toEqual(['taken', 'taken'])
    expect(await nine(ctx, me)).toHaveLength(1)
  })

  it('홈: 첫 카드 한 번에 두 처방, 오늘 약은 1/2', async () => {
    const { ctx, me } = await two()
    renderWith(<SelfFirstCard addMed={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('H1-first').textContent).toContain('3가지')
    await tap(screen.getByTestId('H1-took'))
    expect(await statuses(ctx, me)).toEqual(['taken', 'taken'])
    cleanup()
    renderWith(<TodayCard guardian={false} openRoom={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('H1-today').textContent).toContain('오늘 약 1/2')
  })

  it('알람 화면: 두 번째 처방이 울려도 같은 회차로 답한다', async () => {
    const { ctx, me } = await two()
    const raw = (await ctx.store.doses(todayIso(), me)).filter((d) => d.plannedAt.includes('T09:00'))
    renderWith(<AlarmFull occurrenceId={raw[1].id} onClose={vi.fn()} />, ctx, me, me)
    await settle()
    await tap(screen.getByTestId('N2-taken'))
    expect(await statuses(ctx, me)).toEqual(['taken', 'taken'])
  })

  it('아이 방: 물음 하나, 대신 적기 한 번에 두 처방', async () => {
    const { ctx, me } = await selfCtx(2017)
    await rx(ctx, me, ['A약'])
    await rx(ctx, me, ['B약'])
    await ctx.store.write('care_link', { id: newId(), person_id: me, guardian_id: 'mom', permission: 'manage' })
    renderWith(<KidRoom onBack={vi.fn()} settings={vi.fn()} phrases={vi.fn()} />, ctx, 'mom', me)
    await settle()
    expect(screen.getAllByText(/먹을 시간이에요/)).toHaveLength(1)
    await tap(screen.getByTestId('F3-record'))
    await tap(screen.getByTestId('F3b-taken'))
    expect(await statuses(ctx, me)).toEqual(['taken', 'taken'])
  })

  it('어르신: 홈 카드 하나, 방에서 답한 것이 다음 날에도 한 줄로 남는다', async () => {
    noteSwitches({ elder_ui: true })
    setLook({ large: true })
    saveElderAnswer('large')
    const { ctx, me } = await two()
    const home = <Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={vi.fn()} sheet={vi.fn()} />
    renderWith(home, ctx, me, me)
    await settle()
    expect(screen.getAllByTestId('E1a-due')).toHaveLength(1)
    expect(screen.getByTestId('E1a-due').textContent).toContain('A약 1정 · B약 1정 · C약 1정')
    await tap(screen.getByTestId('E1a-taken'))
    expect(await statuses(ctx, me)).toEqual(['taken', 'taken'])
    // 고치기: 안 먹었어요로 바꾸면 두 처방 모두
    await tap(screen.getByTestId('E1-fix'))
    await tap(screen.getByTestId('E9-not'))
    expect(await statuses(ctx, me)).toEqual(['not_taken', 'not_taken'])
    cleanup()
    vi.setSystemTime(new Date(2026, 11, 8, 8, 0))
    renderWith(room(), ctx, me, me)
    await settle()
    expect(count(/안 먹어요/)).toBe(1)
    setLook({ ...DEFAULT_LOOK })
    noteSwitches({ elder_ui: false })
    localStorage.clear()
  })

  it('다음 날에도 한 줄로 남는다', async () => {
    const { ctx, me } = await two()
    renderWith(room(), ctx, me, me)
    await settle()
    await tap(screen.getByRole('button', { name: '먹었어요' }))
    cleanup()
    vi.setSystemTime(new Date(2026, 11, 8, 8, 0))
    renderWith(room(), ctx, me, me)
    await settle()
    expect(screen.getAllByTestId('C2-past')).toHaveLength(1)
  })

  it('시각 · 때 · 답이 다르면 합치지 않는다', () => {
    const d = (id: string, hm: string, status: Dose['status'], movedAt: string | null = null): Dose => ({
      id,
      scheduleId: id,
      bundleId: id,
      slot: null,
      plannedAt: `2026-12-07T${hm}:00`,
      quiet: false,
      status,
      movedAt,
    })
    const ids = (list: Dose[]) =>
      joinDoses(list).map((x) =>
        partsOf(x)
          .map((p) => p.id)
          .join('+'),
      )
    expect(ids([d('a', '09:00', null), d('b', '09:20', null)])).toEqual(['a', 'b'])
    expect(ids([d('a', '09:00', null), { ...d('b', '09:00', null), slot: 'lunch' }])).toEqual(['a', 'b'])
    expect(ids([d('a', '09:00', 'taken'), d('b', '09:00', null)])).toEqual(['a', 'b'])
    // 네이티브는 답하지 않은 회차의 status를 빼고 보낸다
    expect(ids([d('a', '09:00', null), { ...d('b', '09:00', null), status: undefined as never }])).toEqual(['a+b'])
    const later = (id: string, at: string) => d(id, '09:00', 'postponed', `2026-12-07T${at}Z`)
    expect(ids([later('a', '00:30:59'), later('b', '00:31:01'), later('c', '01:00:00')])).toEqual(['a+b', 'c'])
    expect(joinDoses([d('a', '09:00', 'not_taken'), d('b', '09:00', 'taken')])[0]).toMatchObject({
      id: 'b',
      status: 'taken',
    })
  })
})

describe("적은 뒤에도 먼저 온 '기록이 아직 없어요'는 남는다(R-1230-02, 12/31 18:33)", () => {
  it('가족 방 · 안 읽은 수 · 목록 미리보기가 같다', async () => {
    const { ctx, me } = await selfCtx()
    await rx(ctx, me, ['A약'])
    const [d] = await ctx.store.doses(todayIso(), me)
    await noRecord(ctx, me, d.id)
    expect(await unreadOf(ctx.store, me, 'mom')).toBe(1)
    expect(String((await lastTalk(ctx.store, me, 'mom'))?.body)).toContain(NEWS)
    vi.setSystemTime(new Date(2026, 11, 7, 9, 45))
    await ctx.store.answer(d.id, 'not_taken', { personId: me })
    expect(await unreadOf(ctx.store, me, 'mom')).toBe(1)
    expect(String((await lastTalk(ctx.store, me, 'mom'))?.body)).toContain(NEWS)
    renderWith(room(), ctx, 'mom', me)
    await settle()
    expect(count(/기록이 아직 없어요/)).toBe(1)
  })
})

describe('D-1231-02 고마움 줄', () => {
  it('내가 답한 뒤에는 기본 줄, 새 응원이 오면 다시 그 말', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('care_link', { id: newId(), person_id: me, guardian_id: 'mom', guardian_name: '엄마' })
    const cheer = (sender: string, body: string, min: number) =>
      ctx.store.write('chat_message', {
        id: newId(),
        person_id: me,
        sender_kind: sender === me ? 'person' : 'guardian',
        sender_id: sender,
        kind: 'cheer',
        body,
        created_at: new Date(2026, 11, 7, 9, min).toISOString(),
      })
    const text = async () => {
      renderWith(<ThanksRow />, ctx, me, me)
      await settle()
      const out = screen.getByTestId('H1-thanks').textContent
      cleanup()
      return out
    }
    await cheer('mom', '잘했어!', 0)
    expect(await text()).toContain('잘했어!')
    await cheer(me, '고마워요', 5)
    expect(await text()).toContain('가족에게 고마움 보내기')
    expect(await text()).not.toContain('잘했어!')
    await cheer('mom', '오늘도 힘내', 10)
    expect(await text()).toContain('오늘도 힘내')
  })
})
