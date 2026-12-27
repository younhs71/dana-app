// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { collect, toCsv } from '../data/exportRecords'
import { putRecords, sheetWindow } from '../data/sheetItems'
import { newId, todayIso } from '../data/store'
import { DayRecords } from '../screens/Body'
import { VisitSheet } from '../screens/Visit'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** X9 ③ 눈여겨볼 기록 · ④ 의사에게 물어볼 것(명세 v4.88 · FR-VIS-007) */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const flush = (ms = 60) => act(async () => void (await settle(ms)))
const HOUR = 3600_000
const at = (h: number) => new Date(Date.now() + h * HOUR).toISOString()
const visitAt = async (ctx: Ctx, person: string, hours: number) => {
  const id = newId()
  await ctx.store.write('visit', { id, person_id: person, starts_at: at(hours), hospital: '1병원' })
  return id
}
const record = async (ctx: Ctx, person: string, extra: Record<string, unknown> = {}) => {
  const id = newId()
  await ctx.store.write('symptom_record', {
    id,
    person_id: person,
    place_id: 'p1',
    place_name: '머리',
    severity: 4,
    severity_word: 'a4',
    started_at: `${todayIso()}T00:10:00`,
    local_date: todayIso(),
    duration_min: 120,
    memo: '자다가 깼어요',
    entered_by: person,
    ...extra,
  })
  return id
}
const pick = (ctx: Ctx, person: string, record_id: string, added_at = at(0), extra = {}) =>
  ctx.store.write('visit_sheet_record', { id: newId(), person_id: person, record_id, added_at, ...extra })
const question = (ctx: Ctx, person: string, body: string, added_at = at(0)) =>
  ctx.store.write('visit_sheet_question', { id: newId(), person_id: person, body, added_at })
const alive = async (ctx: Ctx, table: string) => (await ctx.store.select(table, {})).filter((r) => !r.deleted_at)
const show = async (ctx: Ctx, me: string, person = me, visitId?: string | null) => {
  renderWith(<VisitSheet visitId={visitId} onBack={vi.fn()} />, ctx, me, person)
  await flush()
}
/** 보호자(엄마)와 환자: 역할 manage = 같이 기록, view = 보기만 */
const family = async (permission: 'manage' | 'view') => {
  const { ctx, me: mom } = await selfCtx(1985, '엄마')
  const kid = newId()
  await ctx.store.write('person', { id: kid, display_name: '하늘이', birth_year: 1960, relation: 'parent' })
  await ctx.store.write('care_link', { id: newId(), guardian_id: mom, person_id: kid, permission, state: 'active' })
  return { ctx, mom, kid }
}

describe('X9 어느 한 장의 것인가', () => {
  it('UT-X9-20: 앞 진료가 끝난 뒤(시작 3시간) ~ 이번 진료가 끝날 때까지가 이번 한 장. 지난 한 장은 보기만', () => {
    const now = Date.now()
    const v = (id: string, h: number, extra = {}) => ({ id, starts_at: at(h), ...extra })
    const visits = [v('a', -48), v('b', -1), v('c', 48), v('x', -24, { deleted_at: at(0) })]
    const b = sheetWindow(visits, visits[1], now) // 진료 중(1시간 지남) = 아직 이번 한 장
    expect(b.open).toBe(true)
    expect(Math.round((b.after - now) / HOUR)).toBe(-45)
    expect(sheetWindow(visits, visits[0], now).open).toBe(false)
    expect(sheetWindow(visits, visits[2], now).open).toBe(false) // 그다음 진료는 이번 진료가 끝난 뒤부터
    expect(sheetWindow([], undefined, now)).toEqual({ after: -Infinity, until: Infinity, open: true })
  })
})

