// A3 관리자 API(SRV-ADM-03 · 06): 가구 연결 상태 · 옮기기 이력 · 수동 옮기기. 응답에는 가명 ID · 상태 · 시각만 있다.
import { call } from './client'
import type { AuditRow } from './a1'

export type HouseholdItem = {
  household: string
  people_count: number
  device_count: number
  last_seen_at: string | null
  lagging: boolean
}

export type PersonRow = {
  person: string
  role_word: string
  relation: string | null
  relation_word: string
  permission: string
  consent: string
  /** 가입한 Google 계정(가린 주소), 가입 전이면 null */
  account: string | null
}

export type DeviceRow = {
  device_id: string
  device: string
  person: string
  role_word: string
  /** 폰 기종 이름(코드만 알면 코드, 모르면 빈 값) */
  model_name?: string | null
  app_version: string | null
  app_word: string | null
  last_seen_at: string | null
  last_pull_seq: number | null
  last_pull_at: string | null
  queue: string
  pushes: { at: string | null; ok: boolean }[]
  revoked: boolean
  revoked_at: string | null
  revoke_reason: string | null
  revoke_word: string | null
  /** 이어받아 풀린 폰이 안 보낸 기록을 다 올린 때 */
  handover_done_at?: string | null
  /** 옮기는 중인 새 폰이 마칠 기한 */
  moving_until?: string | null
  /** 폰이 알려 준 약 알림 상태. null = 아직 알려 주지 않음(옛 앱) · next null = 걸 약이 없음 */
  alarm?: { push: boolean; notify: boolean | null; exact: boolean | null; next: boolean | null; at: string | null }
  lagging: boolean
}

export type InviteRow = {
  created_at: string | null
  role_word: string
  method: string
  status: string
  status_word: string
  used_at: string | null
  used_device: string | null
}

export type HouseholdView = {
  household: string
  people_count: number
  device_count: number
  people: PersonRow[]
  devices: DeviceRow[]
  invites: InviteRow[]
  banner: {
    device: string
    device_id: string
    role_word: string
    pulled_at: string | null
    closed_at: string | null
    seq: number | null
    event_id: string
  } | null
  audit: AuditRow[]
}

export type Step = { by: string | null; at: string | null }

export type TransferRow = {
  id: string
  at: string | null
  method: 'qr' | 'code' | 'manual' | 'family' | 'account'
  method_word: string
  person: string
  from_device: string | null
  to_device: string | null
  status: 'pending' | 'open' | 'received' | 'used' | 'cancelled' | 'failed' | 'expired'
  result: string
  ref_ticket: string | null
  step1: Step | null
  step2: Step | null
  step2_after: string | null
  review_needed: boolean
  reviewed: Step | null
}

export type Candidate = { person_id: string; person: string; device: string; role_word: string; revoked: boolean }

export type TransferList = { household: string; items: TransferRow[]; people: Candidate[]; admins: number }

const post = <T>(path: string, body: unknown) =>
  call<T>(path, {
    init: { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } },
  })

const enc = encodeURIComponent

export const findHouseholds = (q: string) =>
  call<{ q: string; items: HouseholdItem[] }>(`/households${q ? `?q=${enc(q)}` : ''}`)
export const getHousehold = (alias: string) => call<HouseholdView>(`/households/${enc(alias)}`)
export const revokeDevice = (deviceId: string, reason: string) =>
  post<{ device_id: string; revoked: boolean }>(`/devices/${enc(deviceId)}/revoke`, { reason })

export const getTransfers = (alias: string) => call<TransferList>(`/households/${enc(alias)}/transfers`)
/** 모든 가구, 최근 며칠: 방법마다 옮김 · 옮기는 중 · 실패와 끝까지 가지 못한 것 */
export type TransferSummary = {
  days: number
  methods: { method: string; method_word: string; done: number; moving: number; failed: number }[]
  stuck: (TransferRow & { household: string | null })[]
}
export const getTransferSummary = () => call<TransferSummary>('/transfers/summary')
export const checkTicket = (alias: string, ref_ticket: string, person_id: string) =>
  post<{ household_ok: boolean; permission_ok: boolean; sender: string | null }>(
    `/households/${enc(alias)}/transfers/check`,
    { ref_ticket, person_id },
  )
export const manualStep1 = (alias: string, ref_ticket: string, person_id: string, reason: string) =>
  post<TransferRow>(`/households/${enc(alias)}/transfers/manual`, { ref_ticket, person_id, reason })
export const transferAct = (id: string, act: 'approve' | 'cancel' | 'review', reason: string) =>
  post<TransferRow>(`/transfers/${enc(id)}/${act}`, { reason })
