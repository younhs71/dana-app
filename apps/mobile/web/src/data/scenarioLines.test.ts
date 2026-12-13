import { describe, expect, it } from 'vitest'
import { sc15Line } from './scenarioLines'
import { newsLines, newsTitle } from './newsLines'

describe('SC15 처방 줄(B4 v4.5)', () => {
  const med = (o: Record<string, unknown>) => ({ id: String(o.id ?? 'm'), bundle_id: 'b1', ...o })
  it('그 묶음에서 가장 먼저 끝나는 약: "12월 7일까지 · 처방 14일분"', () => {
    const meds = [
      med({ id: 'a', prescribed_date: '2026-11-24', days_supply: 14 }), // 12/7
      med({ id: 'b', ends_date: '2026-12-10', days_supply: 17 }),
      med({ id: 'c', ends_date: '2026-12-01', is_prn: true }), // 필요할 때 약 빼기
      med({ id: 'd', ends_date: '2026-12-02', remind_before_end: false }), // 알림 끈 약 빼기
      med({ id: 'e', ends_date: '2026-12-03', deleted_at: '2026-12-01' }),
      { id: 'f', bundle_id: 'b2', ends_date: '2026-12-01', days_supply: 3 }, // 다른 묶음
    ]
    expect(sc15Line(meds, 'b1')).toBe('12월 7일까지 · 처방 14일분')
  })
  it('며칠분이 없으면 날짜만, 약이 없으면 줄 없음', () => {
    expect(sc15Line([med({ ends_date: '2026-01-05' })], 'b1')).toBe('1월 5일까지')
    expect(sc15Line([], 'b1')).toBeNull()
  })
})

describe('소식 두 줄(S7 · S5n · N3)', () => {
  it('첫 줄 · 둘째 줄을 나누고, 옛 한 줄 소식은 둘째 줄 없음', () => {
    expect(newsLines('하늘이의 아침 약 기록이 아직 없어요\n8:30 약 · 30분이 지났어요')).toEqual([
      '하늘이의 아침 약 기록이 아직 없어요',
      '8:30 약 · 30분이 지났어요',
    ])
    expect(newsLines('하늘이 · 아침 약 기록이 아직 없어요')).toEqual(['하늘이 · 아침 약 기록이 아직 없어요', ''])
    expect(newsTitle("하늘이가 '많이 아파요'를 눌렀어요\n14:20 · 아이 폰에서")).toBe(
      "하늘이가 '많이 아파요'를 눌렀어요",
    )
  })
})
