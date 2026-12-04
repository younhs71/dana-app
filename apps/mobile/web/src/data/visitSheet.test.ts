import { describe, expect, it } from 'vitest'
import { sheetText, summarize } from './visitSheet'

const P = 'p1'
const rec = (place: string, name: string, date: string, sev: number, by = P) => ({
  id: `${place}${date}${sev}`,
  place_id: place,
  place_name: name,
  local_date: date,
  severity: sev,
  entered_by: by,
})

describe('보여 줄 한 장', () => {
  const input = {
    person: P,
    records: [
      rec('a', '머리', '2026-12-01', 2),
      rec('a', '머리', '2026-12-01', 4, 'mom'),
      rec('a', '머리', '2026-12-03', 3),
      rec('b', '배', '2026-12-02', 5),
      rec('b', '배', '2026-11-01', 5), // 기간 밖
    ],
    noSymptom: [{ id: 'n', local_date: '2026-12-04' }],
    occurrences: [
      { id: 'o1', bundle_id: 'm', local_date: '2026-12-01', status: 'taken', entered_by: P },
      { id: 'o2', bundle_id: 'm', local_date: '2026-12-02', status: 'not_taken', entered_by: 'mom' },
      { id: 'o3', bundle_id: 'm', local_date: '2026-12-03', status: 'postponed' },
    ],
    bundles: [{ id: 'm', name: '약A' }],
  }

  it('아픈 곳을 날 수 순으로, 약은 숫자만 나란히', () => {
    const s = summarize(input, '2026-11-28', '2026-12-05')
    expect(s.places.map((p) => [p.name, p.days, p.times, p.top])).toEqual([
      ['머리', 2, 3, 4],
      ['배', 1, 1, 5],
    ])
    expect(s.meds).toEqual([{ bundleId: 'm', name: '약A', taken: 1, notTaken: 1, none: 1 }])
    expect(s.noSymptomDays).toBe(1)
    expect(s.writers).toEqual({ self: 4, guardian: 2 })
  })

  it('고른 곳만 넣을 수 있다', () => {
    const s = summarize({ ...input, placeIds: ['b'] }, '2026-11-28', '2026-12-05')
    expect(s.places.map((p) => p.name)).toEqual(['배'])
  })

  it('판단하는 말이 없다(Q-29 전)', () => {
    const t = sheetText(summarize(input, '2026-11-28', '2026-12-05'), (d) => d)
    for (const w of ['좋아', '나빠', '개선', '악화', '심해졌', '줄었']) expect(t).not.toContain(w)
  })
})
