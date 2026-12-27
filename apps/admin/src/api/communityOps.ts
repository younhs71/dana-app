// 모임 운영(COM-5): 운영 한 장(CMAH) · 모임과 열기 요청(CMA5) · 살펴보기(CMA2) · 검토(CMA1) · 안내(CMA4) · 고른 글(CMA6) · 이모티콘과 찾는 말(CMA7)
import { call } from './client'

const send = (method: 'POST' | 'PUT', body: unknown = {}) => ({
  init: {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  },
})
const at = (path: string, id: string, tail = '') => `/community/${path}/${encodeURIComponent(id)}${tail}`

export type Kind = 'all' | 'patient' | 'family' | 'peer'
export type StageNo = 1 | 2 | 3
type RoomName = { id: string; group_id: string; group: string; no: number; band: string; status: 'open' | 'paused' }
type Part = [number, number]

export type Today = {
  stage: { now: StageNo; notice_days: number; pending: null | { to: StageNo; at: string; reason: string } }
  joined: number
  joined_max: number
  signals: Record<string, number>
  cases: { open: number; muted: number }
  yesterday: (RoomName & { messages: number; people: number; blocked: number; urgent: boolean })[]
  hellos: { room_id: string; group: string; seq: number; nickname: string; at: string }[]
  wants: { group_id: string; board_id: string; kind: Kind; name: string; count: number; ripe: boolean }[]
  want_max: number
  names: { key: string; name: string; near: string | null; count: number; ripe: boolean }[]
  name_max: number
  week: { spoke: Part; answered: Part; back: Part }
  recheck: number
}
export const getToday = () => call<Today>('/community/today')
export const setStage = (to: StageNo, reason: string, legal: boolean) =>
  call<Today>('/community/stage', send('POST', { to, reason, legal }))
export const cancelStage = (reason: string) => call<Today>('/community/stage/cancel', send('POST', { reason }))

export type GroupRoom = {
  id: string
  no: number
  status: 'open' | 'paused'
  people: number
  active: number
  /** 비면 단계가 정한 한도, 0은 제한 없음 */
  active_max: number | null
  total_max: number | null
}
export type OpsGroup = {
  id: string
  board_id: string
  name: string
  kind: Kind
  band: string
  status: 'ready' | 'open' | 'closed'
  members: number
  now: number
  waiting: number
  want: number
  rooms: GroupRoom[]
}
export type Request = { condition_id: string; name: string; patients: number; families: number; first: string }
export type Groups = { groups: OpsGroup[]; requests: Request[] }
export const getGroups = () => call<Groups>('/community/groups')
export const setGroup = (id: string, open: boolean, reason: string) =>
  call<Groups>(at('groups', id), send('PUT', { open, reason }))
export const addRoom = (id: string, reason: string) =>
  call<Groups>(at('groups', id, '/rooms'), send('POST', { reason }))
export const setRoom = (id: string, b: { active_max: number | null; total_max: number | null; reason: string }) =>
  call<Groups>(at('rooms', id), send('PUT', b))
export const openRequest = (id: string, reason: string) =>
  call<Groups>(at('requests', id, '/open'), send('POST', { reason }))

export type WatchRoom = RoomName & {
  people: number
  messages: number
  blocked: number
  reports: number
  state: 'urgent' | 'look' | 'quiet'
}
export type Watch = {
  rooms: WatchRoom[]
  people: { nickname: string; alias: string | null; group: string | null; kinds: Record<string, number> }[]
  autocheck: boolean
  /** 아직 안 본 자동 점검 보고(COM-6). 자동 점검을 꺼 두면 늘 비어 있다 */
  checks: { id: string; room_id: string; from: string; to: string; summary: string; worry: number }[]
}
export type RoomWords = {
  room: { id: string; group: string; no: number; status: 'open' | 'paused' }
  more: boolean
  messages: {
    id: string
    seq: number
    nickname: string
    kind: 'text' | 'sticker' | 'system' | 'operator' | 'lived'
    text: string
    at: string
    gone: boolean
    folded: boolean
    notice: string | null
  }[]
}
export const getWatch = () => call<Watch>('/community/watch')
export const readRoom = (id: string, before?: number) =>
  call<RoomWords>(at('rooms', id, `/messages${before ? `?before=${before}` : ''}`))
export const sayRoom = (id: string, text: string) => call<RoomWords>(at('rooms', id, '/say'), send('POST', { text }))
export const pauseRoom = (id: string, on: boolean, reason: string) =>
  call<Watch>(at('rooms', id, '/pause'), send('POST', { on, reason }))
export const okRoom = (id: string) => call<Watch>(at('rooms', id, '/ok'), send('POST'))
export const seenCheck = (id: string) => call<Watch>(at('checks', id, '/seen'), send('POST'))
export const passOn = (id: string, message_id: string, reason: string) =>
  call<{ case_id: string }>(at('rooms', id, '/case'), send('POST', { message_id, reason }))

