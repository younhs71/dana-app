// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { DayRecords } from '../screens/Body'
import { Trend } from '../screens/Records'
import { writePartial } from '../screens/Partial'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 4차 통합(화면 여정 2: 투약 회차 · 간편 등록 · 묶음 일부 예외): 앱·서버 코드는 그대로 */
const flush = (ms = 80) =>
  act(async () => {
    await settle(ms)
  })
const text = () => document.body.textContent ?? ''

/** 묶음 하나 · 약 n개 · 회차 시각들(고정 시각) */
async function plan(ctx: Ctx, me: string, times: string[], names = ['약A', '약B']) {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음 A', status: 'active' })
  const meds: { id: string; name: string }[] = []
  for (const name of names) {
    const id = newId()
    meds.push({ id, name })
    await ctx.store.write('medication', {
      id,
      person_id: me,
      bundle_id: b,
      name,
      amount: 1,
      unit: '정',
      days_supply: 30,
      prescribed_date: todayIso(),
    })
  }
  for (const t of times) {
    const s = newId()
    await ctx.store.write('dose_schedule', {
      id: s,
      person_id: me,
      bundle_id: b,
      fixed_time: t,
      starts_date: todayIso(),
      ends_date: null,
    })
    for (const m of meds)
      await ctx.store.write('schedule_item', {
        id: newId(),
        person_id: me,
        schedule_id: s,
        medication_id: m.id,
        amount: 1,
      })
  }
  return { b, meds }
}

describe('IT-R 투약 회차 만들기', () => {
  it('IT-R-024N: 하루가 지나면 그날 회차가 일정대로 자동으로 생기고, 알림 쉬는 날은 없다', async () => {
    const { ctx, me } = await selfCtx()
    await plan(ctx, me, ['08:00', '20:00'])
    const tomorrow = addDays(todayIso(), 1)
    expect((await ctx.store.doses(tomorrow, me)).map((d) => d.plannedAt)).toEqual([
      `${tomorrow}T08:00:00`,
      `${tomorrow}T20:00:00`,
    ])
    // 모든 약 알림 쉬기(내일부터 3일): 쉬는 날 회차는 없고, 쉬기가 끝나는 날부터 다시 생긴다
    await ctx.store.write('med_pause', {
      id: newId(),
      person_id: me,
      bundle_id: null,
      starts_date: tomorrow,
      ends_date: addDays(tomorrow, 2),
    })
    expect(await ctx.store.doses(tomorrow, me)).toHaveLength(0)
    expect(await ctx.store.doses(addDays(tomorrow, 2), me)).toHaveLength(0)
    expect(await ctx.store.doses(addDays(tomorrow, 3), me)).toHaveLength(2)
    // 오늘은 쉬기 밖이라 그대로
    expect(await ctx.store.doses(todayIso(), me)).toHaveLength(2)
  })
  it('IT-R-042N · IT-R-048N · IT-R-115E: 먹었어요 · 일부만 · 조금 뒤에 · 안 먹어요 → 각 상태가 기록되고 지난 기록에 보인다', async () => {
    const { ctx, me } = await selfCtx()
    const { meds } = await plan(ctx, me, ['00:00', '00:01', '00:02', '00:03', '00:04'])
    const d = await ctx.store.doses(todayIso(), me)
    expect(d).toHaveLength(5)
    await ctx.store.answer(d[0].id, 'taken', { personId: me })
    // 일부만: 약A만 먹음 → 먹었어요 + 약B 예외 한 줄
    expect(await writePartial(ctx.store, d[1], meds, [meds[0].id], { personId: me })).toBe('partial')
    await ctx.store.answer(d[2].id, 'later', { personId: me, minutes: 30 })
    await ctx.store.answer(d[3].id, 'not_taken', { personId: me })
    // 일부만 → 둘 다 해제 = 안 먹어요와 같은 기록, 예외 줄은 남지 않음
    expect(await writePartial(ctx.store, d[4], meds, [meds[1].id], { personId: me })).toBe('partial')
    expect(await writePartial(ctx.store, d[4], meds, [], { personId: me })).toBe('not_taken')
    const st = Object.fromEntries(
      (await ctx.store.select('dose_occurrence', { person_id: me })).map((r) => [r.id, [r.status, r.moved_at]]),
    )
    expect(st[d[0].id][0]).toBe('taken')
    expect(st[d[1].id][0]).toBe('taken')
    expect(st[d[2].id][0]).toBe('postponed')
    expect(st[d[2].id][1]).toBeTruthy()
    expect(st[d[3].id][0]).toBe('not_taken')
    expect(st[d[4].id][0]).toBe('not_taken')
    const ex = (await ctx.store.select('dose_exception', { person_id: me })).filter((e) => !e.deleted_at)
    expect(ex.map((e) => [e.occurrence_id, e.medication_id, e.status])).toEqual([[d[1].id, meds[1].id, 'not_taken']])
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await flush()
    expect(text()).toContain('2가지 중 1가지 먹음 · 약B 안 먹음')
    expect((text().match(/안 먹어요/g) ?? []).length).toBeGreaterThanOrEqual(2)
  })
})

describe('R2 약 기록 분모 (희성님 12/20 결정)', () => {
  it('UT-R2-07: 기록 없는 지난 복용도 분모에 넣는다 — 4회 중 1회 먹음 → "약 기록 1/4회"', async () => {
    const { ctx, me } = await selfCtx()
    await plan(ctx, me, ['00:00', '00:01', '00:02', '00:03'])
    const d = await ctx.store.doses(todayIso(), me)
    await ctx.store.answer(d[0].id, 'taken', { personId: me })
    renderWith(<Trend person={me} />, ctx, me, me)
    await flush()
    expect(screen.getByTestId('R2-dose').textContent).toMatch(/약 기록\s*1\/4회/)
  })
})
