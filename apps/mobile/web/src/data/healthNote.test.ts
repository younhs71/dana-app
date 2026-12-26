import { describe, expect, it } from 'vitest'
import { healthLine, healthNote } from './health'

const at = new Date(2026, 11, 27, 7, 20).toISOString()
const row = (body: string, more = {}) => ({ id: 'x', kind: 'recorded_line', body, created_at: at, ...more })

describe('D-1226-36 물 · 잠 · 몸 상태 줄', () => {
  it.each([
    [healthLine('water', '1'), '물 1잔 등록 · 7:20'],
    [healthLine('sleep', '240'), '잠 4시간 등록 · 7:20'],
    [healthLine('sleep', '270'), '잠 4시간 30분 등록 · 7:20'],
    [healthLine('body', '좋음'), '오늘 몸 · 좋음 등록 · 7:20'],
  ])('%s → %s', (body, shown) => {
    expect(healthNote(row(body))).toBe(shown)
  })
  it('다른 기록 줄 · 옛 안내 줄 · 메모는 그대로', () => {
    expect(healthNote(row('약 2개 등록 · 6:04', { subject_key: 'line:med_add' }))).toBeNull()
    expect(healthNote(row('recorded_by_guardian'))).toBeNull()
    expect(healthNote(row('물 1잔', { kind: 'memo' }))).toBeNull()
  })
})
