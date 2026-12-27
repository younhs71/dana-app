import { describe, expect, it } from 'vitest'
import { parseEnvelope } from './envelope'
import { checkNames, mergeEchoes } from './drugDict'
import { fromRead } from './medDraft'
import { mergeReads } from './photoShots'

// D-1226-43 · 44: 가짜 약봉투 배치(가상 약 이름). 이름 칸이 좁아 긴 이름이 두 줄, 숫자 칸은 그 가운데 높이
const base = { startDate: '2026-12-27', firstSlot: 'morning' as const }
type C = [string, number, number]
const L = (cells: C[]) => cells.map(([text, x, y]) => ({ text, x, y, h: 44, w: text.length * 40 }))
const read = (cells: C[]) => {
  const env = parseEnvelope(L(cells), '2026-12-27')
  const r = mergeReads([{ envelope: env, meds: mergeEchoes(checkNames(env, null)) }])
  return fromRead(r.env, r.meds, null, base).draft.meds.map((m) => [m.name, m.days, m.lines.map((l) => l.amount)])
}
const nums = (y: number, a: string, total: string): C[] => [
  ...(a ? ([[a, 740, y]] as C[]) : []),
  ['3', 880, y],
  ['100', 990, y],
  [total, 1120, y],
]
const envelope = (half: string): C[] => [
  ['약품명', 300, 300],
  ['투약량', 700, 300],
  ['횟수', 860, 300],
  ['일수', 990, 300],
  ['총량', 1120, 300],
  ['가나다라8시간이', 100, 380],
  ...nums(405, '1', '300'),
  ['알서방정650밀리그램', 100, 430],
  ['마바사정', 100, 520],
  ...nums(520, '1', '300'),
  ['마바사정', 100, 620],
  ...nums(620, half, '150'),
]

describe('D-1226-43 같은 약 1정 · 0.5정 두 줄', () => {
  it.each([
    ['0.5를 읽음', '0.5'],
    ['0.5를 못 읽어도 총량으로 채움', ''],
  ])('%s → 두 줄이 모두 남음', (_, half) => {
    expect(read(envelope(half)).slice(1)).toEqual([
      ['마바사정', 100, [1, 1, 1]],
      ['마바사정', 100, [0.5, 0.5, 0.5]],
    ])
  })
  it("'1회' 없이 '0.5정'만 적힌 양도 읽음", () => {
    const rows: C[] = [
      ['마바사정 1정 1일 3회 5일분', 100, 100],
      ['마바사정 0.5정 1일 3회 5일분', 100, 200],
    ]
    expect(read(rows).map((m) => m[2])).toEqual([
      [1, 1, 1],
      [0.5, 0.5, 0.5],
    ])
  })
})

describe('D-1226-44 긴 약 이름', () => {
  it('두 줄로 나뉜 이름을 붙여 읽음', () => {
    expect(read(envelope('0.5'))[0][0]).toBe('가나다라8시간이알서방정 650밀리그램')
  })
  // 재시험(화면 1162): 이름은 붙는데 함량이 따로 찍힌 줄이 빠졌다
  it.each([
    ['이름이 두 줄이고 함량이 셋째 줄', ['가나다라8시간이', '알서방정']],
    ['띄어 읽힌 한 줄 이름 아래 함량', ['가나다라 8시간 이알서방정']],
  ])('%s → 함량까지 붙임', (_, names) => {
    const cells: C[] = [
      ...envelope('0.5').slice(0, 5),
      ...names.map((t, i): C => [t, 100, 430 - 50 * (names.length - 1 - i)]),
      ...nums(430, '1', '300'),
      ['650밀리그램', 100, 480],
    ]
    expect(read(cells)[0][0]).toBe('가나다라8시간이알서방정 650밀리그램')
  })
  // 실기기가 읽은 줄의 모양(12/27, 이름은 가상): 단위의 마지막 글자만 아랫줄로 넘어감
  it("단위가 '밀리그'로 잘려도 함량을 살림", () => {
    const cells: C[] = [
      ...envelope('0.5').slice(0, 5),
      ['가나다라8시간이 알서방정650밀리그', 100, 380],
      ...nums(380, '1', '300'),
      ['램', 105, 436],
    ]
    expect(read(cells).map((m) => m[0])).toEqual(['가나다라8시간이알서방정 650밀리그램'])
  })
  it('함량이 이미 있으면 아랫줄 함량을 더 붙이지 않음', () => {
    const cells: C[] = [
      ...envelope('0.5').slice(0, 5),
      ['마바사정 5mg', 100, 380],
      ...nums(380, '1', '300'),
      ['10mg', 100, 430],
    ]
    expect(read(cells)[0][0]).toBe('마바사정 5mg')
  })
  it('띄어 읽힌 이름을 붙여 읽음', () => {
    expect(read([['가나다라마 이알서방정 1 2 5', 100, 100]])[0][0]).toBe('가나다라마이알서방정')
  })
})
