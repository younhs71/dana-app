import { describe, expect, it } from 'vitest'
import { josa } from './josa'

describe('UT-COM-01 조사', () => {
  it('받침에 따라 고른다', () => {
    expect(josa('하늘', '는')).toBe('하늘은')
    expect(josa('하늘이', '가')).toBe('하늘이가')
    expect(josa('하늘', '와')).toBe('하늘과')
    expect(josa('Janeul', '는')).toBe('Janeul은')
    expect(josa('Dad', '가')).toBe('Dad가') // D-063
    expect(josa('Mom', '가')).toBe('Mom이')
    expect(josa('Kate', '는')).toBe('Kate는')
    expect(josa('엄마', '를')).toBe('엄마를')
    expect(josa('머리', '가')).toBe('머리가')
    expect(josa('목', '는')).toBe('목은')
  })
})
