import { describe, expect, it } from 'vitest'
import { DrugDict, checkNames, editRatio, mergeEchoes, type Checked, type DictFile } from './drugDict'
import { parseEnvelope, type Envelope } from './envelope'
import { fromRead } from './medDraft'

// 12/19 실기기: 약봉투 오른쪽 영수증 표와 왼쪽 약 설명 칸에 같은 약이 두 번 찍히고, 글자 인식이 두 곳을 조금 다르게 읽음
// (가상 이름. 실기기에서는 ㅇ↔ㅎ · ㄴ↔ㄷ, ㄷ↔ㅌ · ㅔ↔ㅏ 오인식)
const FILE: DictFile = {
  v: 1,
  updated_at: '2026-12-19T00:00:00+09:00',
  items: [
    ['11', '가애니펜정', '가애니펜정', null, 0],
    ['12', '가슈다페드정', '가슈다페드정', null, 0],
    ['13', '한국가상마바사트리메부틴정', '한국가상마바사트리메부틴정', null, 0],
    ['14', '가모틴정', '가모틴정', null, 0],
    ['15', '가모핀정', '가모핀정', null, 0],
  ],
}
const dict = new DrugDict(FILE)
const med = (name: string, times: number | null, days: number | null, amount = 1) => ({
  name,
  amount,
  unit: '정',
  times,
  days,
})
const env = (meds: ReturnType<typeof med>[]): Envelope => ({
  meds,
  received: '2026-12-19',
  days: 4,
  timesPerDay: 3,
  hospital: null,
  pharmacy: null,
})
const names = (ms: Checked[]) => ms.map((m) => [m.name, m.amount, m.times, m.days, m.needsCheck])

describe('같은 약 두 번 읽기 합치기(12/19 실기기 약봉투)', () => {
  it('헷갈리는 자모 짝은 반만 다르게 센다', () => {
    expect(editRatio('해디펜정', '애니펜정')).toBeGreaterThanOrEqual(0.85)
    expect(editRatio('슈타파드정', '슈다페드정')).toBeGreaterThanOrEqual(0.85)
    // 헷갈리지 않는 자모는 그대로
    expect(editRatio('리피토정', '리피딜정')).toBeLessThan(0.8)
  })

  it('설명 칸에서 다르게 읽은 이름은 표의 약에 합쳐 [다음]이 막히지 않는다', () => {
    const e = env([
      med('가애니펜정', 3, 4),
      med('가슈다페드정', 3, 4, 0.5),
      med('한국가상마바사트리메부틴정', 3, 4),
      med('가해디펜정', null, null),
      med('가슈타파드정', null, null),
      med('한국가상마바사트리메부', null, null),
    ])
    const ms = mergeEchoes(checkNames(e, dict))
    expect(names(ms)).toEqual([
      ['가애니펜정', 1, 3, 4, false],
      ['가슈다페드정', 0.5, 3, 4, false],
      ['한국가상마바사트리메부틴정', 1, 3, 4, false],
    ])
    expect(fromRead(e, ms, dict, { start: '2026-12-19' } as never).clear).toBe(true)
  })

  it('표 쪽을 잘못 읽고 설명 칸이 맞으면 사전에서 확실한 이름으로', () => {
    const ms = mergeEchoes(checkNames(env([med('가해디펜정', 3, 4), med('가애니펜정', null, null)]), dict))
    expect(names(ms)).toEqual([['가애니펜정', 1, 3, 4, false]])
    expect(ms[0].itemSeq).toBe('11')
  })

  it('사전에서 둘 다 확실한 다른 약은 합치지 않는다', () => {
    const ms = mergeEchoes(checkNames(env([med('가모틴정', 3, 4), med('가모핀정', null, null)]), dict))
    expect(ms.map((m) => m.name)).toEqual(['가모틴정', '가모핀정'])
  })

  it('둘 다 횟수·일수가 있으면(같은 약 여러 줄) 여기서 합치지 않는다', () => {
    const ms = mergeEchoes(checkNames(env([med('가애니펜정', 3, 4), med('가해디펜정', 1, 7)]), dict))
    expect(ms).toHaveLength(2)
  })

  it('가까운 약이 둘이면 어느 쪽인지 몰라 합치지 않는다', () => {
    const ms = mergeEchoes(
      checkNames(env([med('나가다라정', 3, 4), med('나가다사정', 3, 4), med('나가다카정', null, null)]), null),
    )
    expect(ms).toHaveLength(3)
  })

  it('이름이 동떨어진 약은 그대로(설명 칸에만 있는 약)', () => {
    const ms = mergeEchoes(checkNames(env([med('가애니펜정', 3, 4), med('가모틴정', null, null)]), dict))
    expect(ms).toHaveLength(2)
  })
})

