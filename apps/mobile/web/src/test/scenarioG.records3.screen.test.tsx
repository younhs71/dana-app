// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays, monthDay } from '../app/time'
import { newId, todayIso } from '../data/store'
import { DayRecords } from '../screens/Body'
import { Calendar } from '../screens/Records'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 3차(지난 기록 추이 R2 · 달력 H5): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const head = (ctx: Ctx, me: string, name: string, sev: number[], daysAgo = 1) =>
  Promise.all(
    sev.map((s, i) =>
      ctx.store.write('symptom_record', {
        id: newId(),
        person_id: me,
        place_id: `place-${name}`,
        place_name: name,
        local_date: addDays(todayIso(), -daysAgo - i),
        started_at: `${addDays(todayIso(), -daysAgo - i)}T09:00:00`,
        severity: s,
        entered_by: me,
      }),
    ),
  )
const text = () => document.body.textContent ?? ''

const open = async (ctx: Ctx, me: string, initial: 'pain' | 'trend' | 'day' = 'pain') => {
  renderWith(<DayRecords onBack={vi.fn()} initial={initial} />, ctx, me, me)
  await settle(80)
}

describe('R2 지난 기록 · 기간 보기(명세 v4.35)', () => {
  it('UT-R2-01: 탭 전체·아픈 곳·약, 기간 하루·7일·30일·기간 입력, 한눈에 아픈 횟수·세기 평균, 약 n/m회가 보임', async () => {
    const { ctx, me } = await selfCtx()
    await head(ctx, me, '머리', [2, 3])
    await open(ctx, me)
    for (const l of ['전체', '아픈 곳', '약']) expect(screen.getByRole('tab', { name: l })).toBeTruthy()
    for (const l of ['하루', '7일', '30일', '기간 입력']) expect(screen.getByRole('button', { name: l })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '90일' })).toBeNull()
    expect(text()).toContain('아픈 횟수')
    expect(text()).toContain('세기 평균')
    expect(text()).toContain('아픈 곳마다')
    await click(screen.getByTestId('HX-tab-all'))
    await settle(60)
    expect(screen.getByTestId('HX-dose').textContent).toMatch(/\d+\/\d+회/)
    expect(text()).not.toContain('아픈 곳마다')
  })
  it('UT-R2-02: 지난 진료가 있으면 "지난 진료 뒤"가 보이고 누르면 그날부터 오늘까지', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('visit', {
      id: newId(),
      person_id: me,
      starts_at: `${addDays(todayIso(), -9)}T10:00:00+09:00`,
    })
    await open(ctx, me)
    await click(screen.getByRole('button', { name: '지난 진료 뒤' }))
    await settle(60)
    expect(text()).toContain(`${monthDay(addDays(todayIso(), -9))} 진료 뒤 ~ 오늘 · 10일`)
  })
  it('UT-R2-04 · IT-R-066E: 기록이 없으면 안내', async () => {
    const { ctx, me } = await selfCtx()
    await open(ctx, me)
    expect(screen.getByText('이 기간에 적은 아픈 곳이 없어요')).toBeTruthy()
  })
  it('UT-R2-05: 머리 3번(세기 2·3·4) → 아픈 횟수 3회 · 아픈 날 3일 · 세기 평균 3("/5" 없음)', async () => {
    const { ctx, me } = await selfCtx()
    await head(ctx, me, '머리', [4, 3, 2])
    await open(ctx, me)
    const g = screen.getByTestId('HX-glance').textContent ?? ''
    expect(g).toMatch(/비교없음→3회/)
    expect(g).toMatch(/아픈 날없음→3일/)
    expect(g).toMatch(/세기 평균없음→3(?!\.|\/)/)
  })
  it('UT-R2-08: 숫자만 보여 주고 좋아짐·나빠짐·원인 문구가 없음', async () => {
    const { ctx, me } = await selfCtx()
    await head(ctx, me, '머리', [4, 3, 2])
    await head(ctx, me, '머리', [5], 40)
    await open(ctx, me)
    expect(text()).toContain('앞 30일과 비교')
    expect(text()).not.toMatch(/좋아졌|나빠졌|좋아짐|나빠짐|때문에|원인|늘었|줄었/)
  })
})

describe('H5 달력', () => {
  const open = async (ctx: Ctx, me: string, pick = vi.fn()) => {
    renderWith(<Calendar person={me} pick={pick} />, ctx, me, me)
    await settle(60)
    return pick
  }
  it('UT-H5-01: "yyyy년 m월", 요일 줄, 약 점·아픈 곳 점 범례가 보임', async () => {
    const { ctx, me } = await selfCtx()
    await open(ctx, me)
    const t = todayIso()
    expect(screen.getByText(`${Number(t.slice(0, 4))}년 ${Number(t.slice(5, 7))}월`)).toBeTruthy()
    for (const w of '일월화수목금토'.split('')) expect(screen.getAllByText(w).length).toBeGreaterThan(0)
    expect(text()).toContain('약 기록이 있는 날')
    expect(text()).toContain('아픈 곳 기록이 있는 날')
  })
  it('UT-H5-02: 이번 달에서는 "다음 달"이 꺼져 있음', async () => {
    const { ctx, me } = await selfCtx()
    await open(ctx, me)
    expect((screen.getByLabelText('다음 달') as HTMLButtonElement).disabled).toBe(true)
  })
  it('UT-H5-03: 오늘 뒤 날짜는 누를 수 없고 오늘까지는 누를 수 있음', async () => {
    const { ctx, me } = await selfCtx()
    await open(ctx, me)
    const t = todayIso()
    const cells = Array.from(document.querySelectorAll<HTMLButtonElement>('.cal-day'))
    expect(cells.length).toBeGreaterThan(27)
    for (const c of cells) {
      const day = Number(c.firstChild?.textContent)
      expect(c.disabled).toBe(day > Number(t.slice(8)))
    }
  })
  it('UT-H5-04: 이전 달로 가서 날짜를 누르면 그날 하루 기록으로(pick)', async () => {
    const { ctx, me } = await selfCtx()
    const pick = await open(ctx, me)
    await click(screen.getByLabelText('이전 달'))
    const prev = addDays(`${todayIso().slice(0, 7)}-01`, -1).slice(0, 7)
    await click(document.querySelectorAll<HTMLButtonElement>('.cal-day')[4])
    expect(pick).toHaveBeenCalledTimes(1)
    expect(String(pick.mock.calls[0][0]).startsWith(prev)).toBe(true)
  })
  it('UT-H5-05: 날짜 읽어 주기 = "m월 d일 약 기록 아픈 곳 기록 n번"', async () => {
    const { ctx, me } = await selfCtx()
    const d = todayIso()
    await head(ctx, me, '머리', [2, 3], 0)
    await ctx.store.write('dose_occurrence', {
      id: newId(),
      person_id: me,
      local_date: d,
      status: 'taken',
      taken_at: new Date().toISOString(),
    })
    await open(ctx, me)
    expect(screen.getByLabelText(`${monthDay(d)} 약 기록 아픈 곳 기록 1번`)).toBeTruthy()
  })
})
