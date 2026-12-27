import type { PlaceAsks } from './places'
import { setting } from './settings'

/**
 * 대화방 시나리오 엔진(B5 2.4 · 데이터모델 D4: 문구·켜짐·순위는 scenario_def 데이터, 조건은 이 코드).
 * 규칙: 약 알림 빼고 사람마다 하루 3개까지(넘치면 다음 날), 조용한 시간 22~07시는 쌓기만(예외 bypass_quiet),
 *       같은 일은 한 번만(scenario_state.last_key), 우선순위 낮은 숫자 먼저.
 * 이 폰에서 계산할 수 있는 것만 여기서: SC01 SC02 SC04 SC05 SC07 SC08 SC09 SC12 SC14 SC15 SC16 SC19 SC20. 보호자 쪽(SC03 SC06 SC10 SC11 SC13)은 서버.
 */

export interface ScenarioDef {
  code: string
  priority: number
  enabled: boolean
  bypass_quiet: boolean
  text: string
  buttons: string[]
}

export interface Facts {
  now: Date
  /** 새로 시작한 약(med_change start)의 시작일들 */
  newMedStarts: string[]
  /** 오늘 먹었어요 시각들(UTC ISO) */
  takenToday: string[]
  /** 필요할 때 약: 먹은 시각과 답 여부 */
  prnDoses: { id: string; taken_at: string; answered: boolean }[]
  /** 최근 3일(오늘 포함) 곳별 기록 날짜 */
  placeDays: Record<string, string[]>
  /** 마지막 기록 날짜(약·몸 아무거나) */
  lastRecordDate: string | null
  /** 처음 기록 날짜 */
  firstRecordDate: string | null
  /** 약 등록 직후(MA9) 새 묶음 id */
  justAddedBundle: string | null
  alarmOk: boolean
  /** 진료 일정(현지 날짜·시각 'YYYY-MM-DDTHH:MM') — SC08 다녀온 다음 날, SC14 일주일 전 */
  /** remind: week(일주일 전부터 한 번) · day(전날) · morning(당일 아침). 없으면 week만(X8) */
  visits?: { id: string; at: string; remind?: string[] }[]
  /** X5 몸 상태 묻기(SC01·SC02). false면 묻지 않음 */
  bodyAsk?: boolean
  /** 먹는 중인 묶음의 끝나는 날(알림 켠 약만) — SC15 */
  endings?: { bundleId: string; name: string; endsOn: string }[]
  /** 지난 14일 필요할 때 약 먹은 날 수와 그중 아픈 곳 기록이 같은 날 있는 날 수 — SC16(MP5) */
  prnOverlap?: { days: number; withSymptom: number }
  /** 아픈 곳 고르기(SC19 · SC20, places.ts가 계산). 권할 것이 없으면 없음 */
  placeAsks?: PlaceAsks
  /** 오늘 이미 보낸 시나리오 수(약 알림 제외) */
  sentToday: number
  /** 코드 → 마지막 key */
  lastKey: Record<string, string | null>
}

export interface Candidate {
  code: string
  key: string // 같은 일 판단
  vars?: Record<string, string>
  subject?: string // 답 = 기록 연결(subject_key)
}

const DAY = 86_400_000
// 폰 시각의 날짜(그 사람 하루). toISOString은 UTC라 한국 아침 9시 전에는 하루 앞 날짜가 된다(W3 원인)
const pad = (n: number) => String(n).padStart(2, '0')
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY)

export function quietNow(now: Date, start = 22, end = 7): boolean {
  const h = now.getHours()
  return start > end ? h >= start || h < end : h >= start && h < end
}

/** 조건 계산(코드) */
/** 문장 틀이 '{name} 약이'라 이름 끝의 '약'은 뺀다: '12/26 받은 약' → '12/26 받은 약이'(D-1226-19) */
const bareName = (name: string) => name.replace(/\s*약$/, '') || name

