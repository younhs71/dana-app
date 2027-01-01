// @vitest-environment jsdom
import { act, screen, fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { Home } from '../screens/Home'
import { makeCtx, renderWith } from './render'

/** 시나리오 연결 2차(홈 H1 · H2): 시계는 날짜만 고정(2026-12-07). 시험 제목에 시나리오 ID를 둔다 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 40)))
const home = () => <Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={vi.fn()} />
const at = (h: number, m = 0) => vi.setSystemTime(new Date(2026, 11, 7, h, m))
const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`

async function solo() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me }
}
async function med(ctx: ReturnType<typeof makeCtx>, person: string, time: string, extra: Record<string, unknown> = {}) {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: person, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: person,
    bundle_id: b,
    slot: null,
    fixed_time: time,
    starts_date: todayIso(),
    ends_date: null,
    ...extra,
  })
}
const first = () => screen.getByTestId('H1-first').textContent ?? ''

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  at(9, 0)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('H1 인사 · 다음 약 카드', () => {
  it.each([
    ['UT-H1-02', 9, '좋은 아침이에요'],
    ['UT-H1-03', 14, '좋은 오후예요'],
    ['UT-H1-04', 20, '편안한 저녁이에요'],
    ['UT-OVW-03', 0, '편안한 밤이에요'],
  ])('%s: %i시 → 인사 "%s"', async (_id, h, word) => {
    at(h as number)
    const { ctx, me } = await solo()
    renderWith(home(), ctx, me, me)
    await settle()
    expect(document.querySelector('.hello-title')?.textContent).toContain(word as string)
  })
  it('UT-H1-05: 다음 약 3시간 뒤 → "3시간 뒤"(와이어프레임 문구)', async () => {
    const { ctx, me } = await solo()
    await med(ctx, me, hhmm(12, 0))
    renderWith(home(), ctx, me, me)
    await settle()
    expect(first()).toContain('3시간 뒤')
  })
  it('UT-H1-06: 45분 뒤 → "45분 뒤"(와이어프레임 문구)', async () => {
    const { ctx, me } = await solo()
    await med(ctx, me, hhmm(9, 45))
    renderWith(home(), ctx, me, me)
    await settle()
    expect(first()).toContain('45분 뒤')
  })
  it('UT-H1-07: 1시간 30분 뒤 → "1시간 30분 뒤"(와이어프레임 문구)', async () => {
    const { ctx, me } = await solo()
    await med(ctx, me, hhmm(10, 30))
    renderWith(home(), ctx, me, me)
    await settle()
    expect(first()).toContain('1시간 30분 뒤')
  })
  it('UT-H1-08: 시각 지남 → "지금"', async () => {
    const { ctx, me } = await solo()
    await med(ctx, me, hhmm(8, 50))
    renderWith(home(), ctx, me, me)
    await settle()
    expect(first()).toContain('지금')
  })
  it('UT-H1-09(홈): 오늘 약 다 함 → 홈 첫 카드 "오늘 약 다 했어요"', async () => {
    const { ctx, me } = await solo()
    await med(ctx, me, hhmm(8, 50))
    const d = (await ctx.store.doses(todayIso(), me))[0]
    await ctx.store.answer(d.id, 'taken', { personId: me })
    renderWith(home(), ctx, me, me)
    await settle()
    expect(first()).toContain('오늘 약 다 했어요')
  })
  it('UT-H1-10: 오늘 약 목록 → 먹었어요 · 안 먹어요 · 다음 · 남음 구분', async () => {
    const { ctx, me } = await solo()
    await med(ctx, me, hhmm(7, 0))
    await med(ctx, me, hhmm(8, 0))
    await med(ctx, me, hhmm(12, 0))
    await med(ctx, me, hhmm(18, 0))
    const ds = await ctx.store.doses(todayIso(), me)
    const by = (t: string) => ds.find((d) => d.plannedAt.includes(`T${t}`))!
    await ctx.store.answer(by('07:00').id, 'taken', { personId: me })
    await ctx.store.answer(by('08:00').id, 'not_taken', { personId: me })
    renderWith(home(), ctx, me, me)
    await settle()
    const rows = Array.from(document.querySelectorAll('.tc-right')).map((e) => e.textContent)
    expect(rows).toEqual(['먹었어요', '안 먹어요', '다음', '남음'])
  })
  it('UT-H1-12: 앞에서 잇달아 먹은 회차는 한 줄로 접고, 누르면 펼친다', async () => {
    const { ctx, me } = await solo()
    for (const h of [7, 8, 12]) await med(ctx, me, hhmm(h, 0))
    for (const d of (await ctx.store.doses(todayIso(), me)).slice(0, 2))
      await ctx.store.answer(d.id, 'taken', { personId: me })
    renderWith(home(), ctx, me, me)
    await settle()
    const rows = () => Array.from(document.querySelectorAll('.tc-right')).map((e) => e.textContent)
    expect(rows()).toEqual(['2번 먹음', '다음'])
    fireEvent.click(screen.getByTestId('H1-eaten'))
    expect(rows()).toEqual(['먹었어요', '먹었어요', '다음'])
  })
  it('UT-H1-11: 대화로 보기 › → 그 사람 방으로(openRoom 호출)', async () => {
    const { ctx, me } = await solo()
    const openRoom = vi.fn()
    renderWith(<Home tab={vi.fn()} addMed={vi.fn()} openRoom={openRoom} go={vi.fn()} />, ctx, me, me)
    await settle()
    await act(async () => {
      screen.getByText('대화로 보기 ›').click()
    })
    expect(openRoom).toHaveBeenCalled()
  })
})

describe('H2 홈 아래', () => {
  it('UT-H2-04: 약 남은 양 7일 이하 → "곧 떨어져요"', async () => {
    const { ctx, me } = await solo()
    await ctx.store.write('medication', {
      id: newId(),
      person_id: me,
      name: 'A약',
      starts_date: todayIso(),
      ends_date: '2026-12-10',
    })
    renderWith(home(), ctx, me, me)
    await settle()
    expect(document.body.textContent).toContain('약 남은 양 · 곧 떨어져요')
  })
  it('UT-H2-05: 약 남은 양 8일 이상 → 홈에는 카드 없음(곧 떨어질 때만)', async () => {
    const { ctx, me } = await solo()
    await ctx.store.write('medication', {
      id: newId(),
      person_id: me,
      name: 'A약',
      starts_date: todayIso(),
      ends_date: '2026-12-20',
    })
    renderWith(home(), ctx, me, me)
    await settle()
    expect(document.body.textContent).not.toContain('약 남은 양')
  })
  it('UT-H2-06·UT-H2-07·UT-H1v-01: 진료 당일 → "오늘", 3일 전 → "D-3"', async () => {
    const { ctx, me } = await solo()
    await ctx.store.write('visit', { id: newId(), person_id: me, starts_at: '2026-12-10T10:00:00', hospital: '병원' })
    renderWith(home(), ctx, me, me)
    await settle()
    expect(document.body.textContent).toContain('D-3')
    document.body.innerHTML = ''
    at(10, 0)
    const c2 = await solo()
    await c2.ctx.store.write('visit', {
      id: newId(),
      person_id: c2.me,
      starts_at: '2026-12-07T15:00:00',
      hospital: '병원',
    })
    renderWith(home(), c2.ctx, c2.me, c2.me)
    await settle()
    expect(document.body.textContent).toContain('오늘 진료가 있어요')
    expect(document.body.textContent).toContain('오후 3:00 · 병원')
    expect(document.body.textContent).toContain('오늘 진료 · 열기')
  })
})
