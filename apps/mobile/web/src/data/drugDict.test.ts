import { describe, expect, it } from 'vitest'
import { DrugDict, checkNames, core, key, type DictFile } from './drugDict'
import { parseEnvelope } from './envelope'
import { fromRead } from './medDraft'

// 가상 허가 목록(실제 약 이름 아님)
const FILE: DictFile = {
  v: 1,
  updated_at: '2026-12-06T23:20:00+09:00',
  items: [
    ['1', '가상가나정10밀리그램', '가상가나정10밀리그램', '641600010', 0],
    ['2', '가상가나정20밀리그램', '가상가나정20밀리그램', '641600020', 0],
    ['3', '가상다라캡슐', '가상다라캡슐', null, 0],
    ['4', '한국가상마바사트리메부틴정', '한국가상마바사트리메부틴정', null, 0],
    ['5', '가상옛날정', '가상옛날정', '641600050', 1],
    ['6', '가상아자차서방정', '가상아자차서방정(성분)', '641600060', 0],
  ],
}
const dict = new DrugDict(FILE)

describe('약 이름 사전 맞추기', () => {
  it('이름 키: 띄어쓰기·괄호 빼고 단위 통일', () => {
    expect(key('가상가나정 10 밀리그램 (성분)')).toBe('가상가나정10mg')
    expect(core(key('가상가나정 10mg'))).toBe('가상가나정')
  })

  it('보험 코드가 있으면 코드로(첫 숫자를 영문으로 읽은 것도)', () => {
    expect(dict.match('엉뚱한정', '641600020')).toMatchObject({ itemSeq: '2', how: 'code' })
    expect(dict.match('엉뚱한정', 'D41600020')).toMatchObject({ itemSeq: '2', how: 'code' })
  })

  it('함량까지 같은 이름, 함량 표기가 달라도', () => {
    expect(dict.match('가상가나정 10mg')).toMatchObject({ itemSeq: '1', how: 'exact' })
  })

  it('함량이 여럿인데 OCR에 함량이 없으면 맞추지 않는다(사람이 고름)', () => {
    expect(dict.match('가상가나정')).toBeNull()
    expect(dict.match('가상다라캡슐')).toMatchObject({ itemSeq: '3' })
  })

  it('잘린 이름은 앞부분이 같은 한 약', () => {
    expect(dict.match('한국가상마바사트리메부틴')).toMatchObject({ itemSeq: '4', how: 'prefix' })
  })

  it('한 글자 오인식은 가장 가까운 약(확인 필요 표시)', () => {
    expect(dict.match('가상아자치서방정')).toMatchObject({ itemSeq: '6', how: 'near' })
    expect(dict.match('전혀다른이름정')).toBeNull()
  })

  it('한 글자 오인식은 이름을 바꾸지 않고 혹시 이 약?으로만', () => {
    const e = parseEnvelope([{ text: '가상아자치서방정 1 2 3' }], '2026-12-06')
    const [m] = checkNames(e, dict)
    expect(m).toMatchObject({ name: '가상아자치서방정', needsCheck: true, suggest: '가상아자차서방정(성분)' })
  })

  it('코드로 찾은 약이 읽은 이름과 동떨어지면(코드 오인식) 바꾸지 않는다', () => {
    const e = parseEnvelope([{ text: '641600020 (약) 전혀딴약정 1 1 3' }], '2026-12-06')
    const [m] = checkNames(e, dict)
    expect(m).toMatchObject({ name: '전혀딴약정', needsCheck: true, suggest: '가상가나정20밀리그램' })
  })

  it('봉투 후보에 맞춰 보기: 맞으면 허가 이름, 못 맞추면 확인 필요', () => {
    const e = parseEnvelope(
      ['641600050 (약) 가상옛날 정 [5mg] 1 1 30', '가상다라캡슐 1 2 3', '처음보는정 1 3 5'].map((text) => ({ text })),
      '2026-12-06',
    )
    const out = checkNames(e, dict)
    expect(out.map((m) => [m.name, m.how ?? null, m.needsCheck])).toEqual([
      ['가상옛날정', 'code', true], // 만료·취하 품목은 확인 필요
      ['가상다라캡슐', 'exact', false],
      ['처음보는정', null, true],
    ])
    expect(checkNames(e, null).every((m) => !m.needsCheck)).toBe(true)
  })

  it('교정표: 오인식 교정은 이름을 바꾸지 않고 제안만, 늘 확인 품목은 맞아도 확인 필요', () => {
    const fixed = new DrugDict({
      ...FILE,
      fix: {
        v: 3,
        items: [
          { k: 'misread', t: '가상아자처서방정', s: '6', n: '가상아자차서방정(성분)' },
          { k: 'check', s: '3', n: '가상다라캡슐' },
          { k: 'other' as 'check', s: '1', n: '무시' },
        ],
      },
    })
    expect(fixed.fixVersion).toBe(3)
    const e = parseEnvelope(
      ['가상아자처서방정 1 1 3', '가상다라캡슐 1 2 3'].map((text) => ({ text })),
      '2026-12-06',
    )
    const out = checkNames(e, fixed)
    expect(out.map((m) => [m.name, m.how, m.needsCheck, m.suggest ?? null, m.itemSeq])).toEqual([
      ['가상아자처서방정', 'fix', true, '가상아자차서방정(성분)', '6'],
      ['가상다라캡슐', 'exact', true, '가상다라캡슐', '3'],
    ])
    // 교정표가 없으면 예전과 같다
    expect(checkNames(e, dict)[1].needsCheck).toBe(false)
    expect(dict.fixVersion).toBe(0)
  })
})

