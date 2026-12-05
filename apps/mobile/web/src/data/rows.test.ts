import { describe, expect, it } from 'vitest'
import { shown } from './rows'

describe('보이기 거르기', () => {
  it('폰 DB의 1/0과 true/false를 같게 본다', () => {
    expect(
      [{ visible: 1 }, { visible: true }, { visible: 0 }, { visible: false }, {}].map((r) => shown(r as never)),
    ).toEqual([true, true, false, false, true])
  })
})
