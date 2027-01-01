import { sameCondition } from '../conditionFind'
import { type Band, type ConditionList } from '../conditionList'
import { noteKey, type Cond, type CondNotes, type Stage } from '../personConditions'
import type { CmGroup, GroupList } from './groups'

/**
 * 내 병과 모임 견주기(APP-CMN-COM-9, 명세 v4.109 '추천 모임의 차례'). 모두 이 폰 안에서만 한다.
 * 점수를 매기지 않고 앞 기준에서 갈리면 뒤는 보지 않는다.
 */
export type MyConds = { list: ConditionList; band: Band; conds: Cond[]; notes: CondNotes }
export type Linked = { group: CmGroup; why: string; care: 0 | 1; grade: number }

/** 모임 범위는 치료 중 · 마침 둘만 가른다. 전에 저장된 답(treating · watching)도 치료 중으로 읽는다 */
const careOf = (stage: Stage) => (stage === 'done' ? 'after' : 'active')

/** 이 모임과 이어진 내 병 하나. 직접 적은 병은 고른 큰 묶음(OP7n)으로 잇는다 */
function link(group: CmGroup, mine: MyConds): Linked | null {
  const scope = new Map(group.conditions.map((c) => [c.condition_id, c.care]))
  let best: Linked | null = null
  for (const c of mine.conds) {
    const note = mine.notes[noteKey(c)] ?? {}
    // 번호 없는 옛 기록은 이름이 목록과 똑같이 맞을 때만 잇는다(IT-COM-24)
    const known = c.id || sameCondition(mine.list, c.name)?.id
    const id = known && (mine.list.merged[known] ?? known)
    const inGroup = !id && note.group ? mine.list.groups.find((g) => g.id === note.group) : undefined
    const hit = id ? scope.has(id) : (inGroup?.conditions.some((x) => scope.has(x)) ?? false)
    if (!hit) continue
    const care = id ? scope.get(id) : 'any'
    const fits = Boolean(note.stage && care !== 'any' && care === careOf(note.stage))
    // 다른 때를 위한 모임(치료 중 · 마침)은 뒤로만 보내고 숨기지 않는다
    const at: Linked = {
      group,
      why: id ? `${c.name}${objectOf(c.name)} 골라서 보여 드려요` : `${c.name}${withOf(c.name)} 가까운 묶음이에요`,
      care: fits ? 0 : 1,
      grade: mine.list.conditions.find((x) => x.id === id)?.grade ?? 9,
    }
    if (!best || at.care < best.care || (at.care === best.care && at.grade < best.grade)) best = at
  }
  return best
}

/** 받침이 있으면 true. 한글이 아니면(']'로 끝나는 이름 등) 마지막 한글 · 숫자로 본다 */
function closed(word: string): boolean {
  const c = [...word].reverse().find((x) => /[가-힣0-9]/.test(x))
  if (!c) return false
  if (/[0-9]/.test(c)) return '013678'.includes(c)
  return (c.charCodeAt(0) - 0xac00) % 28 > 0
}
const objectOf = (w: string) => (closed(w) ? '을' : '를')
const withOf = (w: string) => (closed(w) ? '과' : '와')

const roleKind = (list: GroupList) => (list.role === 'patient' ? 'patient' : 'family')

/** 내 병과 이어진 모임을 추천 차례로 */
export function linked(list: GroupList, mine: MyConds): Linked[] {
  const role = roleKind(list)
  return list.groups
    .filter((g) => g.kind !== 'all')
    .flatMap((g) => link(g, mine) ?? [])
    .sort(
      (a, b) =>
        Number(b.group.kind === role || b.group.kind === 'peer') -
          Number(a.group.kind === role || a.group.kind === 'peer') ||
        a.care - b.care ||
        a.grade - b.grade ||
        Number(a.group.status === 'ready') - Number(b.group.status === 'ready') ||
        Number(b.group.now > 0) - Number(a.group.now > 0) ||
        a.group.order - b.group.order,
    )
}

/** 들어간(멈추거나 내보내진 것도) 모임인지 */
export const isMine = (g: CmGroup) => g.mine !== null

export type ChatGroups = {
  /** 모두의 방 · 또래 방 */
  everyone: CmGroup | null
  joined: CmGroup[]
  picks: Linked[]
}
/** 대화 목록(C7c · C7n · C7ct)에 놓을 것 */
export function chatGroups(list: GroupList, mine: MyConds): ChatGroups {
  return {
    everyone: list.groups.find((g) => g.kind === 'all') ?? null,
    joined: list.groups.filter((g) => g.kind !== 'all' && isMine(g)),
    picks: linked(list, mine)
      .filter((l) => !isMine(l.group))
      .slice(0, list.rec_max),
  }
}

/** 모임 찾기(CM1): 위 = 내 병이 든 묶음의 모임, 아래 = 나머지. found: 찾은 병 번호들(찾는 중일 때) */
export function findGroups(list: GroupList, mine: MyConds, found: string[] | null) {
  const pool = list.groups.filter((g) => g.kind !== 'all')
  const at = found ? pool.filter((g) => g.conditions.some((c) => found.includes(c.condition_id))) : pool
  const near = new Set(linked(list, mine).map((l) => l.group.board_id))
  const isNear = (g: CmGroup) => near.has(g.board_id) || isMine(g)
  return { near: at.filter(isNear), other: at.filter((g) => !isNear(g)) }
}

/** 이 병이 든 큰 묶음의 모임(CM1r · CM1w의 '기다리는 동안') */
export function boardGroupFor(list: GroupList, mine: MyConds, name: string): CmGroup | undefined {
  const only = { ...mine, conds: mine.conds.filter((c) => c.name === name) }
  return linked(list, only).find((l) => l.group.status === 'open')?.group
}
