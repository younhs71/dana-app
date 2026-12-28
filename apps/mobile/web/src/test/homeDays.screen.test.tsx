// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { markMovePending } from '../data/transfers'
import { Home } from '../screens/Home'
import { makeCtx, renderWith, type Ctx, OFF } from './render'

/** 홈 어제 · 내일(명세 v4.91 H1y · H1t): 시계는 12/27 낮 12시 */
const NOW = new Date(2026, 11, 27, 12, 0)
beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

const settle = () => act(async () => new Promise((r) => setTimeout(r, 50)))
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
  await settle()
}
const press = (name: string | RegExp) => click(screen.getByRole('button', { name }))
const text = () => document.body.textContent ?? ''
const Y = '2026-12-26'

async function setup(): Promise<{ ctx: Ctx; me: string }> {
  const ctx = makeCtx()
  const me = await memoryPeople(ctx.store, ctx.me).createMe({
    display_name: '하늘이',
    birth_year: 1980,
    relation: 'self',
    phone_kind: 'own',
  })
  ctx.me.id = me
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('medication', {
    id: newId(),
    person_id: me,
    bundle_id: b,
    name: 'A약',
    source: 'manual',
    prescribed_date: addDays(todayIso(), -5),
    days_supply: 30,
    ends_date: null,
  })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: me,
    bundle_id: b,
    slot: 'morning',
    fixed_time: '08:00',
    starts_date: addDays(todayIso(), -5),
    ends_date: null,
  })
  await ctx.store.write('symptom_place', { id: newId(), person_id: me, name: '시험곳', sort_order: 99 })
  return { ctx, me }
}
async function home(ctx: Ctx, me: string) {
  renderWith(<Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={vi.fn()} />, ctx, me, me)
  await settle()
}
const lines = async (ctx: Ctx, me: string) =>
  (await ctx.store.select('chat_message', { person_id: me }))
    .filter((m) => String(m.subject_key ?? '').includes('past_fix') || String(m.body).includes('12/26'))
    .map((m) => String(m.body))

