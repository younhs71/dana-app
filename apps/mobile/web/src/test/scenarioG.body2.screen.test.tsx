// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { newId, todayIso } from '../data/store'
import { DayRecords, NightClose } from '../screens/Body'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 2차(밤 정리 S8 · 지난 기록 R1 · 중요 증상 S3): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const flush = (ms = 40) =>
  act(async () => {
    await settle(ms)
  })

async function withDose(ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], me: string, hhmm = '00:00') {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: me,
    bundle_id: b,
    slot: null,
    fixed_time: hhmm,
    starts_date: todayIso(),
    ends_date: null,
  })
}
async function night(opts: { dose?: boolean } = {}) {
  const { ctx, me } = await selfCtx()
  if (opts.dose) await withDose(ctx, me)
  renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
  await flush()
  return { ctx, me }
}

describe('S8 밤 정리', () => {
  it('UT-S8-02: 오늘 약 다 적음(약 없음) → "오늘 약은 모두 적혀 있어요"', async () => {
    await night()
    expect(screen.getByText('오늘 약은 모두 적혀 있어요')).toBeTruthy()
  })
  it('UT-S8-03: 기록 없는 약 1개 → 안 먹었어요 → 그 회차가 not_taken으로 기록', async () => {
    const { ctx, me } = await night({ dose: true })
    await click(screen.getByText('안 먹었어요'))
    await waitFor(async () => expect((await ctx.store.doses(todayIso(), me))[0].status).toBe('not_taken'))
  })
  it('UT-S8-04: 낮에 머리 기록 → "낮에 적은 것: hh:mm 머리 (그대로 두고 더 적어요)"', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_id: newId(),
      place_name: '머리',
      severity: 3,
      severity_word: 'a3',
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
    })
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await flush()
    // hhmm은 10시 전이면 한 자리 시(예: 9:05) — 시험이 시각에 따라 깨지지 않게
    expect(screen.getByText(/낮에 적은 것: \d{1,2}:\d\d 머리 .*\(그대로 두고 더 적어요\)/)).toBeTruthy()
  })
  it('UT-S8-06: 이미 증상 없음 적음 → 아픈 곳 없었어요 다시 누르면 칩 상태 그대로 한 줄만 유지', async () => {
    const { ctx, me } = await night()
    await click(screen.getAllByTestId('S8-no-pain')[0])
    await waitFor(async () => expect(await ctx.store.select('no_symptom_day', { person_id: me })).toHaveLength(1))
    await click(screen.getAllByTestId('S8-no-pain')[0])
    await flush()
    expect((await ctx.store.select('no_symptom_day', { person_id: me })).length).toBe(1)
  })
})

describe('R1 지난 기록', () => {
  async function r1(setup?: (ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], me: string) => Promise<void>) {
    const { ctx, me } = await selfCtx()
    await setup?.(ctx, me)
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await flush(80)
    return { ctx, me }
  }
  it('UT-R1-03: 기록 없는 날 → "아픈 곳 기록이 없어요"', async () => {
    await r1()
    expect(screen.getByText(/아픈 곳 기록이 없어요/)).toBeTruthy()
  })
  it('UT-R1-04: 증상 없음 적은 날 → "아픈 곳 없었어요"', async () => {
    await r1(async (ctx, me) => {
      await ctx.store.write('no_symptom_day', {
        id: newId(),
        person_id: me,
        local_date: todayIso(),
        entered_by: me,
        entered_via: 'night_close',
      })
    })
    expect(screen.getAllByText(/아픈 곳 없었어요/).length).toBeGreaterThan(0)
  })
  it('UT-R1-05: 먹을 약 없던 날 → "이날 먹을 약이 없었어요"', async () => {
    await r1()
    expect(screen.getByText(/이날 먹을 약이 없었어요/)).toBeTruthy()
  })
  it('UT-R1-07: 보호자가 대신 적은 약 → 줄에 "○○가 대신"', async () => {
    const { ctx, me } = await selfCtx()
    await withDose(ctx, me)
    const d = (await ctx.store.doses(todayIso(), me))[0]
    await ctx.store.answer(d.id, 'taken', { personId: me })
    const occ = (await ctx.store.select('dose_occurrence', { person_id: me }))[0]
    await ctx.store.write('dose_occurrence', { id: occ.id, entered_by: newId(), entered_via: 'guardian' })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await flush(80)
    expect(document.body.textContent).toMatch(/가족이 대신/)
  })
  it('UT-R1-09: 그때 적음 → 약 줄 "직접 · 실시간"', async () => {
    const { ctx, me } = await selfCtx()
    const n = new Date()
    await withDose(ctx, me, `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`)
    const d = (await ctx.store.doses(todayIso(), me))[0]
    await ctx.store.answer(d.id, 'taken', { personId: me })
    await ctx.store.write('dose_occurrence', { id: d.id, entered_by: me, entered_via: 'self' })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await flush(80)
    expect(document.body.textContent).toMatch(/직접 · 실시간/)
  })
  it('R-1229-01: 먹은 회차는 약 시각이 아니라 먹은 시각으로, 줄은 그 시각 순서로', async () => {
    const { ctx, me } = await selfCtx()
    await withDose(ctx, me, '00:00')
    await withDose(ctx, me, '00:01')
    await withDose(ctx, me, '00:02')
    const [first, second] = await ctx.store.doses(todayIso(), me)
    const at = (m: number) => {
      const d = new Date()
      d.setHours(0, m, 0, 0)
      return d.toISOString()
    }
    // 첫 회차를 둘째보다 늦게 먹음, 셋째는 아직 안 적음
    await ctx.store.write('dose_occurrence', {
      id: first.id,
      person_id: me,
      local_date: todayIso(),
      planned_at: first.plannedAt,
      status: 'taken',
      taken_at: at(9),
      entered_by: me,
      entered_via: 'self',
    })
    await ctx.store.write('dose_occurrence', {
      id: second.id,
      person_id: me,
      local_date: todayIso(),
      planned_at: second.plannedAt,
      status: 'taken',
      taken_at: at(5),
      entered_by: me,
      entered_via: 'self',
    })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await flush(80)
    const times = () => [...document.querySelectorAll('.r1-dose .when')].map((x) => x.textContent)
    expect(times()).toEqual(['0:02', '0:05', '0:09'])
    // 고치기 창 제목은 약 시각 그대로
    await click(document.querySelectorAll<HTMLElement>('.r1-dose')[2])
    expect(screen.getByText(/· 0:00$/)).toBeTruthy()
  })
})