// 12/19 실기기 약봉투(4일분) 배치를 본뜬 손 줄: 위 영수증 표(약 이름 · 투약량 · 횟수 · 일수) + 아래 약 설명 칸 제목.
// 실제 폰 줄 파일이 아니고 사진의 배치·화면에 나온 오인식만 옮긴 것(가상 이름)
describe('약봉투 표 + 설명 칸 배치(12/19 실기기 약봉투)', () => {
  const L = (text: string, x: number, y: number, w = text.length * 22) => ({ text, x, y, w, h: 24 })
  const table: [string, string][] = [
    ['가애니펜정', '1'],
    ['가슈다페드정', '0.5'],
    ['한국가상마바사트리메부틴', '1'],
  ]
  const lines = [
    L('투약량', 420, 100),
    L('횟수', 520, 100),
    L('일수', 600, 100),
    ...table.flatMap(([n, a], i) => [
      L(n, 40, 140 + i * 40),
      L(a, 440, 140 + i * 40),
      L('3', 530, 140 + i * 40),
      L('4', 610, 140 + i * 40),
    ]),
    // 설명 칸 제목(값 없음, 글자를 조금 다르게 읽음)
    L('가해디펜정', 40, 600),
    L('흰색 정제', 40, 640),
    L('가슈타파드정', 400, 600),
    L('흰색 원형 정제', 400, 640),
    L('한국가상마바사트리메부틴정', 40, 900),
    L('1일 3회 4일분', 40, 1200),
  ]

  it('표의 약 3개만 남고 모두 아는 약([다음] 켜짐)', () => {
    const e = parseEnvelope(lines, '2026-12-19')
    const ms = mergeEchoes(checkNames(e, dict))
    expect(ms.map((m) => [m.name, m.amount, m.times, m.days])).toEqual([
      ['가애니펜정', 1, 3, 4],
      ['가슈다페드정', 0.5, 3, 4],
      ['한국가상마바사트리메부틴정', 1, 3, 4],
    ])
    expect(fromRead(e, ms, dict, { start: '2026-12-19' } as never).clear).toBe(true)
  })
})