describe('X9 ③ 눈여겨볼 기록', () => {
  it('UT-X9-21 (환자 혼자): 넣은 기록 = 날짜 · 곳 · 세기 · 때 · 길이 · 메모, 빼도 기록은 남음', async () => {
    const { ctx, me } = await selfCtx()
    await visitAt(ctx, me, 48)
    const id = await record(ctx, me)
    await record(ctx, me, { place_name: '배' }) // 넣지 않은 기록
    await putRecords(ctx.store, me, [id])
    await putRecords(ctx.store, me, [id]) // 두 번 넣어도 하나
    await show(ctx, me)
    expect(screen.getByText('③ 눈여겨볼 기록 · 내가 넣은 것')).toBeTruthy()
    const rows = screen.getAllByTestId('X9-pick')
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain('머리 · 매우 심함 4/5')
    expect(rows[0].textContent).toContain('메모: 자다가 깼어요')
    expect(rows[0].textContent).toContain('2시간')
    await click(rows[0])
    await click(screen.getByRole('button', { name: '그대로 둘게요' }))
    expect(screen.getAllByTestId('X9-pick')).toHaveLength(1)
    await click(screen.getByTestId('X9-pick'))
    await click(screen.getByRole('button', { name: '뺄게요' }))
    await waitFor(() => expect(screen.queryByTestId('X9-pick')).toBeNull())
    expect(await alive(ctx, 'visit_sheet_record')).toHaveLength(0)
    expect(await alive(ctx, 'symptom_record')).toHaveLength(2)
  })
  it('UT-X9-22: 두 폰이 같은 기록을 넣어 줄이 둘이면 한 줄로 보이고, 빼면 둘 다 빠짐. 지운 기록은 안 보임', async () => {
    const { ctx, me } = await selfCtx()
    const id = await record(ctx, me)
    await pick(ctx, me, id)
    await pick(ctx, me, id)
    await pick(ctx, me, await record(ctx, me, { deleted_at: at(0) }))
    await show(ctx, me)
    await click(screen.getByTestId('X9-pick'))
    await click(screen.getByRole('button', { name: '뺄게요' }))
    await waitFor(() => expect(screen.queryByTestId('X9-pick')).toBeNull())
  })
  it('UT-X9-23: 지난 진료의 한 장에는 그때 넣은 것만 보이고 누르는 것이 없음. 새 한 장은 빈칸에서 시작', async () => {
    const { ctx, me } = await selfCtx()
    const past = await visitAt(ctx, me, -72)
    await visitAt(ctx, me, 48)
    await pick(ctx, me, await record(ctx, me), at(-80))
    await question(ctx, me, '지난번에 물어본 것', at(-80))
    await show(ctx, me, me, past)
    expect(screen.getByTestId('X9-pick').tagName).toBe('DIV')
    expect(screen.getByTestId('X9-question').textContent).toContain('지난번에 물어본 것')
    expect(screen.queryByRole('button', { name: '＋ 적기' })).toBeNull()
    cleanup()
    await show(ctx, me)
    expect(screen.queryByTestId('X9-pick')).toBeNull()
    expect(screen.queryByTestId('X9-question')).toBeNull()
    expect(screen.getByRole('button', { name: '＋ 적기' })).toBeTruthy()
  })
})

describe('X9 ④ 의사에게 물어볼 것', () => {
  it('UT-X9-24: ＋ 적기 → 저장, 눌러서 고치기 · 지우기. 빈 글은 저장 못 함', async () => {
    const { ctx, me } = await selfCtx()
    await show(ctx, me)
    await click(screen.getByRole('button', { name: '＋ 적기' }))
    const box = () => screen.getByRole('textbox', { name: '의사에게 물어볼 것' })
    const save = () => screen.getByRole('button', { name: '저장' }) as HTMLButtonElement
    fireEvent.change(box(), { target: { value: '   ' } })
    expect(save().disabled).toBe(true)
    fireEvent.change(box(), { target: { value: ' 약을 늘린 뒤 낮에 졸려요 ' } })
    await click(save())
    await waitFor(() => expect(screen.getByTestId('X9-question').textContent).toBe('· 약을 늘린 뒤 낮에 졸려요'))
    await click(screen.getByTestId('X9-question'))
    fireEvent.change(box(), { target: { value: '운동해도 되나요' } })
    await click(save())
    await waitFor(() => expect(screen.getByTestId('X9-question').textContent).toBe('· 운동해도 되나요'))
    await click(screen.getByTestId('X9-question'))
    await click(screen.getByRole('button', { name: '지우기' }))
    await waitFor(() => expect(screen.queryByTestId('X9-question')).toBeNull())
  })
  it('UT-X9-25: 전체 화면과 공유 글에도 두 칸이 들어가고, 전체 화면에는 누르는 것이 없음', async () => {
    const { ctx, me } = await selfCtx()
    await pick(ctx, me, await record(ctx, me))
    await question(ctx, me, '운동해도 되나요')
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    await show(ctx, me)
    await click(screen.getByRole('button', { name: 'PDF · 공유' }))
    await waitFor(() => expect(share).toHaveBeenCalled())
    const sent = JSON.stringify(share.mock.calls[0])
    expect(sent).toMatch(
      /\[눈여겨볼 기록\].*머리 · 매우 심함 4\/5.*메모: 자다가 깼어요.*\[의사에게 물어볼 것\].*운동해도 되나요.*\[적은 이\]/,
    )
    await click(screen.getByRole('button', { name: '전체 화면으로' }))
    expect(within(screen.getByTestId('X9-picks')).queryAllByRole('button')).toHaveLength(0)
    expect(within(screen.getByTestId('X9-questions')).queryAllByRole('button')).toHaveLength(0)
    expect(screen.getByTestId('X9-question').textContent).toContain('운동해도 되나요')
  })
})