export function candidates(f: Facts): Candidate[] {
  const today = iso(f.now)
  const out: Candidate[] = []
  // SC01 새 약 시작 1~3일, 먹고 1시간 뒤 하루 한 번
  const fresh = f.newMedStarts.some((d) => {
    const n = daysBetween(d, today)
    return n >= 0 && n <= 2
  })
  const hourAgo = f.takenToday.some((t) => f.now.getTime() - Date.parse(t) >= 3600_000)
  if (f.bodyAsk !== false && fresh && hourAgo) out.push({ code: 'SC01', key: `SC01:${today}` })
  // SC02 필요할 때 약 먹고 1시간 뒤 한 번
  for (const p of f.prnDoses) {
    if (f.bodyAsk !== false && !p.answered && f.now.getTime() - Date.parse(p.taken_at) >= 3600_000) {
      out.push({ code: 'SC02', key: `SC02:${p.id}`, subject: `prn:${p.id}` })
    }
  }
  // SC04 약봉투 새로 넣은 직후
  if (f.justAddedBundle) out.push({ code: 'SC04', key: `SC04:${f.justAddedBundle}` })
  // SC05 같은 곳이 사흘 중 이틀(같은 곳마다 일주일에 한 번까지 → 주 단위 key)
  for (const [place, days] of Object.entries(f.placeDays)) {
    if (new Set(days).size >= 2) {
      const week = Math.floor(Date.parse(today) / (7 * DAY))
      out.push({ code: 'SC05', key: `SC05:${place}:${week}`, vars: { place } })
    }
  }
  // SC07 이틀 동안 기록 없음(한 번만: 마지막 기록 날짜로 key)
  if (f.lastRecordDate && daysBetween(f.lastRecordDate, today) >= 2) {
    out.push({ code: 'SC07', key: `SC07:${f.lastRecordDate}` })
  }
  for (const v of f.visits ?? []) {
    const d = daysBetween(today, v.at.slice(0, 10))
    const remind = v.remind?.length ? v.remind : ['week']
    // SC14 진료 일주일 전부터 전날까지 한 번(진료마다)
    if (remind.includes('week') && d >= 2 && d <= 7) {
      const when = `${Number(v.at.slice(5, 7))}월 ${Number(v.at.slice(8, 10))}일`
      out.push({ code: 'SC14', key: `SC14:${v.id}`, vars: { when }, subject: `visit:${v.id}` })
    }
    // 전날: 'day'를 골랐거나, 일주일 전 알림을 아직 못 보냈을 때(예전처럼 전날까지 한 번)
    if (d === 1 && (remind.includes('day') || remind.includes('week')))
      out.push({
        code: 'SC14',
        key: remind.includes('day') ? `SC14:${v.id}:day` : `SC14:${v.id}`,
        vars: { when: '내일' },
        subject: `visit:${v.id}`,
      })
    // 당일 아침(X8)
    if (d === 0 && remind.includes('morning'))
      out.push({ code: 'SC14', key: `SC14:${v.id}:am`, vars: { when: '오늘' }, subject: `visit:${v.id}` })
    // SC08 진료 다음 날·모레에 한 번(진료마다)
    if (d === -1 || d === -2) out.push({ code: 'SC08', key: `SC08:${v.id}`, subject: `visit:${v.id}` })
  }
  // SC15 약 끝나는 날 며칠 전(설정 med_end_days_before, 폰 · 서버와 같은 값) · 하루 전 · 당일(묶음·날마다 한 번)
  const endBefore = setting('med_end_days_before')
  for (const e of f.endings ?? []) {
    const d = daysBetween(today, e.endsOn)
    if (d === endBefore || d === 1 || d === 0) {
      const when = d === 0 ? '오늘' : d === 1 ? '내일' : `${d}일 뒤`
      out.push({
        code: 'SC15',
        key: `SC15:${e.bundleId}:${e.endsOn}:${d}`,
        vars: { name: bareName(e.name), when },
        subject: `bundle:${e.bundleId}`,
      })
    }
  }
  // SC16(MP5) 필요할 때 약 돌아보기: 2주에 한 번까지, 먹은 날 3일 이상 · 그중 아픈 곳 기록이 같은 날 2일 이상
  const o = f.prnOverlap
  if (o && o.days >= 3 && o.withSymptom >= 2)
    out.push({
      code: 'SC16',
      key: `SC16:${Math.floor(Date.parse(today) / (14 * DAY))}`,
      vars: { days: String(o.days), hit: String(o.withSymptom) },
    })
  // SC09 기록 4주(칭찬·연속 일수 없음, 한 번만)
  if (f.firstRecordDate && daysBetween(f.firstRecordDate, today) >= 28) out.push({ code: 'SC09', key: 'SC09' })
  // SC19 자주 아픈 곳 등록 권하기(미루면 한 번 더: 열쇠의 숫자가 몇 번째인지)
  const { often, fresh: added } = f.placeAsks ?? {}
  if (often)
    out.push({
      code: 'SC19',
      key: `SC19:${often.turn}`,
      vars: { places: often.places.map((p) => `${p.name} ${p.n}번`).join('\n') },
    })
  // SC20 새 약 뒤 적을 곳 더하기(묶음마다 한 번)
  if (added)
    out.push({
      code: 'SC20',
      key: `SC20:${added.bundle}`,
      vars: { n: String(added.names.length), places: added.names.join(' · ') },
    })
  // SC12 알림 꺼짐·정확한 알람 꺼짐(한 번만, 3일 뒤 C11에 남음)
  if (!f.alarmOk) out.push({ code: 'SC12', key: `SC12:${today.slice(0, 7)}` })
  return out
}

/** 규칙 적용: 꺼진 것·이미 보낸 것 빼고, 순위대로, 하루 3개, 조용한 시간 */
export function pick(defs: ScenarioDef[], f: Facts, limit = 3): { send: Candidate[]; held: Candidate[] } {
  const byCode = new Map(defs.map((d) => [d.code, d]))
  const fresh = candidates(f)
    .filter((c) => byCode.get(c.code)?.enabled)
    .filter((c) => f.lastKey[c.code] !== c.key)
    .sort((a, b) => byCode.get(a.code)!.priority - byCode.get(b.code)!.priority)
  const room = Math.max(0, limit - f.sentToday)
  const quiet = quietNow(f.now)
  const send: Candidate[] = []
  const held: Candidate[] = []
  for (const c of fresh) {
    if (send.length >= room) held.push(c)
    else if (quiet && !byCode.get(c.code)!.bypass_quiet) held.push(c)
    else send.push(c)
  }
  return { send, held }
}

export function fill(text: string, vars: Record<string, string> = {}): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '')
}