describe('사전에 없는 약이 두 곳에서 똑같이 읽힘(12/19 희성님)', () => {
  const L = (text: string, x: number, y: number, w = text.length * 22) => ({ text, x, y, w, h: 24 })
  const head = [L('투약량', 420, 100), L('횟수', 520, 100), L('일수', 600, 100)]
  const row = (n: string, y: number) => [L(n, 40, y), L('1', 440, y), L('3', 530, y), L('4', 610, y)]

  it('표와 설명 칸 이름이 글자까지 같고 횟수를 읽었으면 확인 없이(✓)', () => {
    const e = parseEnvelope([...head, ...row('가상없는약정', 140), L('가상없는약정', 40, 600)], '2026-12-19')
    const ms = mergeEchoes(checkNames(e, dict))
    expect(names(ms)).toEqual([['가상없는약정', 1, 3, 4, false]])
    expect(fromRead(e, ms, dict, { start: '2026-12-19' } as never).clear).toBe(true)
  })

  it('한 곳에만 나오면 지금처럼 확인', () => {
    const e = parseEnvelope([...head, ...row('가상없는약정', 140)], '2026-12-19')
    expect(checkNames(e, dict)[0].needsCheck).toBe(true)
  })

  it('두 곳 글자가 조금 다르면(오인식 가능) 확인', () => {
    const e = parseEnvelope([...head, ...row('가상없는약정', 140), L('가상엾는약정', 40, 600)], '2026-12-19')
    expect(mergeEchoes(checkNames(e, dict))[0].needsCheck).toBe(true)
  })

  it('사전에 함량이 여럿인데 함량을 못 읽은 알약은 묻지 않음(희성님 12/19), 시럽은 물음', () => {
    const d2 = new DrugDict({
      ...FILE,
      items: [
        ...FILE.items,
        ['21', '가상함량정100mg', '가상함량정100밀리그램', null, 0],
        ['22', '가상함량정200mg', '가상함량정200밀리그램', null, 0],
      ],
    })
    const e = parseEnvelope([...head, ...row('가상함량정', 140), L('가상함량정', 40, 600)], '2026-12-19')
    const r = fromRead(e, mergeEchoes(checkNames(e, d2)), d2, { start: '2026-12-19' } as never)
    expect(r.clear).toBe(true)
    expect(r.draft.meds[0].name).toBe('가상함량정')
    const syrup = { ...e, meds: e.meds.map((m) => ({ ...m, unit: 'mL' })) }
    expect(fromRead(syrup, mergeEchoes(checkNames(syrup, d2)), d2, { start: '2026-12-19' } as never).clear).toBe(false)
  })
})

describe('설명 칸 이름에 근처 용법 줄 값이 붙어도 합침 · 모든 약 아침 · 점심 · 저녁(12/19 18:30 재시험)', () => {
  const L = (text: string, x: number, y: number, w = text.length * 22) => ({ text, x, y, w, h: 24 })
  // 함량이 여럿인 알약(가애니펜정) · 사전에 없는 약(한국가상없는정) · 확실한 약(가슈다페드정)
  const d3 = new DrugDict({
    ...FILE,
    items: [
      ['31', '가애니펜정300mg', '가애니펜정300밀리그램', null, 0],
      ['32', '가애니펜정150mg', '가애니펜정150밀리그램', null, 0],
      ['12', '가슈다페드정', '가슈다페드정', null, 0],
    ],
  })
  const lines = [
    L('투약량', 420, 100),
    L('횟수', 520, 100),
    L('일수', 600, 100),
    ...(
      [
        ['한국가상없는정', '1'],
        ['가애니펜정', '1'],
        ['가슈다페드정', '0.5'],
      ] as const
    ).flatMap(([n, a], i) => [
      L(n, 40, 140 + i * 40),
      L(a, 440, 140 + i * 40),
      L('3', 530, 140 + i * 40),
      L('4', 610, 140 + i * 40),
    ]),
    L('한국가상없는정', 40, 600),
    L('가해디펜정', 40, 700),
    L('1일 3회 4일분', 40, 760),
  ]

  it('약 3개 모두 아침 · 점심 · 저녁, [다음] 켜짐', () => {
    const e = parseEnvelope(lines, '2026-12-19')
    const r = fromRead(e, mergeEchoes(checkNames(e, d3)), d3, { start: '2026-12-19' } as never)
    expect(r.draft.meds.map((m) => [m.name, m.unknown, m.lines.map((l) => l.slot).join(',')])).toEqual([
      ['한국가상없는정', false, 'morning,lunch,dinner'],
      ['가애니펜정', false, 'morning,lunch,dinner'],
      ['가슈다페드정', false, 'morning,lunch,dinner'],
    ])
    expect(r.clear).toBe(true)
  })
})
