import { describe, expect, it } from 'vitest'
import { telHref, telOnly, telShow } from './tel'

describe('UT-COM-12 전화번호', () => {
  it('숫자만 남기고 길이를 본다', () => {
    expect(telOnly('010-1234-5678')).toBe('01012345678')
    expect(telOnly('12')).toBe('')
    expect(telHref(null)).toBeNull()
  })
  it('보기용으로 나눈다', () => {
    expect(telShow('01012345678')).toBe('010-1234-5678')
    expect(telShow('0212345678')).toBe('02-1234-5678')
  })
})