describe('ER-16 함량 형제(D-B3-05)', () => {
  const many = new DrugDict({
    v: 1,
    updated_at: '2026-12-17T00:00:00+09:00',
    items: [
      ['1', '가상갑정100마이크로그램', '가상갑정100마이크로그램', null, 0],
      ['2', '가상갑정50마이크로그램', '가상갑정50마이크로그램', null, 0],
      ['3', '가상갑정150마이크로그램', '가상갑정150마이크로그램', null, 0],
      ['4', '가상갑정75마이크로그램', '가상갑정75마이크로그램', '641600075', 0],
    ],
  })

  it('읽은 함량의 이름을 맨 앞에(3개로 잘라도 빠지지 않음)', () => {
    expect(many.siblings('가상갑정75마이크로그램')[0]).toBe('가상갑정75마이크로그램')
    expect(many.siblings('가상갑정 75mcg')).toHaveLength(3)
    expect(many.siblings('가상갑정 75mcg')[0]).toBe('가상갑정75마이크로그램')
  })

  const env = (name: string, code?: string) => ({
    meds: [{ name, amount: 1, unit: '정', times: 1, days: 30, ...(code ? { code } : {}) }],
    received: null,
    days: null,
    timesPerDay: null,
    hospital: null,
    pharmacy: null,
  })
  const base = { startDate: '2026-12-18', firstSlot: 'morning' as const }

  it('보험 코드와 읽은 함량이 맞으면 묻지 않음(명확 · MN31)', () => {
    const e = env('가상갑정 75mcg', '641600075')
    const [c] = checkNames(e, many)
    expect(c).toMatchObject({ name: '가상갑정75마이크로그램', strengthSure: true, needsCheck: false })
    const { draft, clear } = fromRead(e, [c], many, base)
    expect(clear).toBe(true)
    expect(draft.meds[0].nameChoices).toEqual([])
  })

  it('코드 없이 함량 뺀 이름이 맞고 읽은 함량이 사전에 있으면 묻지 않음(희성님 12/19)', () => {
    for (const e of [env('가상갑정 75mcg'), env('가상갑정75마이크로그램')]) {
      const [c] = checkNames(e, many)
      expect(c).toMatchObject({ name: '가상갑정75마이크로그램', strengthSure: true, needsCheck: false })
      const { draft, clear } = fromRead(e, [c], many, base)
      expect(clear).toBe(true)
      expect(draft.meds[0].nameChoices).toEqual([])
    }
  })

  it('코드만 맞고 읽은 함량이 다르거나, 읽은 함량이 사전에 없으면 지금처럼 묻는다', () => {
    for (const e of [env('가상갑정 50mcg', '641600075'), env('가상갑정 60mcg')]) {
      const checked = checkNames(e, many)
      expect(checked[0].strengthSure).toBeUndefined()
      const { clear } = fromRead(e, checked, many, base)
      expect(clear).toBe(false)
    }
  })

  it('알약인데 함량을 못 읽었으면 묻지 않고 이름만, 함량 형제는 고치기 참고 칩으로(희성님 12/19)', () => {
    // 보험 코드가 있으면 그 품목(코드가 함량까지 정함)
    const coded = env('가상갑정', '641600075')
    const a = fromRead(coded, checkNames(coded, many), many, base)
    expect(a.clear).toBe(true)
    expect(a.draft.meds[0].name).toBe('가상갑정75마이크로그램')
    // 코드도 없으면 이름만
    const bare = env('가상갑정')
    const b = fromRead(bare, checkNames(bare, many), many, base)
    expect(b.clear).toBe(true)
    expect(b.draft.meds[0].name).toBe('가상갑정')
    expect(b.draft.meds[0].nameChoices).toEqual(many.siblings('가상갑정'))
  })

  it('함량을 못 읽었으면 사전 순서 그대로', () => {
    expect(many.siblings('가상갑정')).toEqual([
      '가상갑정100마이크로그램',
      '가상갑정50마이크로그램',
      '가상갑정150마이크로그램',
    ])
  })
})
