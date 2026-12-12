// @vitest-environment jsdom
import { act, fireEvent } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { summarize, sheetText } from '../data/visitSheet'
import { DoseCard } from '../screens/Dose'
import { writePartial } from '../screens/Partial'
import { makeCtx, renderWith } from './render'

/** D-093 · DEC-024 ①: 묶음 '일부만' — 먹은 약만 고르기, 안 고른 약은 약별 예외 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null

async function bundle2() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '아침 묶음', status: 'active' })
  const meca = newId()
  const mexa = newId()
  await ctx.store.write('medication', { id: meca, person_id: me, bundle_id: b, name: 'Meca', amount: 1, unit: '정' })
  await ctx.store.write('medication', { id: mexa, person_id: me, bundle_id: b, name: 'Mexa', amount: 1, unit: '정' })
  const sc = newId()
  await ctx.store.write('dose_schedule', {
    id: sc,
    person_id: me,
    bundle_id: b,
    slot: null,
    fixed_time: '08:00',
    starts_date: todayIso(),
    ends_date: null,
  })
  for (const m of [meca, mexa])
    await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id: sc, medication_id: m })
  const dose = (await ctx.store.doses(todayIso(), me))[0]
  return { ctx, me, dose, meca, mexa, b }
}

const at8 = () => new Date(`${todayIso()}T08:05:00`)

describe('D-093 일부만', () => {
  it('약 카드 일부만 → Mexa 끄기 → 회차는 먹었어요 + Mexa 예외, 말풍선에 한 줄', async () => {
    const { ctx, me, dose, mexa } = await bundle2()
    const r = renderWith(<DoseCard dose={dose} now={at8} />, ctx, me, me)
    await settle()
    fireEvent.click(byId('C1-partial')!)
    await settle()
    fireEvent.click(byId(`C2-part-${mexa}`)!)
    expect(byId('C2-part-save')!.textContent).toBe('1가지 먹었다고 적기')
    fireEvent.click(byId('C2-part-save')!)
    await settle()
    const occ = (await ctx.store.select('dose_occurrence', { id: dose.id }))[0]
    expect(occ.status).toBe('taken')
    const ex = await ctx.store.select('dose_exception', { occurrence_id: dose.id })
    expect(ex.map((e) => e.medication_id)).toEqual([mexa])
    r.unmount()
    const answered = (await ctx.store.doses(todayIso(), me))[0]
    renderWith(<DoseCard dose={answered} now={at8} />, ctx, me, me)
    await settle()
    expect(byId('C2-partial')!.textContent).toContain('2가지 중 1가지 먹음 · Mexa 안 먹음')
  })
  it('모두 끄면 안 먹어요, 다시 모두 켜면 예외 지움', async () => {
    const { ctx, me, dose, meca, mexa } = await bundle2()
    const meds = [
      { id: meca, name: 'Meca' },
      { id: mexa, name: 'Mexa' },
    ]
    expect(await writePartial(ctx.store, dose, meds, [], { personId: me })).toBe('not_taken')
    expect((await ctx.store.select('dose_occurrence', { id: dose.id }))[0].status).toBe('not_taken')
    expect(await writePartial(ctx.store, dose, meds, [meca], { personId: me })).toBe('partial')
    expect(await writePartial(ctx.store, dose, meds, [meca, mexa], { personId: me })).toBe('taken')
    const left = (await ctx.store.select('dose_exception', { occurrence_id: dose.id })).filter((e) => !e.deleted_at)
    expect(left.length).toBe(0)
  })
  it('보여 줄 한 장: 일부만은 따로 세고 안 먹은 약 이름', async () => {
    const { ctx, me, dose, meca, mexa, b } = await bundle2()
    await writePartial(
      ctx.store,
      dose,
      [
        { id: meca, name: 'Meca' },
        { id: mexa, name: 'Mexa' },
      ],
      [meca],
      { personId: me },
    )
    const s = summarize(
      {
        records: [],
        noSymptom: [],
        occurrences: await ctx.store.select('dose_occurrence', { person_id: me }),
        bundles: await ctx.store.select('med_bundle', { id: b }),
        person: me,
        exceptions: await ctx.store.select('dose_exception', { person_id: me }),
        medications: await ctx.store.select('medication', { person_id: me }),
      },
      todayIso(),
      todayIso(),
    )
    expect(s.meds[0]).toMatchObject({ taken: 0, partial: 1, missed: { Mexa: 1 } })
    expect(sheetText(s, (d) => d)).toContain('먹음 0 · 일부만 1(Mexa 안 먹음 1)')
  })
})

describe('D-095 지운 예외 다시 끄기', () => {
  it('한 번 지운 예외(deleted_at)를 다시 끄면 되살아남', async () => {
    const { ctx, me, dose, meca, mexa } = await bundle2()
    const meds = [
      { id: meca, name: 'Meca' },
      { id: mexa, name: 'Mexa' },
    ]
    await writePartial(ctx.store, dose, meds, [meca], { personId: me })
    const ex = (await ctx.store.select('dose_exception', { occurrence_id: dose.id }))[0]
    // 폰(네이티브) 저장소처럼 지운 줄이 deleted_at으로 남은 상태(select에는 안 보임)
    await ctx.store.write('dose_exception', { id: ex.id, deleted_at: '2026-12-07T00:00:00Z' })
    expect((await ctx.store.select('dose_exception', { occurrence_id: dose.id })).length).toBe(0)
    expect(await writePartial(ctx.store, dose, meds, [meca], { personId: me })).toBe('partial')
    const rows = await ctx.store.select('dose_exception', { occurrence_id: dose.id })
    expect(rows.length).toBe(1)
    expect(rows[0].id).toBe(ex.id)
    expect(rows[0].deleted_at).toBeNull()
    expect(rows[0].medication_id).toBe(mexa)
  })
})
