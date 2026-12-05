import { afterEach, describe, expect, it } from 'vitest'
import { now, nowDate, setTestNow } from './clock'

describe('I-002 화면 시계', () => {
  afterEach(() => setTestNow(null))

  it('기본은 기기 시계', () => {
    expect(Math.abs(now() - Date.now())).toBeLessThan(50)
  })

  it('시험 시각으로 옮기면 그 시각부터 흐른다', () => {
    setTestNow('2026-12-06T21:55:00')
    const d = nowDate()
    expect(d.getHours()).toBe(21)
    expect(d.getMinutes()).toBe(55)
  })

  it('되돌리면 기기 시계', () => {
    setTestNow('2030-01-01T00:00:00')
    setTestNow(null)
    expect(Math.abs(now() - Date.now())).toBeLessThan(50)
  })

  it('읽을 수 없는 시각은 거절', () => {
    expect(() => setTestNow('어제')).toThrow()
  })
})
