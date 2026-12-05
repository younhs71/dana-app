import { describe, expect, it } from 'vitest'
import { addBack, runBack } from './back'

describe('폰 뒤로 버튼', () => {
  it('높은 수준이 먼저, 같은 수준은 나중 것이 먼저, 아무도 없으면 false', () => {
    const calls: string[] = []
    // React처럼 자식(화면, 1)이 부모(틀, 0)보다 먼저 붙어도 화면이 먼저 받는다
    const screen = addBack(1, () => (calls.push('screen'), true))
    const shell = addBack(0, () => (calls.push('shell'), false))
    expect(runBack()).toBe(true)
    const sheet = addBack(2, () => (calls.push('sheet'), true))
    expect(runBack()).toBe(true)
    sheet()
    screen()
    expect(runBack()).toBe(false)
    expect(calls).toEqual(['screen', 'sheet', 'shell'])
    shell()
    expect(runBack()).toBe(false)
  })
})
