import { describe, expect, it } from 'vitest'
import { localDay } from './time'
import { validAmount } from '../screens/AddMed'

describe('D-031 날짜는 이 폰 날짜로', () => {
  it('날짜만 있으면 그대로, 때는 이 폰 시간대로', () => {
    expect(localDay('2026-12-06')).toBe('2026-12-06')
    const t = new Date(2026, 11, 6, 1, 30) // 이 폰 시각 12/6 01:30
    expect(localDay(t.toISOString())).toBe('2026-12-06')
  })
})

describe('D-025 한 번 양', () => {
  it('0보다 큰 수만', () => {
    expect(validAmount('-11')).toBe(1)
    expect(validAmount('0')).toBe(1)
    expect(validAmount('abc')).toBe(1)
    expect(validAmount('0.5')).toBe(0.5)
    expect(validAmount('2')).toBe(2)
    expect(validAmount('500')).toBe(99)
  })
})
