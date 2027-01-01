// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { newId, todayIso } from '../data/store'
import { NeedNetwork, ServerError } from '../data/people'
import { DayRecords, NightClose, PlaceList, SymptomRecord } from '../screens/Body'
import { Onboarding } from '../screens/Onboarding'
import { makeCtx, renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 4차 통합(화면 여정 1): 시험 제목에 통합 시나리오 ID(IT-)를 둔다. 앱·서버 코드는 그대로 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const flush = (ms = 60) =>
  act(async () => {
    await settle(ms)
  })
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const type = async (id: string, value: string) => {
  await act(async () => {
    fireEvent.change(screen.getByTestId(id), { target: { value } })
  })
}
const Y = new Date().getFullYear()

describe('IT-J 첫날 흐름', () => {
  it('IT-J-010E: 연결 끊김 → 서버 500 → 다시 누르기 → 문구가 서로 다르고, 사람은 한 번만, 고른 병 이름은 그대로', async () => {
    const ctx = makeCtx()
    const w = ctx.store.write.bind(ctx.store)
    let fail: Error | null = new NeedNetwork('x')
    ctx.store.write = ((t: string, v: never) => (t === 'person' && fail ? Promise.reject(fail) : w(t, v))) as typeof w
    renderWith(<Onboarding onDone={vi.fn()} />, ctx)
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next'])
      await tap(id)
    await type('OP2-year', String(Y - 40))
    await tap('OP2-chip-female')
    await tap('OP2-next')
    fireEvent.click(document.querySelector('#op7-conds button') as HTMLElement)
    const picked = (document.querySelector('#op7-conds button') as HTMLElement).textContent
    await tap('OP7-next')
    await tap('OP8-next')
    await tap('MN1-later')
    await waitFor(() => expect(at()).toBe('OP5a'))
    await tap('OP5a-agree')
    // 1) 인터넷 없음
    await tap('OP5a-next')
    expect(await screen.findByText('인터넷에 연결되면 다시 눌러 주세요')).toBeTruthy()
    expect(at()).toBe('OP5a')
    // 2) 서버 500: 다른 문구
    fail = new ServerError('x')
    await tap('OP5a-next')
    expect(await screen.findByText('잠시 뒤 다시 해 주세요 · 계속되면 알려 주세요')).toBeTruthy()
    expect(screen.queryByText('인터넷에 연결되면 다시 눌러 주세요')).toBeNull()
    expect((await ctx.store.select('person', {})).length).toBe(0)
    // 3) 복구 → 다시 누르면 사람 한 번만
    fail = null
    await tap('OP5a-next')
    await waitFor(() => expect(at()).toBe('OP11'))
    const people = await ctx.store.select('person', {})
    expect(people.length).toBe(1)
    expect(String(people[0].conditions ?? '')).toContain(String(picked).trim())
  })
})

describe('IT-R 아픈 곳 · 지난 기록', () => {
  it('IT-R-117E: 아픈 곳 이름 빈칸이면 더하기 비활성 · 이미 있는 이름("무릎" 두 번)은 안내하고 한 줄만', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, me, me)
    await flush()
    const add = screen.getByTestId('S0-add') as HTMLButtonElement
    expect(add.disabled).toBe(true)
    const field = screen.getByLabelText('새 아픈 곳')
    fireEvent.change(field, { target: { value: '무릎' } })
    await click(add)
    await waitFor(() => expect(screen.getAllByText('무릎').length).toBeGreaterThan(0))
    fireEvent.change(field, { target: { value: '무릎' } })
    expect(await screen.findByTestId('S0-dup')).toBeTruthy()
    await click(screen.getByTestId('S0-add'))
    await flush()
    const rows = (await ctx.store.select('symptom_place', { person_id: me })).filter((p) => p.name === '무릎')
    expect(rows).toHaveLength(1)
  })
  it('IT-R-118E: 아픈 곳을 모두 숨기면 S1에 "보이는 아픈 곳이 없어요" 안내와 목록 고치기 길', async () => {
    const { ctx, me } = await selfCtx()
    for (const p of await ctx.store.select('symptom_place', { person_id: me }))
      await ctx.store.write('symptom_place', { id: p.id, visible: false })
    const editList = vi.fn()
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={editList} />, ctx, me, me)
    await flush()
    expect(screen.getByTestId('S1-no-place').textContent).toContain('보이는 아픈 곳이 없어요')
    await click(screen.getByText('아픈 곳 목록 고치기'))
    expect(editList).toHaveBeenCalled()
  })
  it('IT-R-114E: 먹을 약 없던 날은 안내, 오늘 뒤 날짜는 눌러지지 않고 다음 주 길도 없다', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await flush(80)
    expect(screen.getByText(/이날 먹을 약이 없었어요/)).toBeTruthy()
    const days = screen.getAllByRole('radio')
    expect(days).toHaveLength(7)
    const t = todayIso()
    const dow = new Date(`${t}T00:00`).getDay()
    days.forEach((d, i) => expect((d as HTMLButtonElement).disabled).toBe(i > dow))
    expect(screen.queryByText(/다음 주/)).toBeNull()
    expect(screen.getByText(/밀어서 이전 주/)).toBeTruthy()
  })
  it('IT-R-057N: 밤 정리에서 "아픈 곳 없었어요" → 지난 기록·추이에서 안 적은 날과 구분', async () => {
    const { ctx, me } = await selfCtx()
    const r = renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await flush()
    await click(screen.getAllByTestId('S8-no-pain')[0])
    await waitFor(async () => expect(await ctx.store.select('no_symptom_day', { person_id: me })).toHaveLength(1))
    r.unmount()
    // 어제는 안 적은 날로 둔다. R1: 오늘 = 아픈 곳 없었어요
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await flush(80)
    expect(screen.getAllByText(/아픈 곳 없었어요/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/아픈 곳 기록이 없어요/)).toBeNull()
    document.body.innerHTML = ''
    // R2m: 날짜 나눔 띠 "없었어요 1일 · 안 적은 날 n일"
    renderWith(<DayRecords onBack={vi.fn()} initial="pain" />, ctx, me, me)
    await settle(60)
    // 주별 = 앞 3주 + 이번 주 오늘까지
    const days = 22 + new Date(`${todayIso()}T00:00`).getDay()
    expect(screen.getByTestId('HX-band').textContent).toContain('없었어요 1일')
    expect(screen.getByTestId('HX-band').textContent).toContain(`안 적은 날 ${days - 1}일`)
  })
  it('IT-R-057N: 어제 기록이 없으면 R1은 "아픈 곳 기록이 없어요"로 오늘과 다르게 보인다', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('no_symptom_day', {
      id: newId(),
      person_id: me,
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'night_close',
    })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await flush(80)
    await click(screen.getByText(/밀어서 이전 주/))
    await flush(60)
    // 지난주 마지막 날(토) = 아무것도 안 적은 날
    await click(screen.getAllByRole('radio')[6])
    await flush(60)
    expect(screen.getByText(/아픈 곳 기록이 없어요/)).toBeTruthy()
    expect(screen.queryByText(/아픈 곳 없었어요/, { selector: 'p.sub' })).toBeNull()
  })
})
