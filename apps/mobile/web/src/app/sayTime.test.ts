import { describe, expect, it } from 'vitest'
import { sayTime } from './time'

describe('UT-COM-02 사람이 읽는 시각', () => {
  it('자정 넘어도 알아보게', () => {
    expect(sayTime('00:02')).toBe('밤 12:02')
    expect(sayTime('13:30')).toBe('오후 1:30')
    expect(sayTime('08:05')).toBe('오전 8:05')
  })
})
