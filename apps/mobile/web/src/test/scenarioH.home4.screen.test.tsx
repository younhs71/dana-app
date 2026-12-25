// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useApp } from '../app/context'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { Everyone } from './../screens/Everyone'
import { GuardianHome } from '../screens/GuardianHome'
import { Home } from '../screens/Home'
import { PersonChips } from '../screens/PersonChips'
import { makeCtx, renderWith, type Ctx } from './render'

/** 시나리오 연결 4차(홈 아래 H2 · 보호자 홈 G4 · 여러 명 전체 GM1): 시계는 낮 12시로 고정. 시험 제목에 시나리오 ID를 둔다 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 50)))
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const text = () => document.body.textContent ?? ''
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 7, 12, 0) })
})
afterEach(() => vi.useRealTimers())

async function people(kidKind = true) {
  const ctx = makeCtx()
  const p = memoryPeople(ctx.store, ctx.me)
  const mom = await p.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = mom
  const kid = kidKind
    ? await p.createOther({ display_name: '하늘', birth_year: 2016, relation: 'child', phone_kind: 'child' })
    : null
  const kid2 = kidKind
    ? await p.createOther({ display_name: '바다', birth_year: 2018, relation: 'child', phone_kind: 'child' })
    : null
  return { ctx, mom, kid, kid2 }
}
async function kidMorningDose(ctx: Ctx, kid: string) {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: kid, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: kid,
    bundle_id: b,
    slot: 'morning',
    fixed_time: '08:00',
    starts_date: todayIso(),
    ends_date: null,
  })
}
async function hurt(ctx: Ctx, kid: string, severity: number, place = '배') {
  await ctx.store.write('symptom_record', {
    id: newId(),
    person_id: kid,
    place_id: newId(),
    place_name: place,
    severity,
    severity_word: `a${severity}`,
    started_at: new Date().toISOString(),
    local_date: todayIso(),
    entered_by: kid,
    entered_via: 'child_phone',
  })
}

describe('H2 홈 아래', () => {
  const home = () => <Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={vi.fn()} />
  it('UT-H2-01: 중요 증상 곳이 있으면 "중요 증상 · 곳"과 "오늘 기록 있음 · 이번 주 n번"', async () => {
    const { ctx, mom } = await people(false)
    const place = (await ctx.store.select('symptom_place', { person_id: mom }, 'sort_order'))[0]
    await ctx.store.write('symptom_place', { id: place.id, important: true })
    await hurt(ctx, mom, 3, String(place.name))
    const rec = (await ctx.store.select('symptom_record', { person_id: mom }))[0]
    await ctx.store.write('symptom_record', { id: rec.id, place_id: place.id })
    renderWith(home(), ctx, mom, mom)
    await settle()
    expect(text()).toContain(`중요 증상 · ${String(place.name)}`)
    expect(text()).toContain('오늘 기록 있음 · 이번 주 1번')
  })
  it('UT-H2-02: 홈 아래 "최근 아픈 곳" 한 줄 = 곳 · 세기(어른은 n/5, 아이는 말)', async () => {
    const { ctx, mom } = await people(false)
    const place = (await ctx.store.select('symptom_place', { person_id: mom }, 'sort_order'))[0]
    await hurt(ctx, mom, 3, String(place.name))
    const rec = (await ctx.store.select('symptom_record', { person_id: mom }))[0]
    await ctx.store.write('symptom_record', { id: rec.id, place_id: place.id })
    renderWith(home(), ctx, mom, mom)
    await settle()
    expect(screen.getByTestId('H1-recent').textContent).toContain('최근 아픈 곳')
    expect(screen.getByTestId('H1-recent').textContent).toContain(`${String(place.name)} · 3/5`)
    cleanup()
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: kid,
      place_id: newId(),
      place_name: '배',
      severity: 3,
      severity_word: 'c_much',
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: kid,
      entered_via: 'child_phone',
    })
    renderWith(home(), ctx, mom, kid)
    await settle()
    expect(screen.getByTestId('H1-recent').textContent).toContain('배 · 많이')
  })
  it('UT-H1-CHEER · D-758-05: 홈 "응원 보내기" 카드 → 전체 화면 이동 없이 F4 아래 시트', async () => {
    const { ctx, mom } = await people(false)
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'none',
    })
    const go = vi.fn()
    renderWith(<Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={go} />, ctx, mom, kid)
    await settle()
    fireEvent.click(screen.getByTestId('H1-cheer'))
    expect(go).not.toHaveBeenCalled()
    expect(await screen.findByTestId('screen-F4')).toBeTruthy()
  })
  it('UT-H2-03: 홈 아래 "이번 주 복용 · n번 중 m번"(점 칸 없음), 약이 없으면 줄이 없음', async () => {
    const { ctx, mom } = await people(false)
    renderWith(home(), ctx, mom, mom)
    await settle()
    expect(screen.queryByTestId('H1-week')).toBeNull()
    cleanup()
    await kidMorningDose(ctx, mom)
    renderWith(home(), ctx, mom, mom)
    await settle()
    expect(screen.getByTestId('H1-week').textContent).toContain('이번 주 복용')
    expect(screen.getByTestId('H1-week').textContent).toContain('1번 중 0번')
  })
  it('D-1225-05 · R-1225-02: "이번 주 복용"은 아직 시각이 안 된 회차를 세지 않음(지난 기록과 같은 수)', async () => {
    const { ctx, mom } = await people(false)
    await kidMorningDose(ctx, mom)
    const [s] = await ctx.store.select('dose_schedule', { person_id: mom })
    await ctx.store.write('dose_schedule', { ...s, id: newId(), slot: 'dinner', fixed_time: '20:00' })
    renderWith(home(), ctx, mom, mom)
    await settle()
    expect(screen.getByTestId('H1-week').textContent).toContain('1번 중 0번')
  })
  it('UT-H2-02·03 · D-1224-01: 홈 아래 "최근 아픈 곳" → 아픈 곳 · 30일(R2m), "이번 주 복용" → 약 · 7일(R4w)로 서로 다른 화면', async () => {
    const { ctx, mom } = await people(false)
    await hurt(ctx, mom, 3, '배')
    await kidMorningDose(ctx, mom)
    const go = vi.fn()
    renderWith(<Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={go} />, ctx, mom, mom)
    await settle()
    fireEvent.click(screen.getByTestId('H1-recent'))
    expect(go).toHaveBeenLastCalledWith('pains')
    fireEvent.click(screen.getByTestId('H1-week'))
    expect(go).toHaveBeenLastCalledWith('trend')
  })
  it('UT-H2-08: 가족이 응원을 보내면 홈 아래 "엄마의 응원" 카드', async () => {
    const { ctx, mom, kid } = await people()
    const room = (await ctx.store.select('chat_room', { person_id: kid!, kind: 'family' }))[0]
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: kid!,
      room_id: room.id,
      sender_kind: 'guardian',
      sender_id: mom,
      kind: 'cheer',
      body: '잘했어요!',
      quiet: false,
      created_at: new Date().toISOString(),
    })
    renderWith(home(), ctx, mom, kid)
    await settle()
    expect(text()).toContain('엄마의 응원')
    expect(text()).toContain('잘했어요!')
  })
})

describe('G4 보호자 홈 타일', () => {
  it('UT-G4-02: 타일마다 해당 화면으로(방 · 지난 기록 · 약 남은 양 · 아이 폰 설정)', async () => {
    const { ctx, mom, kid } = await people()
    const f = { openRoom: vi.fn(), records: vi.fn(), meds: vi.fn(), phone: vi.fn() }
    renderWith(<GuardianHome {...f} />, ctx, mom, kid)
    await settle()
    await click(screen.getByTestId('GM2-room'))
    await click(screen.getByTestId('GM2-records'))
    await click(screen.getByTestId('GM2-meds'))
    await click(screen.getByTestId('GM2-phone'))
    for (const fn of Object.values(f)) expect(fn).toHaveBeenCalledTimes(1)
  })
})

describe('GM1 여러 명 · 전체', () => {
  const Probe = () => <i data-testid="probe">{useApp().person}</i>
  it('UT-GM1-02: 하늘이 많이 아프면 카드 맨 위에 "배 · 많이 아파요"', async () => {
    const { ctx, mom, kid } = await people()
    await hurt(ctx, kid!, 5)
    renderWith(<Everyone kind="home" />, ctx, mom, kid)
    await settle()
    const cards = Array.from(document.querySelectorAll('.everyone'))
    expect(cards[0].textContent).toContain('하늘')
    expect(cards[0].textContent).toContain('배 · 많이 아파요')
    expect(cards[1].textContent).toContain('바다')
  })
  it('UT-GM1-03: 약 기록이 없으면 "아침 약 기록이 아직 없어요"', async () => {
    const { ctx, mom, kid } = await people()
    await kidMorningDose(ctx, kid!)
    renderWith(<Everyone kind="home" />, ctx, mom, kid)
    await settle()
    expect(text()).toContain('아침 약 기록이 아직 없어요')
  })
  it('UT-GM1-04: 카드를 누르면 그 사람 탭으로', async () => {
    const { ctx, mom, kid, kid2 } = await people()
    renderWith(
      <>
        <Everyone kind="home" />
        <Probe />
      </>,
      ctx,
      mom,
      kid,
    )
    await settle()
    expect(screen.getByTestId('probe').textContent).toBe(kid)
    await click(screen.getByText('바다').closest('button') as HTMLElement)
    expect(screen.getByTestId('probe').textContent).toBe(kid2)
  })
  it('UT-GM1-05: 한 사람만 챙기면 홈에 "전체" 칩이 없음', async () => {
    const { ctx, mom } = await people(false)
    renderWith(<PersonChips all />, ctx, mom, mom)
    await settle()
    expect(screen.queryByRole('tab', { name: '전체' })).toBeNull()
  })
  it('UT-GM1-05: 두 사람 이상이면 "전체" 칩이 보임(대비)', async () => {
    const { ctx, mom } = await people()
    renderWith(<PersonChips all />, ctx, mom, mom)
    await settle()
    expect(screen.getByRole('tab', { name: '전체' })).toBeTruthy()
  })
})
