// A6 감사 · 문서 판 · 코드 · 설정값 · 메시지 · 공지 · 배너 API(SRV-ADM-11~14). 부르는 길은 client.ts의 call 하나.
import { call } from './client'

const send = (method: 'POST' | 'PATCH', body: unknown): RequestInit => ({
  method,
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export type AuditRow = {
  at: string
  admin: string
  action: string
  action_word: string
  target: string | null
  target_word: string | null
  link: string | null
  reason: string
  reason_word: string
  result: string
}
export type AccessRow = { at: string; action: string; action_word: string; target: string | null }
export type AuditList = {
  days: number
  items: AuditRow[]
  access: AccessRow[]
  filters: { actions: Record<string, string>; admins: string[] }
}
export const getAudit = (q: { days?: number; action?: string; admin?: string }) => {
  const p = new URLSearchParams()
  if (q.days) p.set('days', String(q.days))
  if (q.action) p.set('action', q.action)
  if (q.admin) p.set('admin', q.admin)
  const s = p.toString()
  return call<AuditList>(`/audit${s ? `?${s}` : ''}`)
}

export type ErasedRow = {
  person: string
  device: string | null
  method: string
  method_word: string
  erased_at: string
  purge_after: string
  purged_at: string | null
}
export const getErased = () => call<{ items: ErasedRow[] }>('/erased')

export type PolicyDoc = {
  kind: string
  kind_word: string
  version: string
  effective: string
  state: 'published' | 'draft' | 'file'
  changes: string
  reconsent_required: boolean
}
export type PolicyDocs = { docs: PolicyDoc[]; consent: { version: string; people: number }[] }
export const getPolicyDocs = () => call<PolicyDocs>('/policy-docs')

export type Credit = { amount: number; on: string; source: 'admin' | 'env'; updated_at?: string }
export type SettingField = {
  key: string
  label: string
  unit: string
  value: number | number[]
  default: number | number[]
  lo: number
  hi: number
  /** 목록 키(_choices, S3): 값은 분 목록, 항목 수 n_lo~n_hi */
  list?: boolean
  n_lo?: number
  n_hi?: number
}
export type SettingRow = {
  key: string
  name: string
  description: string
  value: string
  family: string
  grade: string
  grade_word: string
  where: string
  source: 'server' | 'app'
  fields: SettingField[]
  edited_by: string | null
  edited_at: string | null
}
export type CodeValue = {
  code: string
  name: string
  description: string
  used_in: string
  sort_no: number
  state: 'system' | 'reserved' | 'hidden'
  edited_by: string | null
}
export type CodeGroup = { group: string; name: string; description: string; used_in: string; values: CodeValue[] }
export type ConfigView = {
  settings: SettingRow[]
  codes: CodeGroup[]
  credit: Credit | null
  credit_by: string | null
}
export const getConfig = () => call<ConfigView>('/config')
export type MetaIn = {
  name_ko: string
  description: string
  used_in: string
  sort_no?: number | null
  reason: string
  confirm?: boolean
}
export type SettingChange = {
  key: string
  label: string
  unit: string
  before: number | string
  after: number | string
}
const put = (body: unknown): RequestInit => ({
  method: 'PUT',
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})
const enc = encodeURIComponent
export const setGroupMeta = (grp: string, body: MetaIn) =>
  call<{ codes: CodeGroup[] }>(`/config/codes/${enc(grp)}`, { init: put(body) })
export const setCodeMeta = (grp: string, code: string, body: MetaIn) =>
  call<{ codes: CodeGroup[] }>(`/config/codes/${enc(grp)}/${enc(code)}`, { init: put(body) })
export const addCode = (grp: string, body: MetaIn & { code: string }) =>
  call<{ codes: CodeGroup[] }>(`/config/codes/${enc(grp)}`, { init: send('POST', body) })
export const toggleCode = (grp: string, code: string, on: boolean, reason: string) =>
  call<{ codes: CodeGroup[] }>(`/config/codes/${enc(grp)}/${enc(code)}/${on ? 'show' : 'hide'}`, {
    init: send('POST', { reason }),
  })
export const setSetting = (
  key: string,
  body: Omit<MetaIn, 'sort_no'> & { values: Record<string, number | number[]> },
) => call<{ settings: SettingRow[] }>(`/config/settings/${enc(key)}`, { init: put(body) })
export const setCredit = (body: { amount: number; on: string; reason: string }) =>
  call<{ credit: Credit; credit_by: string }>('/config/credit', { init: send('POST', body) })

export type MessageRow = {
  code: string
  area: string
  area_word: string
  status: number
  meaning: string
  app_text: string
  new: string | null
  count_7d: number | null
}
export const getMessages = () =>
  call<{ items: MessageRow[]; areas: Record<string, string>; server_5xx_7d: number }>('/messages')

export type Notice = {
  id: string
  title: string
  body: string
  link: string
  important: boolean
  pinned: boolean
  published: boolean
  state: 'live' | 'waiting' | 'ended' | 'hidden'
  starts: string
  ends: string | null
  reads: number
  signal?: { sent: number; failed: number } | null
  week_warn?: boolean
}
export type NoticeList = {
  items: Notice[]
  audience: number
  week_news: number
  week_limit: number
  links: Record<string, string>
}
export type NoticeIn = {
  title: string
  body: string
  link: string
  starts: string
  ends: string | null
  pinned: boolean
  important: boolean
  published: boolean
  confirm?: boolean
}
export const listNotices = () => call<NoticeList>('/notices')
export const saveNotice = (id: string | null, body: NoticeIn) =>
  call<Notice>(id ? `/notices/${id}` : '/notices', { init: send(id ? 'PATCH' : 'POST', body) })

export type Banner = {
  id: string
  title: string
  sub: string
  alt_text: string
  link: string
  kind: string
  order: number
  on: boolean
  live: boolean
  shown: boolean
  starts: string
  ends: string | null
  version: number
}
export type BannerList = {
  items: Banner[]
  live: number
  max: number
  links: Record<string, string>
  notices: { link: string; title: string }[]
  saved?: string
  over?: boolean
}
export type BannerIn = {
  title: string
  sub: string
  alt_text: string
  link: string
  starts: string
  ends: string | null
  order: number
  on: boolean
}
export const listBanners = () => call<BannerList>('/banners')
export const saveBanner = (id: string | null, body: BannerIn) =>
  call<BannerList>(id ? `/banners/${id}` : '/banners', { init: send(id ? 'PATCH' : 'POST', body) })
