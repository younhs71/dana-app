// A2 대화 스튜디오 API(SRV-ADM-05) 타입과 부르기. 응답에는 시나리오 정의 · 가명 가구 · 시각 · 상태 · 건수만 있다(말풍선 본문 없음).
import { call } from './client'

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export type Grade = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G'
export type Btn = {
  label: string
  action: string
  arg?: string | null
  arg_word?: string | null
  word: string
  record: string
}
export type Week = { sent: number; answered: number; closed_silent: number; expired: number; open: number }
export type Scenario = {
  code: string
  title: string
  priority: number
  target: 'person' | 'guardian'
  text_version: string
  text: string
  enabled: boolean
  bypass_quiet: boolean
  buttons: Btn[]
  grade: Grade
  grade_word: string
  journey: string | null
  where: 'phone' | 'server' | null
  week: Week
}
export type ScenarioSheet = Scenario & {
  trigger: string
  conditions: string[]
  silence: string
  quiet_word: string
  counted: boolean
}
export type Journey = { name: string; enter: string; goal: string; codes: string[]; names: Record<string, string> }
export type StudioList = { scenarios: Scenario[]; journeys: Journey[]; policy: string[]; grades: Record<Grade, string> }

export type DayItem = {
  at: string
  hm: string
  lane: 'patient' | 'guardian' | 'news'
  grade: Grade
  title: string
  state: string
  quiet: boolean
  event_id: string | null
}
export type Day = {
  household: string
  label: string | null
  date: string
  items: DayItem[]
  checks: {
    quiet_violations: number
    daily_counted: number
    daily_limit: number
    quiet_held: number
    proxy_closed: number
  }
}
export type TestHousehold = { label: string; household: string }
export type Push = { device: string; ok: boolean; reason: string | null; reason_word: string | null }
export type RunResult = { event_id: string; label: string; household: string; seq: number; pushes: Push[] }
export type Retest = RunResult & { slot_word: string; planned: string }
export type Campaign = {
  id: string
  title: string
  body: string
  grade: 'F'
  state: string
  important: boolean
  pinned: boolean
  link: string
  link_word: string
  starts_at: string | null
  ends_at: string | null
  reads: number
  words: { kind: string; word: string }[]
}

export const getScenarios = () => call<StudioList>('/studio/scenarios')
export const getScenario = (code: string) => call<ScenarioSheet>(`/studio/scenarios/${encodeURIComponent(code)}`)
export const getHouseholds = () => call<{ items: TestHousehold[] }>('/studio/households')
export const markHousehold = (household: string, label: string, reason: string) =>
  call<TestHousehold>('/studio/households', { init: json({ household, label, reason }) })
export const getDay = (household: string, date?: string) =>
  call<Day>(`/studio/day?household=${encodeURIComponent(household)}${date ? `&date=${date}` : ''}`)
export const testRun = (code: string, household: string, reason: string) =>
  call<RunResult>(`/studio/scenarios/${encodeURIComponent(code)}/test-run`, { init: json({ household, reason }) })
export const retestSc10 = (household: string, reason: string) =>
  call<Retest>('/studio/retest/sc10', { init: json({ household, reason }) })
export const getCampaigns = () =>
  call<{ items: Campaign[]; week_sent: number; week_limit: number }>('/studio/campaigns')
