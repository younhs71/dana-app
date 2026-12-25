import { describe, expect, it, vi } from 'vitest'
import { fromRead, pending } from './medDraft'
import { enrichUsage, pickBest, strengths, usageBase, usageSlot, type UsageHit } from './rxUsage'

// 시험 약은 지어낸 이름(A~G약 · 약디정). 실제 영수증 · 처방전 내용은 쓰지 않는다
const env = { meds: [], timesPerDay: 3, days: 7, hospital: null, pharmacy: null, received: null } as never
const base = { startDate: '2026-12-25', firstSlot: 'morning' as const }
const med = (name: string, times: number) =>
  ({ name, amount: 1, unit: '정', times, days: 7, needsCheck: false }) as never
const hit = (seq: string, name: string, ud: string, cancel = '정상'): UsageHit => ({
  ITEM_SEQ: seq,
  ITEM_NAME: name,
  UD_DOC_DATA: ud,
  CANCEL_NAME: cancel,
})
const DB: UsageHit[] = [
  hit('1', '약디정2.5밀리그램', '1일 1회 2.5 mg 아침에 경구투여한다.'),
  hit('2', '약디정5밀리그램', '1일 1회 5 mg 저녁에 경구투여한다.'),
  hit('3', '약디정10밀리그램', '<p>1일 1회 10 mg 취침 전 경구투여한다.</p>'),
  hit('4', 'E약정', '성인 1일 1회 1정 경구투여한다.'),
  hit('5', 'F약정10밀리그램', '1일 1회 취침 전', '취소'),
  hit('6', 'F약정10밀리그램(수출명:에프)', '1일 1회 아침', '정상'),
]
const lookup = (b: string) => Promise.resolve(DB.filter((h) => h.ITEM_NAME.replace(/\s/g, '').startsWith(b)))
const read = (meds: never[]) => fromRead(env, meds, null, base).draft

describe('처방 약 읽기 용법 보강(약품 DB, 12/25)', () => {
  it('용법에 취침 전이 있는 1일 1회 약 → 자기 전 칸, 노랑 확인 그대로', async () => {
    const { draft, results } = await enrichUsage(read([med('약디정 10mg', 1)]), lookup)
    expect(draft.meds[0].lines.map((l) => l.slot)).toEqual(['bedtime'])
    expect(draft.meds[0].slotCheck).toBe(true)
    expect(pending(draft).map((x) => x.text)).toEqual(['약디정 10mg 먹는 때(추정)'])
    expect(Object.values(results)).toEqual(['db'])
  })
  it('용법에 시간이 없는 1일 1회 약 → 아침 그대로, 노랑 확인', async () => {
    const { draft, results } = await enrichUsage(read([med('E약정', 1)]), lookup)
    expect(draft.meds[0].lines.map((l) => l.slot)).toEqual(['morning'])
    expect(draft.meds[0].slotCheck).toBe(true)
    expect(Object.values(results)).toEqual(['db_none'])
  })
  it('같은 이름에 2.5 · 5 · 10mg 품목 → 읽은 함량과 같은 품목(mg ↔ 밀리그램)', async () => {
    const { draft } = await enrichUsage(
      read([med('약디정 2.5mg', 1), med('약디정5㎎', 1), med('약디정 10 mg', 1)]),
      lookup,
    )
    expect(draft.meds.map((m) => m.lines[0].slot)).toEqual(['morning', 'dinner', 'bedtime'])
    expect(pickBest(DB, '약디정 7mg')).toBeNull() // 같은 함량이 없으면 고르지 않음
  })
  it('DB에 없는 약 → 못 찾음, 아침 유지', async () => {
    const { draft, results } = await enrichUsage(read([med('G약정 5mg', 1)]), lookup)
    expect(draft.meds[0].lines.map((l) => l.slot)).toEqual(['morning'])
    expect(Object.values(results)).toEqual(['not_found'])
  })
  it('허가 취소 품목은 고르지 않음', async () => {
    expect(pickBest(DB, 'F약정 10mg')?.ITEM_SEQ).toBe('6')
    const { draft } = await enrichUsage(read([med('F약정 10mg', 1)]), lookup)
    expect(draft.meds[0].lines.map((l) => l.slot)).toEqual(['morning'])
    expect(pickBest([DB[4]], 'F약정 10mg')).toBeNull()
  })
  it('1일 1회 약이 없는 7개 약 처방(3회 · 2회) → 조회하지 않고 결과 그대로', async () => {
    const meds = [
      med('A약정', 3),
      med('B약정', 3),
      med('C약캡슐', 3),
      med('D약정', 2),
      med('E약정', 3),
      med('F약정', 2),
      med('G약정', 3),
    ]
    const d0 = read(meds)
    const spy = vi.fn(lookup)
    const { draft, results } = await enrichUsage(d0, spy)
    expect(spy).not.toHaveBeenCalled()
    expect(draft).toEqual(d0)
    expect(results).toEqual({})
  })
  it('DB 연결 실패 · 시간 초과 → 멈추지 않고 아침 유지(조회 실패)', async () => {
    const fail = await enrichUsage(read([med('약디정 10mg', 1)]), () => Promise.reject(new Error('net')))
    expect(fail.draft.meds[0].lines[0].slot).toBe('morning')
    expect(Object.values(fail.results)).toEqual(['failed'])
    const off = await enrichUsage(read([med('약디정 10mg', 1)]), () => Promise.resolve(null))
    expect(Object.values(off.results)).toEqual(['failed'])
    const slow = await enrichUsage(read([med('약디정 10mg', 1)]), () => new Promise(() => {}), 10)
    expect(Object.values(slow.results)).toEqual(['failed'])
    const none = await enrichUsage(read([med('약디정 10mg', 1)]), undefined)
    expect(none.draft.meds[0].lines[0].slot).toBe('morning')
  })
  it('4회 약은 보강하지 않고 네 칸 + 노랑(12/25)', async () => {
    const spy = vi.fn(lookup)
    const { draft } = await enrichUsage(read([med('약디정 10mg', 4)]), spy)
    expect(spy).not.toHaveBeenCalled()
    expect(draft.meds[0].lines.map((l) => l.slot)).toEqual(['morning', 'lunch', 'dinner', 'bedtime'])
    expect(draft.meds[0].slotCheck).toBe(true)
  })
  it('이름 · 함량 · 용법 글 다루기', () => {
    expect(usageBase('타베온정 10mg')).toBe('타베온정')
    expect(usageBase('약디정2.5밀리그램(성분)')).toBe('약디정')
    expect(strengths('A약정 10밀리그램')).toEqual(['10mg'])
    expect(strengths('A약시럽 1g/5mL')).toEqual(['1g', '5ml'])
    expect(usageSlot('1일 1회 자기 전')).toBe('bedtime')
    expect(usageSlot('1일 2회 아침, 저녁')).toBeNull()
    expect(usageSlot('1일 1회')).toBeNull()
  })
})
