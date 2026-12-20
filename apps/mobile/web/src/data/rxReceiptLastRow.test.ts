import { describe, expect, it } from 'vitest'
import { parseEnvelope, type OcrLine } from './envelope'
import { checkNames, mergeEchoes } from './drugDict'
import fx from './__fixtures__/rx_receipt_side_795.json'

// D-1221-03: 영수증 표 약봉투(7개)에서 표 마지막 줄 약(이름 칸에서 끝이 잘린 줄 '…: 1 3 3')이 말없이 빠졌다.
// 실기기(0.1.813 · b588eaa) 줄 파일은 없어 같은 약봉투의 795판 줄(rx_receipt_side_795.json)로 폰이 다르게 읽은 모양을 만든다.
// 잘린 표 줄 값은 복약안내 칸에서 '그 이름으로 시작하는 약'을 찾아야만 쓰였고, 못 찾으면(안내 칸 이름을 못 읽음 ·
// 한 글자 다름 · 줄 앞 '|') 그 줄이 통째로 버려졌다.
const L = fx.lines as (OcrLine & { p?: number })[]
const read = (ls: OcrLine[]) => mergeEchoes(checkNames(parseEnvelope(ls, '2026-02-10'), null))
const last = (ls: OcrLine[]) => read(ls).filter((m) => m.name.startsWith('가상'))
const DESC = '하하정'

describe('영수증 표 마지막 줄 약이 빠지지 않는다(D-1221-03)', () => {
  it('795판 줄 그대로: 일곱 약', () => {
    expect(read(L)).toHaveLength(7)
  })

  it('두 번째 읽기만 있을 때(줄 앞 표 칸 "|" · 이름 가운데 빈칸 · "1 33"): 일곱 약, 값 1 · 3 · 3', () => {
    const m = read(L.filter((l) => l.p !== 1))
    expect(m).toHaveLength(7)
    expect(last(L.filter((l) => l.p !== 1)).map((x) => [x.amount, x.times, x.days])).toEqual([[1, 3, 3]])
  })

  it('복약안내 칸 이름을 못 읽으면: 잘린 표 이름으로 남고 이름 확인(노랑)', () => {
    const ls = L.filter((l) => !l.text.includes(DESC))
    const m = read(ls)
    expect(m).toHaveLength(7)
    const x = last(ls)[0]
    expect([x.name, x.times, x.days, x.cut]).toEqual(['가상나라다마바사아자하하', 3, 3, true])
  })

  it('안내 칸 이름이 한 글자 다르게 읽혀도 한 약으로 합쳐 값이 붙는다', () => {
    const ls = L.map((l) => (l.text.includes(DESC) ? { ...l, text: l.text.replace(DESC, '허하정') } : l))
    expect(read(ls)).toHaveLength(7)
    expect(last(ls).map((x) => [x.times, x.days])).toEqual([[3, 3]])
  })

  it('표 이름이 한 글자 다르게 읽혀도 한 약으로 합쳐 값이 붙는다', () => {
    const ls = L.map((l) => (l.text.includes('하하:') ? { ...l, text: l.text.replace('하하', '하허') } : l))
    expect(read(ls)).toHaveLength(7)
    expect(last(ls).map((x) => [x.times, x.days])).toEqual([[3, 3]])
  })
})
