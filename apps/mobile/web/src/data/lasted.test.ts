import { describe, expect, it } from 'vitest'
import { dayText, endAt, firstEnd, lastedText, spanText, wokeAt } from './lasted'

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m)

describe('D-1225-02 아픈 곳 길이', () => {
  it('길이 표기: 잠깐 · N분간 · 1시간 · H시간 M분 · 모름은 빈 글', () => {
    expect([5, 1, 30, 59, 60, 120, 130, null, 0].map(lastedText)).toEqual([
      '잠깐',
      '1분간',
      '30분간',
      '59분간',
      '1시간',
      '2시간',
      '2시간 10분',
      '',
      '',
    ])
    expect(spanText(5)).toBe('5분')
  })
  it('끝난 시각: 시작보다 뒤 · 지금까지만', () => {
    const start = at(25, 8, 25)
    const now = at(25, 15, 27)
    expect(endAt(start, '10:35', now)).toEqual(at(25, 10, 35))
    expect(endAt(start, '08:25', now)).toBeNull()
    expect(endAt(start, '08:00', now)).toBeNull() // 다음 날 8시 = 아직 안 옴
    expect(endAt(start, '15:30', now)).toBeNull()
  })
  it('지난 날짜: 시작보다 앞이면 다음 날', () => {
    expect(endAt(at(20, 23), '01:10', at(25, 9))).toEqual(at(21, 1, 10))
    expect(endAt(at(24, 23, 30), '00:20', at(25, 0, 40))).toEqual(at(25, 0, 20))
  })
  it('시트를 열 때 값: 시작 30분 뒤, 아직이면 가장 늦은 칸, 칸이 없으면 null', () => {
    expect(firstEnd(at(25, 8, 25), at(25, 15, 27))).toBe('08:55')
    expect(firstEnd(at(25, 15, 7), at(25, 15, 27))).toBe('15:25')
    expect(firstEnd(at(25, 15, 26), at(25, 15, 27))).toBeNull()
  })
  it('하루 종일: 일어난 시각(쉬는 날은 주말 시각)부터, 새벽이면 어제부터', () => {
    const life = [{ id: 'l', slot: 'before_breakfast', at_time: '06:40:00', weekend_time: '09:00' }]
    expect(wokeAt(life, at(21, 15))).toEqual(at(21, 6, 40)) // 월요일
    expect(wokeAt(life, at(20, 15))).toEqual(at(20, 9)) // 일요일
    expect(wokeAt(life, at(21, 2))).toEqual(at(20, 9)) // 새벽
    expect(wokeAt([], at(21, 15))).toEqual(at(21, 7, 30))
    expect(dayText(at(20, 9), at(21, 2))).toBe('어제 오전 9:00부터 17시간 동안')
  })
})
