import { describe, expect, it } from 'vitest'
import { countUnread } from './reads'

describe('안 읽은 수', () => {
  it('내가 본 뒤 남이 보낸 말만 센다', () => {
    const msgs = [
      { id: 'a', sender_id: null, created_at: '2026-12-05T10:00:00Z' },
      { id: 'b', sender_id: 'me', created_at: '2026-12-05T11:00:00Z' },
      { id: 'c', sender_id: 'mom', created_at: '2026-12-05T12:00:00Z' },
    ]
    expect(countUnread(msgs, Date.parse('2026-12-05T10:30:00Z'), 'me')).toBe(1)
    expect(countUnread(msgs, 0, 'me')).toBe(2)
  })
  it('D-1226-11: 가족에게 간 내 위험 소식은 내 방에서 세지 않고 가족 방에서는 센다', () => {
    const msgs = [
      {
        id: 'a',
        person_id: 'me',
        sender_id: null,
        subject_key: 'alert:risk:r:mom',
        created_at: '2026-12-26T10:00:00Z',
      },
    ]
    expect(countUnread(msgs, 0, 'me')).toBe(0)
    expect(countUnread(msgs, 0, 'mom')).toBe(1)
  })
})
