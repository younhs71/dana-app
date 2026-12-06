import { describe, expect, it } from 'vitest'
import { ro } from './josa'
import { notYet } from './time'
import { bigAmount } from '../screens/AddMed'
import { slotName } from '../screens/Dose'
import { howMuch } from '../screens/Kid'

/** 시험 지시문 v0.4 개선·결함 */
describe('I-018 으로/로', () => {
  it('숫자 시각', () => {
    expect(ro('13:30')).toBe('13:30으로')
    expect(ro('7:00')).toBe('7:00으로')
    expect(ro('7:01')).toBe('7:01로') // 일
    expect(ro('9:05')).toBe('9:05로') // 오
  })
  it('한글', () => {
    expect(ro('서울')).toBe('서울로')
    expect(ro('집')).toBe('집으로')
    expect(ro('학교')).toBe('학교로')
  })
})

describe('I-011 큰 양', () => {
  it('알약 5 넘게, 물약 30mL 넘게', () => {
    expect(bigAmount(5, '정')).toBe(false)
    expect(bigAmount(11, '정')).toBe(true)
    expect(bigAmount(20, 'mL')).toBe(false)
    expect(bigAmount(40, 'mL')).toBe(true)
  })
})

describe('I-016 곳에 맞는 물음', () => {
  it('열·어지러움·피곤함', () => {
    expect(howMuch('열')).toBe('열이 얼마나 나요?')
    expect(howMuch('어지러움')).toBe('얼마나 어지러워요?')
    expect(howMuch('피곤함')).toBe('얼마나 피곤해요?')
    expect(howMuch('머리')).toBe('머리가 얼마나 아파요?')
  })
})

describe('I-022 직접 시각 회차 이름', () => {
  it('때로 부른다', () => {
    expect(slotName({ slot: null, plannedAt: '2026-12-06T13:30' })).toBe('낮 약')
    expect(slotName({ slot: 'morning' })).toBe('아침 약')
    expect(slotName({ slot: null })).toBe('약')
  })
})

describe('D-034 아직 오지 않은 회차', () => {
  const now = new Date('2026-12-06T12:00:00').getTime()
  it('답 없음 · 시각 전이면 아직', () => {
    expect(notYet({ status: null, plannedAt: '2026-12-06T19:00' }, now)).toBe(true)
    expect(notYet({ status: null, plannedAt: '2026-12-06T08:00' }, now)).toBe(false)
  })
  it('미룬 시각이 뒤면 아직, 답했으면 아님', () => {
    expect(
      notYet(
        { status: 'postponed', plannedAt: '2026-12-06T08:00', movedAt: new Date(now + 600_000).toISOString() },
        now,
      ),
    ).toBe(true)
    expect(notYet({ status: 'taken', plannedAt: '2026-12-06T19:00' }, now)).toBe(false)
  })
})
