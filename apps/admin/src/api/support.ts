// 문의 · FAQ · 금지어 검사 API(SRV-ADM-07 · 08, A4). 부르는 길은 client.ts의 call 하나.
import { call } from './client'

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export type TicketRow = {
  id: string
  ref_no: string
  kind: 'question' | 'bug'
  category: string
  urgent: boolean
  status: string
  stage: string
  assignee: string | null
  /** 모임에서 온 물음: 모임 이름 · 모임에서 쓰는 이름 */
  group?: string | null
  triage: string | null
  resolved_by: string | null
  person_id: string
  created_at: string
  updated_at: string
}
export type Message = {
  id: string
  author: 'user' | 'operator'
  body: string
  created_at: string
  /** 이 글을 보낸 때의 폰(이어 적은 글은 앱 판이 다를 수 있음) */
  phone?: { app_ver: string | null; web_ver: string | null; model: string | null; os: string | null } | null
}
/** 붙인 사진 · 문서. 내용은 photoUrl로 따로 */
export type TicketFile = {
  id: string
  message_id: string | null
  name: string | null
  mime: string
  size: number
  purged: boolean
}
export type DeviceInfo = {
  app_ver: string | null
  web_ver: string | null
  model: string | null
  os: string | null
  sent_at: string | null
  /** R-1220-04 진단 기록: 최근 약 시각 · 일정 바뀜(시각 · 칸 · 날짜 · 화면 이름만) */
  trail?: TrailEntry[]
}
export type TrailEntry = {
  at: string
  screen: string
  what: string
  row?: string | null
  from?: string | null
  to?: string | null
  via?: string | null
  web?: string | null
  /** 서버가 붙인 한글: 화면 · 무엇 · 이전 → 새 값 · 누른 차례 */
  screen_word: string
  what_word: string
  from_word: string | null
  to_word: string | null
  via_word: string | null
}
export type Ticket = TicketRow & {
  title: string
  target_device: string | null
  messages: Message[]
  photos: string[]
  files?: TicketFile[]
  device_info: DeviceInfo | null
  /** 처리 완료 기록(오류 신고 자동 처리 · 배포 뒤 CI가 남김) */
  fixes?: { summary: string; pr_no: number | null; deploy_ver: string | null; fixed_at: string }[]
}
export type Hit = { kind: 'judge' | 'dose' | 'drug'; word: string }

export const listTickets = (f: { kind?: string; status?: string; q?: string }) => {
  const p = new URLSearchParams()
  if (f.kind) p.set('kind', f.kind)
  if (f.status) p.set('status', f.status)
  if (f.q) p.set('q', f.q)
  return call<{ items: TicketRow[]; waiting: number }>(`/support/tickets?${p}`)
}
export const getTicket = (id: string) => call<Ticket>(`/support/tickets/${encodeURIComponent(id)}`)
export const photoUrl = (id: string, aid: string) =>
  `/admin/api/support/tickets/${encodeURIComponent(id)}/photos/${encodeURIComponent(aid)}`
export const sendReply = (id: string, body: string) =>
  call<TicketRow>(`/support/tickets/${encodeURIComponent(id)}/reply`, { init: json({ body }) })
export const setStage = (id: string, stage: string) =>
  call<TicketRow>(`/support/tickets/${encodeURIComponent(id)}/stage`, { init: json({ stage }) })
export const setMeta = (id: string, meta: { assignee?: string; triage?: string }) =>
  call<TicketRow>(`/support/tickets/${encodeURIComponent(id)}/meta`, { init: json(meta) })
export const checkWords = (text: string) => call<{ hits: Hit[] }>('/words/check', { init: json({ text }) })

export type Faq = {
  id: string
  category: string
  order: number
  question: string
  answer: string
  published: boolean
  version: number
  draft: boolean
  draft_question: string | null
  draft_answer: string | null
  helpful: number
  not_helpful: number
  warn: boolean
  updated_at: string
}
export type FaqDraft = { id: string; category: string; order: number; question: string; answer: string }

export const listFaq = () => call<{ items: Faq[]; categories: Record<string, string> }>('/faq')
export const saveFaq = (d: FaqDraft) => call<Faq>('/faq', { init: json(d) })
export const publishFaq = (id: string) => call<Faq>(`/faq/${encodeURIComponent(id)}/publish`, { init: json({}) })
export const unpublishFaq = (id: string) => call<Faq>(`/faq/${encodeURIComponent(id)}/unpublish`, { init: json({}) })
export const importFaq = (items: unknown[]) => call<{ imported: number }>('/faq/import', { init: json(items) })
export const FAQ_EXPORT_URL = '/admin/api/faq/export'
