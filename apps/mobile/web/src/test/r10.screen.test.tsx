// @vitest-environment jsdom
import { act } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { DayRecords } from '../screens/Body'
import { makeCtx, renderWith } from './render'

/** 재시험 R10(시험 지시문 v0.16) 개발 쪽 시험 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

async function rec(birth: number, rows: { severity: number | null; word: string | null }[]) {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: 'p', birth_year: birth, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const place = (await ctx.store.select('symptom_place', { person_id: me }))[0]
  for (const r of rows) {
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_id: place.id,
      place_name: String(place.name),
      severity: r.severity,
      severity_word: r.word,
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
    })
  }
  renderWith(<DayRecords onBack={() => undefined} initial="pain" />, ctx, me, me)
  await settle()
  return document.body.textContent ?? ''
}

describe('R10', () => {
  it('D-086 아이 3단계 기록은 추이도 말로(평균 · n/5 없음), 세기 모름은 빠짐', async () => {
    const t = await rec(2016, [
      { severity: null, word: null },
      { severity: 3, word: 'c_much' },
    ])
    expect(t).toContain('가장 셀 때없음→많이')
    // 날짜 '12/5' 같은 것은 세기 점수가 아니다 — 점수 모양(4.0/5 · 4/5)만 막는다
    expect(t).not.toMatch(/\d\.\d\/5|(?<![\d/])[1-5]\/5(?!\d)/)
  })
  it('D-086 성인 기록은 세기 평균 숫자(명세 v4.35: 한눈에는 /5 없이)', async () => {
    const t = await rec(1980, [{ severity: 4, word: 'a4' }])
    expect(t).toContain('세기 평균없음→4')
  })
})
