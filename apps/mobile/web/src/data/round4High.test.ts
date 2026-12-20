import { describe, expect, it } from 'vitest'
import { answerAsk, askBefore, askSlot, type DoseLine } from './medDraft'

// D-1221-02: 점심 · 저녁 식전 약(ER-08 노란 확인). 줄의 칸은 점심 · 저녁인데 시각이 비어 있어
// 예전 카드는 12:00으로 보고 저녁 줄도 '점심 식전'으로 띄웠고, '점심 시간 그대로'가 저녁 줄을 점심으로 옮겼다
const line = (slot: DoseLine['slot']): DoseLine => ({
  id: slot ?? 'x',
  slot,
  time: null,
  meal: 'after',
  amount: 1,
  askTime: true,
})
const life = { lunch: '12:30', dinner: '18:30' }

describe('D-1221-02 식전 확인 카드는 줄의 칸을 지킨다', () => {
  it('UT-MN31-ASK-01: 저녁 줄은 저녁 카드, 식전 시각 = 저녁 식사 − 30분', () => {
    expect(askSlot(line('dinner'))).toBe('dinner')
    expect(askBefore(line('dinner'), life)).toBe('18:00')
    expect(askSlot(line('lunch'))).toBe('lunch')
    expect(askBefore(line('lunch'), life)).toBe('12:00')
    expect(askBefore(line('dinner'), {})).toBe('18:30') // 식사 시각을 안 정했으면 기본 19:00 − 30분
  })
  it('UT-MN31-ASK-02: "저녁 시간 그대로"는 저녁 칸 식후로 남고 점심으로 옮기지 않는다', () => {
    const l = answerAsk(line('dinner'), 'meal', life)
    expect([l.slot, l.time, l.meal, l.askTime]).toEqual(['dinner', null, 'after', undefined])
  })
  it('UT-MN31-ASK-03: 식전 시각 칩은 그 시각 식전 줄이 된다(점심 · 저녁 두 줄이 따로 남음)', () => {
    const a = answerAsk(line('lunch'), 'before', life)
    const b = answerAsk(line('dinner'), 'before', life)
    expect([a.slot, a.time, a.meal]).toEqual([null, '12:00', 'before'])
    expect([b.slot, b.time, b.meal]).toEqual([null, '18:00', 'before'])
  })
})