describe('X9 두 칸 · 페르소나', () => {
  it('UT-X9-26 (환자+보호자 · 같이 기록): 보호자도 보고 넣고 적음, 머리 글은 "골라 넣은 것"', async () => {
    const { ctx, mom, kid } = await family('manage')
    await pick(ctx, kid, await record(ctx, kid))
    await show(ctx, mom, kid)
    expect(screen.getByText('③ 눈여겨볼 기록 · 골라 넣은 것')).toBeTruthy()
    expect(screen.getByTestId('X9-pick').tagName).toBe('BUTTON')
    expect(screen.getByRole('button', { name: '＋ 적기' })).toBeTruthy()
  })
  it('UT-X9-27 (보기만 하는 보호자): 보이기만 하고 넣기 · 빼기 · 적기는 없음, 넣은 것이 없으면 칸도 없음', async () => {
    const { ctx, mom, kid } = await family('view')
    await show(ctx, mom, kid)
    expect(screen.queryByTestId('X9-picks')).toBeNull()
    expect(screen.queryByTestId('X9-questions')).toBeNull()
    cleanup()
    await pick(ctx, kid, await record(ctx, kid))
    await show(ctx, mom, kid)
    expect(screen.getByTestId('X9-pick').tagName).toBe('DIV')
    cleanup()
    renderWith(<DayRecords onBack={vi.fn()} visit={vi.fn()} />, ctx, mom, kid)
    await flush()
    expect(screen.queryByRole('button', { name: /진료 한 장에/ })).toBeNull()
  })
  it('UT-X9-28 (보호자만 · 가상 환자): 다른 가족의 기록이 섞이지 않음', async () => {
    const { ctx, mom, kid } = await family('manage')
    await question(ctx, kid, '하늘이 물음')
    await question(ctx, mom, '엄마 물음')
    await show(ctx, mom, kid)
    expect(screen.getAllByTestId('X9-question').map((q) => q.textContent)).toEqual(['· 하늘이 물음'])
  })
  it('UT-X9-29 (옛 APK · 표 없음): 두 칸이 없고 한 장 · 넣기 단추 · 내보내기는 예전처럼', async () => {
    const { ctx, me } = await selfCtx()
    await record(ctx, me)
    const { select, write } = ctx.store
    const old = (t: string) => t === 'visit_sheet_record' || t === 'visit_sheet_question'
    ctx.store.select = async (t, ...a) => {
      if (old(t)) throw new Error(`모르는 표: ${t}`)
      return select.call(ctx.store, t, ...a)
    }
    const spy = vi.fn()
    ctx.store.write = async (t, ...a) => {
      if (old(t)) spy()
      return write.call(ctx.store, t, ...a)
    }
    await show(ctx, me)
    expect(screen.getAllByTestId('X9-place')).toHaveLength(1)
    expect(screen.queryByTestId('X9-picks')).toBeNull()
    cleanup()
    const visit = vi.fn()
    renderWith(<DayRecords onBack={vi.fn()} visit={visit} />, ctx, me, me)
    await flush()
    await click(screen.getByRole('button', { name: '진료 한 장에 넣기' }))
    await waitFor(() => expect(visit).toHaveBeenCalled())
    expect(spy).not.toHaveBeenCalled()
    expect((await collect(ctx.store, me)).symptom_record).toHaveLength(1)
  })
  it('UT-X7-20: 내보내기에 물어볼 것이 들어감', async () => {
    const { ctx, me } = await selfCtx()
    await question(ctx, me, '운동해도 되나요', `${addDays(todayIso(), -1)}T10:00:00`)
    expect(toCsv(await collect(ctx.store, me))).toContain('의사에게 물어볼 것,운동해도 되나요')
  })
})
