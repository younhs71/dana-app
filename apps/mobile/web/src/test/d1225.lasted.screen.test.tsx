// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { DayRecords, SymptomRecord } from '../screens/Body'
import { makeCtx, renderWith } from './render'

const NOW = new Date(2026, 11, 25, 15, 27)

async function solo() {
  const ctx = makeCtx()
  const me = await memoryPeople(ctx.store, ctx.me).createMe({
    display_name: '하늘이',
    birth_year: 1980,
    relation: 'self',
    phone_kind: 'own',
  })
  ctx.me.id = me
  await ctx.store.write('symptom_place', { id: newId(), person_id: me, name: '시험곳', sort_order: 99 })
  return { ctx, me }
}
const press = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const chip = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const on = (name: string | RegExp) => chip(name).getAttribute('aria-pressed') === 'true'
const wheel = (key: string) => screen.getByTestId(`TP1c-${key}`)

describe('D-1225-02 S1 · R3 끝난 시각', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function openS1() {
    const { ctx, me } = await solo()
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me)
    await press(await screen.findByRole('button', { name: '시험곳' }))
    await press(document.querySelectorAll<HTMLElement>('.level5 button')[2])
    return { ctx, me }
  }

  it("S1: 시작 '지금'이면 끝 '직접 ›'은 흐리고 안 눌림", async () => {
    await openS1()
    expect((screen.getByTestId('S1-chip-lasted--2') as HTMLButtonElement).disabled).toBe(true)
    await press(chip('3시간 전'))
    expect((screen.getByTestId('S1-chip-lasted--2') as HTMLButtonElement).disabled).toBe(false)
  })

  it('S1: 시작 오전 8:25 → 끝 오전 10:35 → 2시간 10분 동안, 130분으로 저장', async () => {
    const { ctx, me } = await openS1()
    await press(screen.getByTestId('S1-chip-from--2'))
    await press(wheel('오전 오후-am'))
    await press(wheel('시-8'))
    await press(wheel('분-25'))
    await press(screen.getByTestId('TP1c-ok'))
    expect(on('오전 8:25 ›')).toBe(true)
    await press(screen.getByTestId('S1-chip-lasted--2'))
    expect(screen.getByText('언제 나았어요?')).toBeTruthy()
    // 시작보다 앞은 회색 · 안 눌림
    await press(wheel('오전 오후-am'))
    expect(wheel('시-7').className).toContain('off')
    await press(wheel('시-10'))
    await press(wheel('분-35'))
    await press(screen.getByTestId('TP1c-ok'))
    expect(on('끝 오전 10:35 ›')).toBe(true)
    expect(screen.getByTestId('S1-span').textContent).toBe('2시간 10분 동안')
    await press(chip('기록하기'))
    const r = (await ctx.store.select('symptom_record', { person_id: me }))[0]
    expect(r.duration_min).toBe(130)
    expect(new Date(String(r.started_at)).getHours()).toBe(8)
  })

  it("S1: 시작을 끝보다 뒤로 바꾸면 '잠깐'으로 돌아감", async () => {
    await openS1()
    await press(chip('3시간 전'))
    await press(screen.getByTestId('S1-chip-lasted--2'))
    await press(screen.getByTestId('TP1c-ok')) // 12:55
    expect(on('끝 오후 12:55 ›')).toBe(true)
    await press(chip('지금'))
    expect(on('잠깐')).toBe(true)
    expect(screen.queryByTestId('S1-span')).toBeNull()
  })

  it("S1: 언제부터를 누르면 얼마나 오래도 따라 옮겨지고, '지금'이면 잠깐(희성님 12/28)", async () => {
    const { ctx, me } = await openS1()
    for (const [from, last] of [
      ['3시간 전', '3시간'],
      ['6시간 전', '6시간'],
      ['지금', '잠깐'],
      ['3시간 전', '3시간'],
    ]) {
      await press(chip(from))
      expect(on(last)).toBe(true)
    }
    await press(chip('기록하기'))
    expect((await ctx.store.select('symptom_record', { person_id: me }))[0].duration_min).toBe(180)
  })

  it('S1: 시작을 직접 고르면 지금까지로, 얼마나 오래를 직접 골랐으면 시작을 바꿔도 그대로', async () => {
    await openS1()
    await press(screen.getByTestId('S1-chip-from--2'))
    await press(wheel('오전 오후-am'))
    await press(wheel('시-8'))
    await press(wheel('분-25'))
    await press(screen.getByTestId('TP1c-ok'))
    expect(on('끝 오후 3:25 ›')).toBe(true)
    expect(screen.getByTestId('S1-span').textContent).toBe('7시간 동안')
    await press(chip('3시간'))
    await press(chip('6시간 전'))
    expect(on('3시간')).toBe(true)
    await press(chip('지금')) // 3시간이 지금을 넘음
    expect(on('잠깐')).toBe(true)
  })

  async function openR3(rec: Record<string, unknown>) {
    const { ctx, me } = await solo()
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_name: '머리',
      severity: 3,
      severity_word: 'a3',
      started_at: new Date(2026, 11, 25, 9, 0).toISOString(),
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
      ...rec,
    })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    await press(await screen.findByRole('button', { name: '고치기' }))
    return { ctx, me }
  }
  const saved = async (ctx: ReturnType<typeof makeCtx>, me: string) =>
    (await ctx.store.select('symptom_record', { person_id: me }))[0]

  it('R3: 모름인 옛 기록은 아무 칩도 안 고른 채, 세기만 고치면 모름 그대로', async () => {
    const { ctx, me } = await openR3({ duration_min: null, duration_unknown: true })
    for (const n of ['잠깐', '3시간', '6시간']) expect(on(n)).toBe(false)
    await press(chip('4'))
    await press(chip('고친 대로 저장'))
    expect(await saved(ctx, me)).toMatchObject({ duration_min: null, duration_unknown: true, severity: 4 })
  })

  it("R3: 칩에 없는 길이는 '끝 h:mm ›', 시작을 옮기면 끝은 그대로 두고 다시 셈", async () => {
    const { ctx, me } = await openR3({ duration_min: 130, duration_unknown: false })
    expect(on('끝 오전 11:10 ›')).toBe(true)
    await press(chip('+30분'))
    expect(on('끝 오전 11:10 ›')).toBe(true)
    expect(screen.getByTestId('R3-span').textContent).toBe('1시간 40분 동안')
    await press(chip('고친 대로 저장'))
    expect((await saved(ctx, me)).duration_min).toBe(100)
  })

  it("S1: 새벽 2시에 '6시간 전' → 시작은 어제 20:00, 적은 날은 오늘", async () => {
    vi.setSystemTime(new Date(2026, 11, 26, 2, 0))
    const { ctx, me } = await openS1()
    await press(chip('6시간 전'))
    await press(chip('6시간'))
    await press(chip('기록하기'))
    const r = (await ctx.store.select('symptom_record', { person_id: me }))[0]
    expect(new Date(String(r.started_at))).toEqual(new Date(2026, 11, 25, 20, 0))
    expect(r.local_date).toBe('2026-12-26')
    expect(r.duration_min).toBe(360)
  })

  it('R3: 전에 적은 10분 · 30분 · 1시간 기록은 값 그대로, 직접 자리에 끝난 시각', async () => {
    const { ctx, me } = await openR3({ duration_min: 30, duration_unknown: false })
    expect(on('끝 오전 9:30 ›')).toBe(true)
    for (const n of ['잠깐', '3시간', '6시간']) expect(on(n)).toBe(false)
    await press(chip('4'))
    await press(chip('고친 대로 저장'))
    expect((await saved(ctx, me)).duration_min).toBe(30)
  })

  const off = (n: string) => (screen.getAllByRole('button', { name: n }).at(-1) as HTMLButtonElement).disabled

  it("S1: 시작부터 지금까지보다 긴 칸은 못 누름 · '잠깐'은 늘, 직접 고른 길이가 넘치면 시작에 맞춰", async () => {
    const { ctx, me } = await openS1()
    expect(['잠깐', '3시간', '6시간', '하루 종일'].map(off)).toEqual([false, true, true, false])
    await press(chip('3시간 전'))
    expect(['3시간', '6시간'].map(off)).toEqual([false, true])
    await press(chip('6시간 전'))
    await press(chip('6시간'))
    await press(chip('3시간 전'))
    expect(on('3시간')).toBe(true)
    await press(chip('기록하기'))
    expect((await ctx.store.select('symptom_record', { person_id: me }))[0].duration_min).toBe(180)
  })

  it("R3: 지금을 넘는 칸은 못 누르고, 날짜를 옮겨 넘치면 '잠깐'으로", async () => {
    vi.setSystemTime(new Date(2026, 11, 25, 12, 30))
    await openR3({ duration_min: 180, duration_unknown: false })
    expect(['3시간', '6시간'].map(off)).toEqual([false, true])
    await press(chip('전날'))
    await press(chip('6시간'))
    await press(chip('다음날'))
    expect(on('잠깐')).toBe(true)
  })

  it("S1: '하루 종일' → 일어난 시각부터 지금까지, 얼마나 오래도 짝으로(R-0101-02)", async () => {
    const { ctx, me } = await openS1()
    expect(screen.queryByRole('button', { name: /^1시간/ })).toBeNull()
    await press(screen.getByTestId('S1-chip-from--3'))
    expect(screen.getByTestId('S1-chip-lasted--3').getAttribute('aria-pressed')).toBe('true')
    // 쉬는 날(성탄절)이어도 주말 시각이 없으면 평일 시각
    expect(screen.getByTestId('S1-day').textContent).toBe('오전 7:30부터 7시간 57분 동안')
    await press(chip('기록하기'))
    const r = (await ctx.store.select('symptom_record', { person_id: me }))[0]
    expect(new Date(String(r.started_at))).toEqual(new Date(2026, 11, 25, 7, 30))
    expect(r).toMatchObject({ duration_min: 477, local_date: '2026-12-25' })
  })

  it("S1: 얼마나 오래에서 '하루 종일'을 누르면 시작도 따라가고, 시작을 바꾸면 풀림", async () => {
    await openS1()
    await press(screen.getByTestId('S1-chip-lasted--3'))
    expect(screen.getByTestId('S1-chip-from--3').getAttribute('aria-pressed')).toBe('true')
    await press(chip('3시간 전'))
    expect(on('3시간')).toBe(true)
    expect(screen.queryByTestId('S1-day')).toBeNull()
  })

  it("S1: 시작이 '하루 종일'이면 얼마나 오래는 고정, 시작을 바꾸면 풀림(명세 v4.157)", async () => {
    const { ctx, me } = await openS1()
    await press(chip('6시간 전'))
    await press(chip('3시간'))
    await press(screen.getByTestId('S1-chip-from--3'))
    expect(screen.getByTestId('S1-chip-lasted--3').getAttribute('aria-pressed')).toBe('true')
    expect(['잠깐', '3시간', '6시간', '직접 ›'].map(off)).toEqual([true, true, true, true])
    await press(chip('6시간 전'))
    expect(['잠깐', '3시간', '6시간', '직접 ›'].map(off)).toEqual([false, false, false, false])
    expect(on('6시간')).toBe(true)
    await press(screen.getByTestId('S1-chip-from--3'))
    await press(chip('기록하기'))
    expect((await ctx.store.select('symptom_record', { person_id: me }))[0].duration_min).toBe(477)
  })

  it("R3: '하루 종일' 칩은 없음", async () => {
    await openR3({ duration_min: 60, duration_unknown: false })
    expect(screen.queryByRole('button', { name: '하루 종일' })).toBeNull()
    expect(on('끝 오전 10:00 ›')).toBe(true)
  })
})
