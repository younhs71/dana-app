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

export type ConditionIn = { name: string; group_ids: string[]; aliases: string[]; published: boolean }
export type Condition = ConditionIn & { id: string; merged_into: string | null; waiting: number }

export type BoardIn = { name: string; conditions: { condition_id: string; care: Care }[] }
export type Board = BoardIn & {
  id: string
  groups: { id: string; kind: string; name: string; status: 'ready' | 'open' | 'closed' }[]
}

export type Lists = { groups: CondGroup[]; conditions: Condition[]; boards: Board[] }
export type ImportResult = { rows: number; groups: number; conditions: number; links: number; aliases: number }

export const getLists = () => call<Lists>('/community/conditions')
export const saveCondGroup = (id: string | null, b: CondGroupIn) =>
  call<Lists>(id ? at('cond-groups', id) : '/community/cond-groups', send(id ? 'PUT' : 'POST', b))
export const saveCondition = (id: string | null, b: ConditionIn) =>
  call<Lists>(id ? at('conditions', id) : '/community/conditions', send(id ? 'PUT' : 'POST', b))
export const mergeCondition = (id: string, into: string, reason: string) =>
  call<Lists>(at('conditions', id, '/merge'), send('POST', { into, reason }))
export const importConditions = (csv: string, dry_run: boolean) =>
  call<{ result: ImportResult } & Partial<Lists>>('/community/conditions/import', send('POST', { csv, dry_run }))
export const saveBoard = (id: string | null, b: BoardIn) =>
  call<Lists>(id ? at('boards', id) : '/community/boards', send(id ? 'PUT' : 'POST', b))
export const openBoard = (id: string, reason: string) =>
  call<Lists>(at('boards', id, '/open'), send('POST', { reason }))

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
}
export type Guard = { words: { id: string; kind: WordKind; word: string }[]; settings: Knob[] }
export type Hit = { kind: WordKind; by: string; word: string }

export const getGuard = () => call<Guard>('/community/guard')
export const addWord = (kind: WordKind, word: string) => call<Guard>('/community/words', send('POST', { kind, word }))
export const removeWord = (id: string) => call<Guard>(at('words', id), send('DELETE'))
export const tryWords = (text: string) => call<{ hits: Hit[] }>('/community/words/try', send('POST', { text }))
export const setKnob = (key: string, b: { value: number; reason: string; confirm: boolean; legal: boolean }) =>
  call<Guard>(at('settings', key), send('PUT', b))
