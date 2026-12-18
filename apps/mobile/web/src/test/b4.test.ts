// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { keepChoice, keepDaysNow, keepSince, roomName, setKeepDays } from '../app/rooms'
import { scenarioButtons } from '../data/scenarioButtons'

/** B4 대화·시나리오: F-02 동작 이름 · 방 이름 규칙 · X16 보관 기간 */
describe('F-02 시나리오 버튼 동작 이름', () => {
  it('서버 객체 배열 그대로', () => {
    const raw = JSON.stringify([
      { label: '지금 적기', action: 'open_night_close' },
      { label: '괜찮아요', action: 'close_no_record' },
    ])
    expect(scenarioButtons('SC07', raw).map((b) => b.action)).toEqual(['open_night_close', 'close_no_record'])
  })
  it('IT-V4-011N 관리자가 글자를 바꿔도 동작은 그대로', () => {
    const b = scenarioButtons('SC07', [{ label: '저녁 마무리 하기', action: 'open_night_close' }])
    expect(b[0]).toEqual({ label: '저녁 마무리 하기', action: 'open_night_close' })
  })
  it('옛 서버 글자 배열도 동작으로 바꿈', () => {
    const b = scenarioButtons('SC07', ['지금 적기', '괜찮아요'])
    expect(b[0].action).toBe('open_night_close')
    expect(b[1].action).toBe('close_no_record')
  })
  it('버튼이 없으면 알았어요 하나', () => {
    expect(scenarioButtons('SC10', [])).toEqual([{ label: '알았어요', action: 'close_no_record' }])
  })
})

describe('C7 방 이름', () => {
  const persons = [
    { id: 'me', display_name: '엄마' },
    { id: 'kid', display_name: '하늘이' },
  ]
  it('내 방 · 보호자 있는 방 · 없는 방', () => {
    expect(roomName({ person: 'me', me: 'me', persons, links: [] })).toBe('나의 약과 몸')
    const links = [{ id: 'l1', person_id: 'kid', guardian_id: 'me', guardian_name: '엄마' }]
    expect(roomName({ person: 'kid', me: 'me', persons, links })).toBe('하늘이 · 엄마 방')
    expect(roomName({ person: 'kid', me: 'x', persons, links: [] })).toBe('하늘이 방')
  })
})

describe('X16 대화 보관 기간', () => {
  beforeEach(() => localStorage.clear())
  it('기본 일주일, 늘리면 바로, 줄이면 다음 날부터', () => {
    expect(keepDaysNow('2026-12-08')).toBe(7)
    setKeepDays(30, '2026-12-08')
    expect(keepDaysNow('2026-12-08')).toBe(30)
    setKeepDays(1, '2026-12-08')
    expect(keepChoice()).toBe(1)
    expect(keepDaysNow('2026-12-08')).toBe(30)
    expect(keepDaysNow('2026-12-09')).toBe(1)
  })
  it('오늘이 1일째', () => {
    expect(keepSince('2026-12-08', 1)).toBe('2026-12-08')
    expect(keepSince('2026-12-08', 7)).toBe('2026-12-02')
  })
})
