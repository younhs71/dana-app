import { cmGet, cmPost } from './api'

/** 신고 · 내보내기 추천 · 멈춘 사람(서버 dana/routers/community_guard.py와 같은 모양) */
export const REASONS = [
  { id: 'sell', label: '광고 · 판매' },
  { id: 'stop_med', label: '약 끊기 · 바꾸기 권유' },
  { id: 'force_cure', label: '검증 안 된 치료 강요' },
  { id: 'privacy', label: '개인정보 · 아이 신상' },
  { id: 'money', label: '돈 부탁' },
  { id: 'abuse', label: '욕설 · 괴롭힘' },
  { id: 'flood', label: '도배' },
  { id: 'etc', label: '그 밖에' },
] as const
export type Reason = (typeof REASONS)[number]['id']
export const reasonName = (id: string | null) => REASONS.find((r) => r.id === id)?.label ?? '모임 약속에 맞지 않는 말'

/** 무엇을 신고하나. person은 모임 소개 번호 */
export type Target = { kind: 'message' | 'post' | 'comment' | 'person' | 'group'; id: string }
/** folded: 이 신고로 말이 접혔다 */
export const report = (gid: string, t: Target, reason: Reason) =>
  cmPost<{ folded: boolean }>(`/groups/${gid}/reports`, { ...t, reason })
export const vote = (gid: string, person: string, reason: Reason) =>
  cmPost<{ ok: true }>(`/groups/${gid}/votes`, { person, reason })

export type MyCase = {
  group: { id: string; name: string }
  status: 'muted' | 'removed' | 'banned'
  reason: string | null
  /** 내 이야기를 보냈나(한 번만) */
  told: boolean
  /** 다시 들어올 날. 없으면 다시 들어올 수 없다 */
  date: string | null
}
export const loadCase = (gid: string) => cmGet<MyCase>(`/groups/${gid}/case`)
export const tellStory = (gid: string, text: string) => cmPost<MyCase>(`/groups/${gid}/case/story`, { text })
export const STORY_MAX = 500
