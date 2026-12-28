import { describe, expect, it } from 'vitest'
import { sightOf } from './shotCheck'

const W = 40
const frame = (at: (x: number, y: number) => number) =>
  Array.from({ length: W * W }, (_, i) => {
    const v = at(i % W, Math.floor(i / W))
    return [v, v, v, 255]
  }).flat()

describe('D-1226-93: 카메라에 보이는 것으로 말한다', () => {
  it('검은 화면은 어둡다고 한다', () =>
    expect(
      sightOf(
        frame(() => 0),
        W,
      ),
    ).toBe('dark'))
  it('밝은 종이에 또렷한 글자 줄이 있으면 잘 보인다', () =>
    expect(
      sightOf(
        frame((x, y) => (y % 8 < 3 && x % 5 < 2 ? 40 : 220)),
        W,
      ),
    ).toBe('clear'))
  it('빈 벽이나 흐린 화면에는 아무 말도 하지 않는다', () => {
    expect(
      sightOf(
        frame(() => 200),
        W,
      ),
    ).toBeNull()
    expect(
      sightOf(
        frame((x) => 180 + 10 * Math.sin(x)),
        W,
      ),
    ).toBeNull()
  })
})
