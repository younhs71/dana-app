// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays, monthDay } from '../app/time'
import { newId, todayIso } from '../data/store'
import { Calendar, Trend } from '../screens/Records'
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

describe('R2 지난 기록 · 추이', () => {
  it('UT-R2-01: 기간 7·30·90일·진료 사이, 아픈 곳 주별 횟수·세기 평균, 약 기록 n/m회가 보임', async () => {
    const { ctx, me } = await selfCtx()
    await head(ctx, me, '머리', [2, 3])
    renderWith(<Trend person={me} />, ctx, me, me)
    await settle(60)
    for (const l of ['7일', '30일', '90일', '진료 사이']) expect(screen.getByRole('button', { name: l })).toBeTruthy()
    expect(text()).toContain('머리 · 주별 횟수와 세기')
    expect(text()).toContain('세기 평균')
    expect(screen.getByTestId('R2-dose').textContent).toMatch(/약 기록\s*\d+\/\d+회/)
  })
  it('UT-R2-02: 지난 진료가 있으면 "진료 사이" 선택지가 보이고 30일 안내가 없음', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('visit', {
      id: newId(),
      person_id: me,
      starts_at: `${addDays(todayIso(), -9)}T10:00:00+09:00`,
    })
    renderWith(<Trend person={me} />, ctx, me, me)
    await settle(60)
    await click(screen.getByRole('button', { name: '진료 사이' }))
    expect(screen.queryByText(/아직 지난 진료가 없어/)).toBeNull()
  })
  it('UT-R2-04 · IT-R-066E: 기록이 없으면 안내', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<Trend person={me} />, ctx, me, me)
    await settle(60)
    expect(screen.getByText('이 기간에 적은 아픈 곳이 없어요')).toBeTruthy()
  })
  it('UT-R2-05: 머리 3번(세기 2·3·4) → "세기 평균 3.0/5 · 가장 셌던 날 …(4/5)"', async () => {
    const { ctx, me } = await selfCtx()
    await head(ctx, me, '머리', [4, 3, 2])
    renderWith(<Trend person={me} />, ctx, me, me)
    await settle(60)
    expect(text()).toMatch(/세기 평균 3\.0\/5 · 가장 셌던 날 .+\(4\/5\)/)
  })
  it('UT-R2-08: 숫자만 보여 주고 좋아짐·나빠짐·원인 문구가 없음', async () => {
    const { ctx, me } = await selfCtx()
    await head(ctx, me, '머리', [4, 3, 2])
    renderWith(<Trend person={me} />, ctx, me, me)
    await settle(60)
    expect(text()).not.toMatch(/좋아졌|나빠졌|좋아짐|나빠짐|때문에|원인/)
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