export type CaseState = 'muted' | 'waiting' | 'none' | 'hide' | 'remove' | 'ban' | 'done'
export type Cases = {
  items: {
    id: string
    at: string
    group: string
    nickname: string
    alias: string | null
    reason: string | null
    reports: number
    votes: number
    state: CaseState
  }[]
  votes_max: number
  opened: number
  asked: number
  new: { posts: number; comments: number; messages: number }
}
export type CaseView = {
  id: string
  nickname: string
  alias: string | null
  group: string
  state: CaseState
  result_reason: string | null
  days: number | null
  past: { result: string; reason: string | null; at: string }[]
  said: { kind: string; id: string; room_id: string | null; text: string; at: string }[]
  reports: { kind: string; reason: string; count: number }[]
  reason: string | null
  voters: { count: number; week: number; together: number }
  votes_max: number
  return_days: number
  story: string
}
export type Decide = {
  result: 'none' | 'hide' | 'remove' | 'ban'
  shown: string | null
  ban: 'sell' | 'fraud' | 'drug' | 'child' | null
  reason: string
}
export const getCases = () => call<Cases>('/community/cases')
export const readCase = (id: string) => call<CaseView>(at('cases', id))
export const decideCase = (id: string, b: Decide) => call<Cases>(at('cases', id, '/decide'), send('POST', b))

export type Place = 'room' | 'share' | 'digest' | 'guide' | 'rule'
export type NoticeIn = {
  place: Place
  scope: 'group' | 'board' | 'all'
  scope_id: string | null
  topic: string | null
  title: string
  body: string
  source: string
  checked: string | null
  link: string
  pinned: boolean
  items: { title: string; body: string; posts: string[] }[]
}
export type Notice = NoticeIn & {
  id: string
  scope_name: string
  state: 'up' | 'draft' | 'down'
  recheck: boolean
  at: string
}
export type Question = { id: string; text: string; band: 'adult' | 'teen'; asked: string | null; published: boolean }
type Named = { id: string; name: string }
export type Notices = {
  items: Notice[]
  asked: number
  recheck_days: number
  questions: Question[]
  groups: Named[]
  boards: Named[]
}
export const getNotices = () => call<Notices>('/community/notices')
export const saveNotice = (id: string | null, b: NoticeIn) =>
  call<Notices & { id: string }>(id ? at('notices', id) : '/community/notices', send(id ? 'PUT' : 'POST', b))
export const upNotice = (id: string, up: boolean) =>
  call<Notices & { id: string }>(at('notices', id, '/up'), send('POST', { up }))
export const saveQuestion = (id: string | null, b: Pick<Question, 'text' | 'band' | 'published'>) =>
  call<Notices>(id ? at('questions', id) : '/community/questions', send(id ? 'PUT' : 'POST', b))
export const moveQuestion = (id: string, up: boolean) =>
  call<Notices>(at('questions', id, '/move'), send('POST', { up }))

export type OpsPost = {
  id: string
  board_id: string
  board: string
  topic: string
  title: string
  text: string
  nickname: string
  helped: number
  tried: number
  comments: number
  picked: number | null
  folded: boolean
  patients_only: boolean
  at: string
}
export type Posts = { picked_max: number; boards: Named[]; posts: OpsPost[] }
export const getPosts = (board: string, topic: string) => {
  const q = new URLSearchParams({ ...(board && { board_id: board }), ...(topic && { topic }) }).toString()
  return call<Posts>(`/community/posts${q ? `?${q}` : ''}`)
}
export const pickPosts = (board: string, posts: string[]) =>
  call<Posts>(at('boards', board, '/picked'), send('PUT', { posts }))
export const foldPost = (id: string, on: boolean, reason: string) =>
  call<Posts>(at('posts', id, '/fold'), send('POST', { on, reason }))

/** face는 처음 넣어 둔 다나 그림(폰이 그림) */
export type Sticker = { id: string; name: string; published: boolean; image?: string; face?: unknown }
export type Packs = { packs: { id: string; name: string; published: boolean; stickers: Sticker[] }[]; image_kb: number }
export const getPacks = () => call<Packs>('/community/stickers')
export const savePack = (id: string | null, name: string, published: boolean) =>
  call<Packs>(id ? at('packs', id) : '/community/packs', send(id ? 'PUT' : 'POST', { name, published }))
export const addSticker = (pack: string, b: { name: string; mime: string; image: string }) =>
  call<Packs>(at('packs', pack, '/stickers'), send('POST', b))
export const setSticker = (id: string, name: string, published: boolean) =>
  call<Packs>(at('stickers', id), send('PUT', { name, published }))
export const moveSticker = (id: string, kind: 'pack' | 'sticker', up: boolean) =>
  call<Packs>(at('stickers', id, '/move'), send('POST', { kind, up }))

export type Names = {
  names: { key: string; name: string; near: string | null; count: number; asked: number; ripe: boolean }[]
  name_max: number
  conditions: Named[]
}
export const getNames = () => call<Names>('/community/names')
/** condition_id가 비면 잇지 않고 닫는다 */
export const tieName = (key: string, condition_id: string | null) =>
  call<Names>('/community/names/tie', send('POST', { key, condition_id }))
