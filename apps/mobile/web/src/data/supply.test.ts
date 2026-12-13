import { describe, expect, it } from 'vitest'
import { supply } from './supply'

describe('UT-COM-04 남은 약 · 다음 진료', () => {
  const now = Date.parse('2026-12-05T09:00:00+09:00')
  it('가장 빨리 끝나는 약과 가장 가까운 진료', () => {
    const s = supply(
      [
        { id: 'a', ends_date: '2026-12-09' },
        { id: 'b', ends_date: '2026-12-20' },
        { id: 'c', ends_date: '2026-12-01' },
      ],
      [{ id: 'v', starts_at: '2026-12-08T10:00:00+09:00' }],
      '2026-12-05',
      now,
    )
    expect(s.line).toBe('약 5일치 남음 · 다음 진료 D-3')
  })
  it('없으면 빈 줄', () => {
    expect(supply([], [], '2026-12-05', now).line).toBe('')
  })
})
