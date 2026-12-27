import { describe, expect, it, vi } from 'vitest'
import type { Dose, Row } from '../bridge/core'
import { writePastAnswer } from './store'
import { occurrenceId } from './uuid5'

// D-1226-41: 그제 이전 회차는 앱이 못 찾아 말없이 버렸다 → 화면이 직접 적는다
const dose = (date: string): Dose => ({
  id: 'occ1',
  scheduleId: 's1',
  bundleId: 'b1',
  slot: 'morning',
  plannedAt: `${date}T08:00:00`,
  quiet: false,
  status: null,
  movedAt: null,
})
const store = (kind = 'own') => ({
  select: vi.fn(async () => [{ phone_kind: kind }] as unknown as Row[]),
  write: vi.fn(async () => 'occ1'),
})

describe('D-1226-41 지난 회차 적기', () => {
  it('그제 회차의 먹었어요 · 안 먹었어요를 직접 적음', async () => {
    const s = store()
    expect(await writePastAnswer(s, 'taken', { dose: dose('2026-12-25'), me: 'me', takenAt: 'T' }, '2026-12-27')).toBe(
      true,
    )
    expect(s.write).toHaveBeenCalledWith(
      'dose_occurrence',
      expect.objectContaining({ id: 'occ1', local_date: '2026-12-25', status: 'taken', entered_via: 'self' }),
    )
    await writePastAnswer(s, 'not_taken', { dose: dose('2026-12-01'), me: 'me', personId: 'kid' }, '2026-12-27')
    expect(s.write).toHaveBeenLastCalledWith(
      'dose_occurrence',
      expect.objectContaining({ person_id: 'kid', entered_via: 'guardian', status: 'not_taken', taken_at: null }),
    )
  })
  it('어제 · 오늘과 조금 있다가는 앱에 맡김', async () => {
    const s = store()
    expect(await writePastAnswer(s, 'taken', { dose: dose('2026-12-26'), me: 'me' }, '2026-12-27')).toBe(false)
    expect(await writePastAnswer(s, 'later', { dose: dose('2026-12-01'), me: 'me' }, '2026-12-27')).toBe(false)
    expect(s.write).not.toHaveBeenCalled()
  })
  it('자정을 넘겨 잡힌 회차는 일정의 날로(서버가 id를 맞춰 봄)', async () => {
    const s = store()
    const late = { ...dose('2026-12-02'), id: occurrenceId('s1', '2026-12-01') }
    await writePastAnswer(s, 'not_taken', { dose: late, me: 'me' }, '2026-12-27')
    expect(s.write).toHaveBeenCalledWith('dose_occurrence', expect.objectContaining({ local_date: '2026-12-01' }))
  })
})
