import { findKey } from './conditionFind'
import type { CondItem, ConditionList } from './conditionList'

/**
 * 사람의 병 이름(person.conditions, 암호로 보관하는 글 한 칸). id는 목록에서 고른 병에만 있다.
 * id가 없는 옛 기록은 고치지 않고, 읽을 때 이름으로 잇는다(IT-COM-24).
 */
export type Cond = { name: string; year: number | null; id?: string }

export function parseConds(raw: unknown): Cond[] {
  try {
    const v = JSON.parse(String(raw ?? '[]')) as Cond[]
    return Array.isArray(v) ? v.filter((c) => c && typeof c.name === 'string') : []
  } catch {
    return []
  }
}

/** 목록의 병 item을 이미 적었는지. 합쳐진 병은 남은 번호로 본다 */
export const isSame = (list: ConditionList, c: Cond, item: Pick<CondItem, 'id' | 'name'>) =>
  (c.id !== undefined && (list.merged[c.id] ?? c.id) === item.id) || findKey(c.name) === findKey(item.name)

/** 치료 상황(OP7q)과 직접 적은 병의 큰 묶음(OP7n). 추천에만 쓰고 이 폰에만 둔다 */
export type Stage = 'inpatient' | 'monthly' | 'seldom' | 'done'
export type CondNote = { stage?: Stage; group?: string }
export type CondNotes = Record<string, CondNote>
export const noteKey = (c: Cond) => c.id ?? findKey(c.name)

const KEY = (person: string) => `dana.condNotes.${person}`
export function readNotes(person: string): CondNotes {
  try {
    return (JSON.parse(localStorage.getItem(KEY(person)) ?? '{}') as CondNotes) ?? {}
  } catch {
    return {}
  }
}

/** 지금 적힌 병의 것만 남긴다 — 병을 빼면 답도 지워져, 다시 고르면 다시 묻는다 */
export function saveNotes(person: string, conds: Cond[], notes: CondNotes): void {
  const kept = conds.map(noteKey).filter((k) => notes[k] && Object.keys(notes[k]).length > 0)
  try {
    if (kept.length)
      localStorage.setItem(KEY(person), JSON.stringify(Object.fromEntries(kept.map((k) => [k, notes[k]]))))
    else localStorage.removeItem(KEY(person))
  } catch {
    // 저장 못 하면 추천 차례에만 안 쓰인다
  }
}
