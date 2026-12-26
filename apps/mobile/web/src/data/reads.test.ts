import { describe, expect, it } from 'vitest'
import { countUnread, oneAlertEach } from './reads'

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

describe('D-1226-15 보호자가 여럿이어도 같은 알림은 한 줄', () => {
  const m = (id: string, key: string | null) => ({
    id,
    person_id: 'kid',
    sender_id: null,
    subject_key: key,
    created_at: '2026-12-26T10:00:00Z',
  })
  const msgs = [
    m('1', 'alert:risk:r1:dad'),
    m('2', 'alert:risk:r1:mom'),
    m('3', null),
    m('4', 'alert:risk:r2:mom'),
    m('5', 'alert:end_soon:b:2026-12-29:3:dad'),
    m('6', 'alert:end_soon:b:2026-12-29:3:mom'),
    m('7', 'news:taken:o1'),
  ]
  const ids = (me: string | null) => oneAlertEach(msgs, me).map((x) => x.id)
  it('엄마 폰 · 아빠 폰은 자기 줄, 알림을 끈 할머니 · 환자 본인은 하나씩', () => {
    expect(ids('mom')).toEqual(['2', '3', '4', '6', '7'])
    expect(ids('dad')).toEqual(['1', '3', '4', '5', '7'])
    expect(ids('gran')).toEqual(['1', '3', '4', '5', '7'])
    expect(ids('kid')).toEqual(['1', '3', '4', '5', '7'])
  })
  it('보호자 한 명이면 그대로 · 안 읽은 수도 한 번만', () => {
    const one = [m('1', 'alert:risk:r1:mom'), m('2', 'alert:no_record:o1:mom')]
    expect(oneAlertEach(one, 'mom')).toEqual(one)
    expect(countUnread(msgs, 0, 'mom')).toBe(5)
  })
})
