import { describe, expect, it } from 'vitest'
import { parseEnvelope, type OcrLine } from './envelope'
import fx from './__fixtures__/rx_01_01_s22_664.json'

// D-617-11 4차: S22 실기기(화면 판 664)가 합성 처방전 RX_01_01(가상 데이터)에서 실제로 준 글자 줄 그대로
const lines = fx.lines as OcrLine[]
const meds = (ls: OcrLine[]) => parseEnvelope(ls, '2026-11-01').meds.map((m) => [m.name, m.amount, m.times, m.days])

describe('처방전 며칠분이 옆 약 값으로 밀리지 않는다(D-617-11, 실기기 줄)', () => {
  it('원본이 머리말과 첫 줄 숫자를 세로 한 조각(일 3)으로 읽어도 첫 약은 3일', () => {
    expect(meds(lines)).toEqual([
      ['가상가나정 5mg', 0.5, 2, 3],
      ['가상다라캡슐 10mg', 1, 3, 5],
      ['가상마바사정 25mg', 2, 1, 7],
    ])
  })

  it('첫 약 며칠분을 끝내 못 읽으면 옆 약 값(5일)을 넣지 않고 비운다', () => {
    // 다시 읽은 '3'까지 없는 경우: 며칠분 5 · 7이 하나씩이라 사진 전체 값을 정하지 않는다
    const noThree = lines.filter((l) => !(l.text === '3' && l.x === 828 && l.y === 438))
    const env = parseEnvelope(noThree, '2026-11-01')
    expect(env.meds[0].days).toBeNull()
    expect(env.days).toBeNull()
  })
})
