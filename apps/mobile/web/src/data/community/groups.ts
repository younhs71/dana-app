import { cmDelete, cmGet, cmPost, cmPut } from './api'
import type { AvatarValue } from '../../ui/community/Avatar'

/** 모임 목록 · 들어가기 · 내 소개 · 요청(서버 dana/routers/community.py와 같은 모양) */
export type GroupKind = 'patient' | 'family' | 'peer' | 'all'
export type CmRole = 'patient' | 'family'
export type CmGroup = {
  id: string
  board_id: string
  kind: GroupKind
  name: string
  /** 이 모임이 보일 병과 때(치료 중 · 마침) */
  conditions: { condition_id: string; care: 'any' | 'active' | 'after' }[]
  status: 'open' | 'ready'
  order: number
  /** 아직 안 연 모임: 알림 받기를 켠 사람 수와 내가 켰는지 */
  want: { count: number; mine: boolean }
  members: number
  now: number
  full: boolean
  waiting: number
  mine: null | {
    status: 'active' | 'muted' | 'removed' | 'banned'
    seated: boolean
    return_date: string | null
    unread: number
    /** 마지막 말의 때(옛 서버는 안 준다) */
    last_at?: string | null
    /** 스무 살이 되어 더 맞지 않는 또래 모임: 읽기만 */
    read_only: boolean
  }
}
export type GroupList = {
  role: CmRole
  /** 비면 보일 모임이 없다(14살 미만 · 또래가 닫힌 14~19살) */
  band: 'adult' | 'teen' | null
  profile: boolean
  stage: 1 | 2 | 3
  profile_need: 1 | 2 | 3
  rec_max: number
  wait_open_max: number
  groups: CmGroup[]
}

export type EntryCheck = {
  key: 'account' | 'adult' | 'teen' | 'linked' | 'days'
  ok: boolean
  need_birth_year?: boolean
  days?: number
  date?: string | null
}
export type Entry = {
  group: { id: string; name: string; kind: GroupKind; band: 'adult' | 'teen' }
  role: CmRole
  checks: EntryCheck[]
  ready: boolean
  consent: { agreed: boolean }
  profile: boolean
  members: number
  now: number
  full: boolean
  waiting: number
  wait_open_max: number
  keep_days: number
  kick_votes: number
}
export type Seat = { status: string; room_id: string | null; waiting: boolean }

/** 겪어 본 일 · 앞둔 일(CM3 · CMG5). 순서 = 화면 순서 */
export const LIVED = [
  ['admit', '첫 입원'],
  ['switch', '치료를 바꾸는 때'],
  ['back', '학교나 직장으로 돌아가기'],
  ['special', '산정특례 신청'],
] as const
export type LivedCode = (typeof LIVED)[number][0]

export const SHOWN = ['condition', 'stage', 'since', 'age'] as const
export type ShownKey = (typeof SHOWN)[number]
export type Profile = {
  nickname: string
  avatar: AvatarValue | null
  intro: string
  shown: Partial<Record<ShownKey, string>>
  /** 겪어 본 일(2단계부터) */
  lived: LivedCode[]
}
export type MyProfile = {
  /** '겪어 본 일' 칸을 보이나 */
  lived_on: boolean
  role: CmRole
  band: 'adult' | 'teen' | null
  need: 1 | 2 | 3
  /** 또래 모임에서 이름 옆에 보이는 나이 */
  age: number | null
  profile: Profile | null
}

export type GroupRequest = {
  id: string
  condition_id: string | null
  typed_name: string
  status: 'waiting' | 'opened'
  waiting: number
}

export const loadGroups = () => cmGet<GroupList>('/groups')
export const setWant = (id: string, on: boolean) =>
  on
    ? cmPost<{ count: number; mine: boolean }>(`/groups/${id}/want`)
    : cmDelete<{ count: number; mine: boolean }>(`/groups/${id}/want`)
export const loadEntry = (id: string) => cmGet<Entry>(`/groups/${id}/entry`)
export const joinGroup = (id: string, version: string) =>
  cmPost<Seat>(`/groups/${id}/join`, { consent_version: version })
/** posts: 이 모임에 쓴 경험글과 댓글도 지우기 */
/** 나가기. words 최근 며칠의 내 말 · posts 이 모임에 쓴 내 경험글도 지운다 */
export const leaveGroup = (id: string, too: { words: boolean; posts: boolean }) => cmPost(`/groups/${id}/leave`, too)
export const loadProfile = () => cmGet<MyProfile>('/profile')
/** '보여요'로 켠 칸만 보낸다. 빠진 칸은 서버가 값을 지운다 */
export const saveProfile = (p: Profile) =>
  cmPut<MyProfile>('/profile', {
    nickname: p.nickname,
    avatar: p.avatar,
    intro: p.intro,
    lived: p.lived,
    ...p.shown,
  })
export const loadRequests = () => cmGet<{ requests: GroupRequest[] }>('/requests')
export const sendRequest = (body: { condition_id?: string; typed_name?: string; nickname?: string }) =>
  cmPost<{ requests: GroupRequest[] }>('/requests', body)
export const dropRequest = (id: string) => cmDelete(`/requests/${id}`)
