import { describe, expect, it } from 'vitest'
import { localDay } from './time'

describe('D-031 날짜는 이 폰 날짜로', () => {
  it('날짜만 있으면 그대로, 때는 이 폰 시간대로', () => {
    expect(localDay('2026-12-06')).toBe('2026-12-06')
    const t = new Date(2026, 11, 6, 1, 30) // 이 폰 시각 12/6 01:30
    expect(localDay(t.toISOString())).toBe('2026-12-06')
  })
})
