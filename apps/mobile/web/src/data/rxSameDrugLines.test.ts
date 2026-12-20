import { describe, expect, it } from 'vitest'
import { parseEnvelope, type OcrLine } from './envelope'
import { checkNames, mergeEchoes } from './drugDict'
import { fromRead, pending } from './medDraft'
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

describe("용법 칸 날짜 범위 '1-23일' = 매달 1~23일만 + 노랑 확인(D-828-04, 희성님 12/20)", () => {
  it('약 줄 아래 따로 찍힌 범위 줄은 위 약(가상카타파)의 먹는 날', () => {
    expect(env.meds[7].monthDays).toEqual({ from: 1, to: 23 })
    expect(env.meds.slice(0, 7).every((m) => !m.monthDays)).toBe(true)
  })
  it('약 등록 초안은 매달 1~23일만, 확인할 것에 올라감', () => {
    const { draft } = fromRead(env, meds, null, base)
    const m = draft.meds.find((x) => x.name.startsWith('가상카타파'))!
    expect(m.repeat).toEqual({ kind: 'month_days', from: 1, to: 23 })
    expect(m.rangeCheck).toBe(true)
    expect(pending(draft).map((x) => x.text)).toContain('가상카타파정 1mg 먹는 날(매달 1~23일만)')
  })
  it("'1일 1회' · '5일분' · '3-5일분'은 범위가 아님", () => {
    const one = (t: string) => parseEnvelope([{ text: t }], '2026-12-20').meds[0]?.monthDays
    expect(one('가나정 1 1 30 1일 1회 아침')).toBeUndefined()
    expect(one('가나정 1 3 5 3-5일분')).toBeUndefined()
    expect(one('가나정 1 1 30 매월 1~21일')).toEqual({ from: 1, to: 21 })
  })
})
