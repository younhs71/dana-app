import { describe, expect, it } from 'vitest'
import { parseEnvelope, type OcrLine } from './envelope'
import { checkNames, mergeEchoes } from './drugDict'
import { fromRead } from './medDraft'
import { mergeReads } from './photoShots'
import fx from './__fixtures__/rx_same_drug_lines_828.json'

// D-828-01·02: 실기기(화면 판 828)가 처방전에서 준 글자 줄(약 이름 · 보험 코드는 가상, 개인정보 칸은 뺌)
const lines = fx.lines as OcrLine[]
const env = parseEnvelope(lines, '2026-12-20')
const meds = mergeEchoes(checkNames(env, null))
const base = { startDate: '2026-12-20', firstSlot: 'morning' as const }

describe('처방전 표 아래 조제 내역 칸은 약이 아니다(D-828-01)', () => {
  it('여덟 줄 모두 표 값 그대로, 조제 약사 성명 줄(약-4정)은 없음', () => {
    expect(env.meds.map((m) => [m.name, m.amount, m.times, m.days, m.code])).toEqual([
      ['가상가나정 75mcg', 1, 1, 206, '900000001'],
      ['가상다라정 10mg', 1, 1, 206, '900000002'],
      ['가상마바정 0.1mg', 0.5, 1, 206, '900000003'],
      ['가상사아D정', 1, 1, 206, '900000004'],
      // 코드 앞에 '-'가 붙어 읽혀도 보험 코드
      ['가상자차정 5mg', 0.5, 2, 206, '900000005'],
      ['가상마나바정 0.1mg', 0.5, 1, 30, '900000003'],
      ['가상마바정 0.1mg', 0.5, 2, 206, '900000003'],
      ['가상카타파정 1mg', 1, 1, 140, '900000006'],
    ])
  })
  it('표 머리말의 "투약일수 1일"을 사진 전체 며칠분으로 읽지 않음', () => {
    expect(env.days).toBe(206)
  })
  it("'정심'(점심 오인식)도 점심 칸", () => {
    expect(env.meds[6].when?.slots).toEqual(['lunch', 'dinner'])
  })
})

describe('같은 약 세 줄이 사진 합치기에서 사라지지 않는다(D-828-02)', () => {
  // 사전에서 보험 코드로 찾으면 세 줄 모두 같은 품목(itemSeq)이 된다
  const withSeq = meds.map((m) => (m.code === '900000003' ? { ...m, name: '가상마바정 0.1mg', itemSeq: 'S3' } : m))

  it('한 장 안의 같은 품목 여러 줄은 그대로 둔다', () => {
    const all = mergeReads([{ envelope: env, meds: withSeq }]).meds
    expect(all.filter((m) => m.itemSeq === 'S3')).toHaveLength(3)
  })

  it('약 하나 + 복용 줄 셋(자기 전 · 점심 · 저녁), 필요할 때 줄은 따로', () => {
    const all = mergeReads([{ envelope: env, meds: withSeq }])
    const { draft, clear } = fromRead(all.env, all.meds, null, base)
    const same = draft.meds.filter((m) => m.name === '가상마바정 0.1mg')
    expect(same).toHaveLength(2)
    const daily = same.find((m) => !m.prn)!
    expect(daily.lines.map((l) => [l.slot, l.amount])).toEqual([
      ['lunch', 0.5],
      ['dinner', 0.5],
      ['bedtime', 0.5],
    ])
    expect(daily.days).toBe(206)
    expect(same.find((m) => m.prn)).toBeTruthy()
    expect(draft.meds).toHaveLength(7)
    expect(clear).toBe(true)
  })

  it('두 장에 같은 약이 다시 나오면 처음 사진 것만(BR-02)', () => {
    const all = mergeReads([
      { envelope: env, meds: withSeq },
      { envelope: env, meds: withSeq },
    ]).meds
    expect(all).toHaveLength(withSeq.length)
  })
})
