import { describe, expect, it } from 'vitest'
import { healthLine, healthOfDay, logHealth } from './health'
import { memoryStore } from './store'

describe('몸·물·잠 기록(C5·S4)', () => {
  it('하루 한 줄: 물은 더하고, 몸은 고친다', async () => {
    const now = new Date('2026-12-05T09:00:00')
    const s = memoryStore('me', () => now)
    await logHealth(s, { person: 'me', me: 'me', kind: 'water', value: '2' }, now)
    await logHealth(s, { person: 'me', me: 'me', kind: 'water', value: '1' }, now)
    await logHealth(s, { person: 'me', me: 'me', kind: 'body', value: 'good' }, now)
    await logHealth(s, { person: 'me', me: 'me', kind: 'body', value: 'soso' }, now)
    await logHealth(s, { person: 'me', me: 'me', kind: 'sleep', value: '450' }, now)
    const rows = await s.select('health_log', { person_id: 'me' })
    expect(rows).toHaveLength(3)
    expect(healthOfDay(rows, '2026-12-05')).toEqual(['오늘 몸 · 그저 그래요', '물 3잔', '잠 7시간 30분'])
    expect(rows.every((r) => r.entered_via === 'self')).toBe(true)
  })
  it('IT-R-125E: 23:59에 물 1잔, 00:01에 물 1잔 → 날짜별로 따로 더한다', async () => {
    let now = new Date('2026-12-05T23:59:00')
    const s = memoryStore('me', () => now)
    await logHealth(s, { person: 'me', me: 'me', kind: 'water', value: '1' }, now)
    now = new Date('2026-12-06T00:01:00')
    await logHealth(s, { person: 'me', me: 'me', kind: 'water', value: '1' }, now)
    const rows = await s.select('health_log', { person_id: 'me' })
    expect(healthOfDay(rows, '2026-12-05')).toEqual(['물 1잔'])
    expect(healthOfDay(rows, '2026-12-06')).toEqual(['물 1잔'])
  })
  it('보호자가 적으면 guardian', async () => {
    const now = new Date('2026-12-05T09:00:00')
    const s = memoryStore('mom', () => now)
    await logHealth(s, { person: 'kid', me: 'mom', kind: 'sleep', value: '600' }, now)
    const [r] = await s.select('health_log', { person_id: 'kid' })
    expect(r.entered_via).toBe('guardian')
    expect(healthLine('sleep', '600')).toBe('잠 10시간')
  })
})
