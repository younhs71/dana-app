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

describe('UT-COM-06 보여 줄 한 장', () => {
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
    expect(s.meds).toEqual([{ bundleId: 'm', name: '약A', taken: 1, notTaken: 1, none: 1, later: 0 }])
    expect(s.noSymptomDays).toBe(1)
    expect(s.writers).toMatchObject({ self: 4, guardian: 2, late: 0 })
  })

  it('고른 곳만 넣을 수 있다', () => {
    const s = summarize({ ...input, placeIds: ['b'] }, '2026-11-28', '2026-12-05')
    expect(s.places.map((p) => p.name)).toEqual(['배'])
  })

  it('판단하는 말이 없다(Q-29 전)', () => {
    const t = sheetText(summarize(input, '2026-11-28', '2026-12-05'), (d) => d)
    for (const w of ['좋아', '나빠', '개선', '악화', '심해졌', '줄었']) expect(t).not.toContain(w)
  })

  it('D-034: 아직 시각 전인 오늘 회차는 기록 없음이 아니라 오늘 남음', () => {
    const at = Date.parse('2026-12-05T12:00:00+09:00')
    const s = summarize(
      {
        ...input,
        occurrences: [
          { id: 'a', bundle_id: 'm', local_date: '2026-12-05', planned_at: '2026-12-04T23:00:00Z' }, // 8시, 지남
          { id: 'b', bundle_id: 'm', local_date: '2026-12-05', planned_at: '2026-12-05T10:00:00Z' }, // 19시, 아직
          {
            id: 'c',
            bundle_id: 'm',
            local_date: '2026-12-05',
            status: 'postponed',
            planned_at: '2026-12-04T23:00:00Z',
            moved_at: '2026-12-05T04:00:00Z', // 13시로 미룸, 아직
          },
        ],
      },
      '2026-12-05',
      '2026-12-05',
      at,
    )
    expect(s.meds[0]).toMatchObject({ none: 1, later: 2 })
    expect(sheetText(s, (d) => d)).toContain('오늘 남음 2')
  })

  it('D-034(R3): 기록 줄이 아직 없는 오늘 저녁 회차도 오늘 남음', () => {
    const at = Date.parse('2026-12-05T13:08:00+09:00')
    const s = summarize(
      {
        ...input,
        occurrences: [
          { id: 'a', bundle_id: 'm', local_date: '2026-12-05', status: 'taken', planned_at: '2026-12-04T23:00:00Z' },
        ],
        today: [
          { id: 'a', bundleId: 'm', plannedAt: '2026-12-05T08:00', status: 'taken', movedAt: null, date: '2026-12-05' },
          { id: 'e', bundleId: 'm', plannedAt: '2026-12-05T19:00', status: null, movedAt: null, date: '2026-12-05' },
        ],
      },
      '2026-12-05',
      '2026-12-05',
      at,
    )
    expect(s.meds[0]).toMatchObject({ taken: 1, none: 0, later: 1 })
    expect(sheetText(s, (d) => d)).toContain('오늘 남음 1')
  })
})

describe('R9', () => {
  const base = { person: P, occurrences: [], bundles: [] }
  it('D-084 아픈 곳을 적은 날은 없었던 날로 세지 않음', () => {
    const s = summarize(
      {
        ...base,
        records: [rec('a', '머리', '2026-12-04', 3)],
        noSymptom: [
          { id: 'n1', local_date: '2026-12-04' },
          { id: 'n2', local_date: '2026-12-05' },
        ],
      } as never,
      '2026-12-01',
      '2026-12-05',
    )
    expect(s.noSymptomDays).toBe(1)
  })
  it('D-085 세기 모름만 있으면 "모름", 아이 척도는 말', () => {
    const s = summarize(
      {
        ...base,
        records: [
          { ...rec('a', '머리', '2026-12-04', 0), severity: null },
          { ...rec('b', '배', '2026-12-04', 3), severity_word: 'c_much' },
        ],
        noSymptom: [],
      } as never,
      '2026-12-01',
      '2026-12-05',
    )
    const text = sheetText(s, (d) => d)
    expect(text).toContain('머리: 1일 · 1번 · 가장 셀 때 모름')
    expect(text).toContain('배: 1일 · 1번 · 가장 셀 때 많이')
  })
})
