import { describe, expect, it } from 'vitest'
import { parseEnvelope, type OcrLine } from './envelope'
import { fromRead, pending } from './medDraft'
import fx from './__fixtures__/rx_receipt_side_ios.json'

// D-0102-03: 아이폰이 영수증 표의 숫자 한 자를 빠뜨려 1회 양이 틀리고 며칠분이 비었다
const TODAY = '2026-02-10'
const L = (...t: string[]): OcrLine[] => t.map((text) => ({ text }))
const meds = (ls: OcrLine[]) =>
  Object.fromEntries(
    parseEnvelope(ls, TODAY).meds.map((m) => [
      m.name.slice(0, 4),
      [m.amount, m.times, m.days, ...(m.amountUnsure ? ['추정'] : [])],
    ]),
  )
const all = {
  가나다정: [1, 3, 3],
  라마바정: [1, 3, 3],
  사아자정: [1, 2, 3],
  차카타정: [0.5, 3, 3],
  파하가캡: [1, 3, 3],
  나다라마: [0, 3, 3],
  가상나라: [1, 3, 3],
}

describe('아이폰이 읽은 영수증 표(D-0102-03)', () => {
  it('일곱 약 모두 표의 양 · 횟수 · 일수 그대로', () => {
    expect(meds(fx.side)).toEqual(all)
  })

  it("양만 못 읽은 줄은 횟수 · 일수를 제 칸에 두고 양은 '추정'", () => {
    expect(meds(fx.far)).toEqual({ ...all, 차카타정: [1, 3, 3, '추정'] })
  })

  it("숫자가 모자라 어느 칸인지 모르면 말없이 넣지 않고 '추정'으로 묻는다", () => {
    expect(meds(L('파하가캡슐 3 3')).파하가캡).toEqual([3, 3, null, '추정'])
    expect(meds(L('파하가캡슐')).파하가캡.at(-1)).toBe('추정')
    // 다 읽었거나 반 알이면 묻지 않는다. 양이 원래 안 적힌 약봉투도 예전 그대로
    expect(meds(L('파하가캡슐 1 3 3')).파하가캡).toEqual([1, 3, 3])
    expect(meds(L('차카타정 0.5')).차카타정).toEqual([0.5, null, null])
    expect(meds(L('가나다정 1일 3회 5일분')).가나다정).toEqual([1, 3, 5])
  })

  it('안내 칸에서 이름만 먼저 읽고 표에서 양을 읽으면 표의 양으로, 추정도 지운다', () => {
    expect(meds(L('차카타정', '가나다정 1 3 3', '차카타정 0.5 3 3')).차카타정).toEqual([0.5, 3, 3])
  })

  it("추정인 양은 확인할 것에 '1회 양(추정)'으로 나온다", () => {
    const env = parseEnvelope(L('파하가캡슐 3 3'), TODAY)
    const read = env.meds.map((m) => ({ ...m, needsCheck: false }))
    const { draft } = fromRead(env, read, null, { startDate: TODAY, firstSlot: 'morning' })
    expect(pending(draft).map((p) => p.text)).toContain('파하가캡슐 1회 양(추정)')
  })
})
