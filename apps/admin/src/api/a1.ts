// A1 관리자 API(SRV-ADM-02 · 03 · 04) 타입과 부르기. 응답에는 가명 ID · 상태 · 건수 · 시각 · 오류 코드만 있다.
import { call } from './client'

export type DrugRun = {
  id: string
  started_at: string | null
  source: string | null
  source_word: string | null
  range_from: number | null
  range_to: number | null
  rows: number | null
  result: 'ok' | 'partial' | 'fail' | 'skipped' | 'running'
  error: string | null
  /** 멈춘 이유 한글(코드는 괄호) */
  error_word?: string | null
  last: number | null
  stopped_at: number | null
  run_by: 'schedule' | 'admin'
  can_rerun: boolean
}

export type Status = {
  now: string
  server: { ok: boolean; errors_24h: number }
  er14_24h: number
  tick: {
    at: string | null
    result: string
    error: string | null
    no_record: number
    sc03: number
    sc13: number
  } | null
  drugs: {
    result: 'ok' | 'partial' | null
    failed: number
    first: { source_word: string; stopped_at: number | null; last: number | null } | null
  }
  push: { failed: number; total: number }
  sync_lag: {
    count: number
    upgrade_wait: number
    first: { household: string | null; device: string; role_word: string } | null
  }
  consistency: {
    count: number
    first: {
      event_id: string
      household: string | null
      device_id: string
      device: string
      closed_at: string | null
      pulled_at: string | null
    } | null
  }
  tickets: {
    open: number
    first: { ref_no: string; kind: string; category_word: string; photos: number; urgent: boolean } | null
  }
  cost: {
    state: 'none' | 'ok' | 'fail'
    read_at?: string | null
    actual?: number | null
    forecast?: number | null
    currency?: string | null
    asof?: string | null
    credit: { amount: number; on: string } | null
  }
  drug_runs: DrugRun[]
}

export type Step = {
  at: string | null
  title: string
  note?: string
  sub: string
  state: 'ok' | 'break' | 'unknown'
  side: 'server' | 'phone'
}

export type EventView = {
  event_id: string
  alias: string
  /** '약 물음 O-5521' */
  alias_word?: string
  kind_word?: string
  household: string | null
  date: string
  slot_word: string
  person: string | null
  scenario: string | null
  scenario_word?: string | null
  counts: { ok: number; break: number; unknown: number }
  steps: Step[]
  judgement: string
  causes: string[]
  device_id: string | null
  device: string | null
}

export type AuditRow = {
  at: string | null
  who: string
  role_word: string
  action: string
  action_word: string
  target: string | null
  target_word: string | null
  reason: string
  reason_word: string
  result: 'ok' | 'fail'
}

export type DeviceView = {
  device_id: string
  device: string
  role_word: string
  model_name?: string | null
  revoked_at?: string | null
  revoke_word?: string | null
  person_id: string | null
  person: string | null
  household: string | null
  revoked: boolean
  has_push: boolean
  last_pull_seq: number | null
  last_pull_at: string | null
  audit: AuditRow[]
}

export type Pull = { last_pull_seq: number | null; last_pull_at: string | null }

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export const getStatus = () => call<Status>('/status')
export const rerunDrugs = (source: string, reason: string) =>
  call<{ ok: boolean }>('/jobs/drugs/rerun', { init: json({ source, reason }) })
export const getEvent = (id: string, from: 'status' | 'household' | 'history') =>
  call<EventView>(`/events/${encodeURIComponent(id)}?from=${from}`)
export const getDevice = (id: string, event?: string | null) =>
  call<DeviceView>(`/devices/${encodeURIComponent(id)}${event ? `?event=${encodeURIComponent(event)}` : ''}`)
export const getPull = (id: string) => call<Pull>(`/devices/${encodeURIComponent(id)}/pull`)
export const resync = (id: string, reason: string, event_id?: string | null) =>
  call<{ ok: boolean; reason: string; reason_word: string | null; at: string } & Pull>(
    `/devices/${encodeURIComponent(id)}/resync`,
    {
      init: json({ reason, event_id }),
    },
  )
export const scenarioReset = (personId: string, reason: string) =>
  call<{ ok: boolean }>(`/people/${encodeURIComponent(personId)}/scenario-reset`, { init: json({ reason }) })
export const improve = (id: string, reason: string, event_id?: string | null) =>
  call<{ ok: boolean; mailed: boolean }>(`/devices/${encodeURIComponent(id)}/improve`, {
    init: json({ reason, event_id }),
  })

export type HistoryView = {
  now: string
  events: {
    event_id: string
    alias: string
    alias_word: string
    household: string | null
    first_at: string | null
    last_at: string | null
    steps: number
    broken: boolean
  }[]
  jobs: {
    id: string
    job: 'tick' | 'drugs'
    job_word: string
    source: string | null
    source_word: string | null
    started_at: string | null
    result: string
    error: string | null
    error_word: string | null
    run_by: string
    summary: Record<string, number>
  }[]
  push_failures: {
    at: string | null
    device: string
    kind: string
    kind_word: string
    reason: string | null
    reason_word: string | null
    event: string | null
  }[]
  errors: {
    hour: string | null
    code: string
    code_word: string
    route: string
    route_word: string
    count: number
  }[]
}

export const getHistory = () => call<HistoryView>('/history')
