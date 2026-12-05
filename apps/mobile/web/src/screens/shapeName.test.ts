import { describe, expect, it } from 'vitest'
import { shapeName } from './AddMed'

describe('모양으로 적기(MD1b)', () => {
  it('색·모양·새긴 글자로 이름', () => {
    expect(shapeName('하얀', '둥근', '')).toBe('하얀 둥근 약')
    expect(shapeName('노란', '캡슐', ' AB ')).toBe('노란 캡슐 약(AB)')
    expect(shapeName('분홍', '물약', '')).toBe('분홍 물약')
  })
})
