import { describe, expect, it } from 'vitest'
import { addBack, resetBackClock, runBack } from './back'

describe('UT-COM-09 폰 뒤로 버튼', () => {
  it('높은 수준이 먼저, 같은 수준은 나중 것이 먼저, 아무도 없으면 false', () => {
    const calls: string[] = []
    let t = 1_000_000
    const press = () => runBack((t += 1000))
    // React처럼 자식(화면, 1)이 부모(틀, 0)보다 먼저 붙어도 화면이 먼저 받는다
    const screen = addBack(1, () => (calls.push('screen'), true))
    const shell = addBack(0, () => (calls.push('shell'), false))
    expect(press()).toBe(true)
    const sheet = addBack(2, () => (calls.push('sheet'), true))
    expect(press()).toBe(true)
    sheet()
    screen()
    expect(press()).toBe(false)
    expect(calls).toEqual(['screen', 'sheet', 'shell'])
    shell()
    expect(press()).toBe(false)
  })

  it('짧은 사이 두 번 누르면 한 번만(BACK-08)', () => {
    resetBackClock()
    const calls: string[] = []
    const off = addBack(1, () => (calls.push('screen'), true))
    expect(runBack(5_000_000)).toBe(true)
    expect(runBack(5_000_100)).toBe(true)
    expect(runBack(5_000_500)).toBe(true)
    expect(calls).toEqual(['screen', 'screen'])
    off()
  })
})
