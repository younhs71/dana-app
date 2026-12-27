import { cmDelete, cmGet, cmPost } from './api'
import type { LivedCode } from './groups'

/**
 * 모임 알림을 누른 뒤(서버 dana/routers/community_notify.py와 같은 모양).
 * 알림에는 번호만 온다. 어느 모임의 무엇인지는 그 사람의 폰이 이 번호로 서버에 묻는다.
 */
export type PushTo = {
  to: 'room' | 'post' | 'entry' | 'held' | 'lived' | 'peer'
  group: { id: string; name: string }
  /** 답글 · 글 · 부탁의 번호 */
  ref: string | null
  peer?: PeerNews
}
/** 이어진 청소년이 또래 모임에 들어간 것. 모임에서 쓰는 이름과 대화는 오지 않는다 */
export type PeerNews = { name: string; date: string }
export const loadPush = (id: string) => cmGet<PushTo>(`/pushes/${id}`)

export type LivedAsk = {
  id: string
  code: LivedCode
  text: string
  at: string
  group: { id: string; name: string }
  status: 'sent' | 'answered' | 'skipped'
  gap_days: number
}
export const loadAsk = (id: string) => cmGet<LivedAsk>(`/lived/${id}`)
export const answerAsk = (id: string, message: string, text: string) =>
  cmPost<{ group: string }>(`/lived/${id}/answer`, { id: message, text })
export const skipAsk = (id: string) => cmPost(`/lived/${id}/skip`)
export const stopAsks = () => cmDelete('/lived')
