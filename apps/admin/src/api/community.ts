// 모임(COM-1): 병 목록 · 모임 범위(CMA3) · 거를 낱말 · 설정값 · 스위치(CMA8). 회원 정보는 오지 않는다.
import { call } from './client'

const send = (method: 'POST' | 'PUT' | 'DELETE', body?: unknown) => ({
  init: {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  },
})
const at = (path: string, id: string, tail = '') => `/community/${path}/${encodeURIComponent(id)}${tail}`

export type Band = 'kid' | 'adult' | 'elder'
export type Care = 'any' | 'active' | 'after'

export type CondGroupIn = {
  band: Band
  section: 'care' | 'body'
  name: string
  hint: string
  ask: 'none' | 'care' | 'late'
  order: number
  published: boolean
}
export type CondGroup = CondGroupIn & { id: string }

/** 고르는 이름 = 묶음 목록에 보임, 찾기 전용 = 이름으로 찾을 때만 나옴 */
export type Usage = 'pick' | 'search'
export type Grade = 1 | 2 | 3
export type ConditionIn = {
  name: string
  group_ids: string[]
  /** 같은 말(이 병 하나를 뜻함) */
  aliases: string[]
  /** 넓은 말(여러 병을 뜻해 후보로만 보임) */
  broad: string[]
  usage: Usage
  /** 운영팀이 고른 등급. 이어진 코드가 있으면 코드가 먼저 */
  grade: Grade | null
  official_url: string
  published: boolean
}
export type Condition = ConditionIn & {
  id: string
  merged_into: string | null
  waiting: number
  first_by_code: boolean
  codes: number
}

export type GroupKind = 'patient' | 'family' | 'peer'
export type BoardIn = { name: string; order: number; conditions: { condition_id: string; care: Care }[] }
export type Board = BoardIn & {
  id: string
  groups: { id: string; kind: GroupKind; name: string; status: 'ready' | 'open' | 'closed'; want: number }[]
}

export type RefSource = 'disease' | 'rare'
/** 기준 표를 실었는지: 줄 수와 파일 날짜 */
export type Refs = Record<RefSource, { rows: number; date: string }>
export type Lists = { groups: CondGroup[]; conditions: Condition[]; boards: Board[]; refs: Refs }

export type RefCode = { source: RefSource; code: string; name: string; special: string; gone?: boolean }
export type Codes = { linked: RefCode[]; candidates: RefCode[] }
export type ImportResult = {
  rows: number
  groups: number
  conditions: number
  links: number
  aliases: number
  boards: number
}

export const getLists = () => call<Lists>('/community/conditions')
export const saveCondGroup = (id: string | null, b: CondGroupIn) =>
  call<Lists>(id ? at('cond-groups', id) : '/community/cond-groups', send(id ? 'PUT' : 'POST', b))
export const saveCondition = (id: string | null, b: ConditionIn) =>
  call<Lists>(id ? at('conditions', id) : '/community/conditions', send(id ? 'PUT' : 'POST', b))
export const mergeCondition = (id: string, into: string, reason: string) =>
  call<Lists>(at('conditions', id, '/merge'), send('POST', { into, reason }))
export const getCodes = (id: string) => call<Codes>(at('conditions', id, '/codes'))
export const setCode = (id: string, c: { source: RefSource; code: string }, on: boolean) =>
  call<Codes & { lists: Lists }>(at('conditions', id, '/codes'), send('PUT', { source: c.source, code: c.code, on }))
export const importConditions = (csv: string, dry_run: boolean) =>
  call<{ result: ImportResult } & Partial<Lists>>('/community/conditions/import', send('POST', { csv, dry_run }))
export const saveBoard = (id: string | null, b: BoardIn) =>
  call<Lists>(id ? at('boards', id) : '/community/boards', send(id ? 'PUT' : 'POST', b))
export const openBoard = (id: string, reason: string, kinds: GroupKind[]) =>
  call<Lists>(at('boards', id, '/open'), send('POST', { reason, kinds }))

export type WordKind = 'block' | 'care' | 'urgent'
export type Knob = {
  key: string
  label: string
  unit: string
  value: number
  default: number
  lo: number
  hi: number
  switch: boolean
  /** 단계마다 다른 값 */
  staged: boolean
  /** 운영팀이 따로 고쳐 단계 값 대신 쓰는 중 */
  fixed: boolean
}
export type Guard = { words: { id: string; kind: WordKind; word: string }[]; settings: Knob[] }
export type Hit = { kind: WordKind; by: string; word: string }

export const getGuard = () => call<Guard>('/community/guard')
export const addWord = (kind: WordKind, word: string) => call<Guard>('/community/words', send('POST', { kind, word }))
export const removeWord = (id: string) => call<Guard>(at('words', id), send('DELETE'))
export const tryWords = (text: string) => call<{ hits: Hit[] }>('/community/words/try', send('POST', { text }))
export const setKnob = (key: string, b: { value: number; reason: string; confirm: boolean; legal: boolean }) =>
  call<Guard>(at('settings', key), send('PUT', b))