describe('H1 어제 · 내일', () => {
  it('날짜 줄: ‹ 어제 · › 내일 · 끝에서는 꺼짐 · 오늘로 돌아가기', async () => {
    const { ctx, me } = await setup()
    await home(ctx, me)
    expect(screen.getByTestId('H1-daybar').textContent).toContain('오늘 12월 27일 (일)')
    await press('어제')
    expect(screen.getByTestId('H1-daybar').textContent).toContain('어제 12월 26일 (토)')
    expect((screen.getByRole('button', { name: '어제' }) as HTMLButtonElement).disabled).toBe(true)
    await press('오늘로 돌아가기')
    await press('내일')
    expect(screen.getByTestId('H1-daybar').textContent).toContain('내일 12월 28일 (월)')
    expect((screen.getByRole('button', { name: '내일' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('좌우로 밀기: 오른쪽 = 어제, 왼쪽 = 다시 오늘. 세로로 굴리는 것은 그대로', async () => {
    const { ctx, me } = await setup()
    await home(ctx, me)
    const swipe = async (x: number, y = 0) => {
      const el = screen.getByTestId('day-swipe')
      await act(async () => {
        fireEvent.touchStart(el, { changedTouches: [{ clientX: 200, clientY: 200 }] })
        fireEvent.touchEnd(el, { changedTouches: [{ clientX: 200 + x, clientY: 200 + y }] })
      })
      await settle()
    }
    await swipe(100, 120)
    expect(screen.getByTestId('H1-daybar').textContent).toContain('오늘')
    await swipe(150)
    expect(screen.getByTestId('H1-daybar').textContent).toContain('어제')
    await swipe(-150)
    expect(screen.getByTestId('H1-daybar').textContent).toContain('오늘')
  })

  it('어제 약 적기 → 어제 회차에 저장 · 대화방 기록 줄 한 줄', async () => {
    const { ctx, me } = await setup()
    await home(ctx, me)
    await press('어제')
    expect(screen.getByTestId('H1-yesterday-meds').textContent).toContain('기록이 아직 없어요')
    await press('아침 약 적기')
    await press('안 먹었어요')
    expect(screen.getByTestId('H1-yesterday-meds').textContent).toContain('안 먹어요')
    const occ = await ctx.store.select('dose_occurrence', { person_id: me, local_date: Y })
    expect(occ.map((o) => o.status)).toEqual(['not_taken'])
    const got = await lines(ctx, me)
    expect(got).toHaveLength(1)
    expect(got[0]).toContain('12/26 아침 약 안 먹었어요')
    expect(got[0]).toContain('12:00 기록됨')
  })

  it('어제 아픈 곳 더하기: 시각을 골라야 남음 · 어제 날짜 · 중요 증상 단추 없음 → 고치기 · 지우기', async () => {
    const { ctx, me } = await setup()
    await home(ctx, me)
    await press('어제')
    await press('＋ 어제 아픈 곳 더하기')
    expect(text()).toContain('어제 어디가 아팠어요?')
    await press('시험곳')
    await click(document.querySelectorAll<HTMLElement>('.level5 button')[2])
    expect((screen.getByRole('button', { name: '어제 기록으로 남기기' }) as HTMLButtonElement).matches(OFF)).toBe(true)
    await click(screen.getByTestId('S1-past-time'))
    await click(screen.getByTestId('TP1-ok'))
    await press('어제 기록으로 남기기')
    const [rec] = await ctx.store.select('symptom_record', { person_id: me })
    expect(rec.local_date).toBe(Y)
    expect(todayIso(new Date(String(rec.started_at)))).toBe(Y)
    expect(rec.timer_started_at).toBeNull()
    expect(screen.getByTestId('H1-yesterday-pain').textContent).toContain('어제 아픈 곳 1번')
    await press('시험곳 고치기')
    await press('지우기')
    await press('정말 지울게요')
    expect(screen.getByTestId('H1-yesterday-pain').textContent).toContain('어제 아픈 곳 0번')
    expect(await lines(ctx, me)).toHaveLength(2)
  })

  it('내일은 보기만: 약 목록 · 누를 것 없음 · 진료가 내일이면 일정', async () => {
    const { ctx, me } = await setup()
    await ctx.store.write('visit', {
      id: newId(),
      person_id: me,
      starts_at: new Date(2026, 11, 28, 10, 0).toISOString(),
      hospital: '[병원]',
    })
    await home(ctx, me)
    await press('내일')
    expect(screen.getByTestId('H1-tomorrow-meds').textContent).toContain('내일 약 1번')
    expect(screen.getByTestId('H1-tomorrow-meds').querySelectorAll('button')).toHaveLength(0)
    expect(screen.getByTestId('H1-tomorrow-visit').textContent).toContain('10:00 진료')
    expect(text()).toContain('내일 약은 내일 적을 수 있어요')
  })

  it('날짜가 바뀌면 오늘로 돌아옴', async () => {
    const { ctx, me } = await setup()
    await home(ctx, me)
    await press('어제')
    vi.setSystemTime(new Date(2026, 11, 28, 0, 1))
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await press(/내일/)
    expect(screen.getByTestId('H1-daybar').textContent).toContain('내일 12월 29일')
  })
})

describe('이어 쓴 직후 홈: 약이 있는지 아직 모를 때', () => {
  afterEach(() => markMovePending(false))

  it('UT-WDR-H1-01: 폰이 약을 아직 못 읽었으면 "먹는 약을 적어 주세요" · 0/0을 보이지 않고, 읽으면 채운다', async () => {
    const { ctx, me } = await setup()
    const read = ctx.store.doses.bind(ctx.store)
    let open = () => {}
    const gate = new Promise<void>((r) => (open = r))
    ctx.store.doses = async (...a) => {
      await gate
      return read(...a)
    }
    await home(ctx, me)
    await settle()
    expect(text()).not.toContain('먹는 약을 적어 주세요')
    expect(text()).not.toContain('0/0')
    expect(text()).not.toContain('오늘 먹을 약이 없어요')
    open()
    await settle()
    expect(screen.getByTestId('H1-today').textContent).toContain('오늘 약 0/1')
  })

  it('UT-WDR-H1-02: 기록을 받는 중이면 홈 위에 한 줄, 약이 없다고 말하지 않는다', async () => {
    const ctx = makeCtx()
    const me = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '하늘이',
      birth_year: 1980,
      relation: 'self',
      phone_kind: 'own',
    })
    ctx.me.id = me
    markMovePending(true)
    await home(ctx, me)
    await settle()
    expect(screen.getByTestId('H1-moving').textContent).toMatch(/기록을 받아 오는 중이에요/)
    expect(text()).not.toContain('먹는 약을 적어 주세요')
    expect(text()).not.toContain('0/0')
  })

  it('UT-WDR-H1-03: 약이 정말 없는 사람에게는 지금처럼 약 추가를 권한다', async () => {
    const ctx = makeCtx()
    const me = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '하늘이',
      birth_year: 1980,
      relation: 'self',
      phone_kind: 'own',
    })
    ctx.me.id = me
    await home(ctx, me)
    await settle()
    expect(text()).toContain('먹는 약을 적어 주세요')
  })
})
