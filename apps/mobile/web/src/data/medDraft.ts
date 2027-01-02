import type { Row } from '../bridge/core'
import { addDays } from '../app/time'
import { ampmLabel } from '../app/timePick'
import type { Checked, DrugDict } from './drugDict'
import type { Envelope } from './envelope'
import { DEFAULT_LIFE_TIME, runsOn, type RepeatKind, type Slot } from './planner'
import { setting } from './settings'
import { newId } from './store'
import { itemLiveOn, stoppedMedIds } from './medPeriod'
import { DOSE_NAMESPACE, uuid5 } from './uuid5'

/**
 * 새 약 등록(MN 흐름, 화면명세 v4.7 · 약 등록 프로세스 정의서 v0.1)의 '아직 저장하지 않은 약'과 규칙.
 * 화면은 시간 칸으로 묶어 보이고(MN31), 저장은 약 1개 + 복용 줄 n개(CR-01).
 * 규칙 ID(BR · CR · ER · VR)는 정의서 그대로.
 */

/** 기본 5칸(CR-03): 아침 식전 · 아침 · 점심 · 저녁 · 자기 전 */
export const SLOTS5: Slot[] = ['before_breakfast', 'morning', 'lunch', 'dinner', 'bedtime']
export const SLOT_NAME: Record<Slot, string> = {
  before_breakfast: '아침 식전',
  morning: '아침',
  lunch: '점심',
  dinner: '저녁',
  bedtime: '자기 전',
}

export type Meal = 'before' | 'after' | 'between' | 'any'

export interface Repeat {
  kind: RepeatKind
  n?: number | null
  weekdays?: number | null
  from?: number | null
  to?: number | null
}
export const DAILY: Repeat = { kind: 'daily' }

/** 복용 줄 하나: 칸(slot) 또는 직접 시각 + 1회 양(줄마다 다를 수 있음, CR-01) */
export interface DoseLine {
  id: string
  slot: Slot | null
  /** 직접 시각(점심 · 저녁 식전 · 식간 · n시간마다, CR-04) */
  time: string | null
  meal: Meal
  amount: number
  /** 노란 '추정'(ER-07): 1회 양을 못 읽어 약 정보 표준량으로 채움. 누르거나 고치면 지움(VR-02) */
  guess?: boolean
  /** 노란 '확인해 주세요'(ER-08): 점심 · 저녁 식전을 읽어 시각을 사람이 정함 */
  askTime?: boolean
  /**
   * 이 줄만의 며칠분(같은 약이 처방전에 여러 줄 · 희성님 12/18 '약 하나로 합치기'). 없으면 약의 며칠분.
   * 약보다 짧으면 저장 때 schedule_item.ends_date(A-2 약마다 기간)로 그 줄만 먼저 끝난다
   */
  days?: number | null
}

/** 줄의 며칠분(줄 값이 없으면 약 값) */
export const lineDays = (m: DraftMed, l: DoseLine): number | null => l.days ?? m.days

export interface DraftMed {
  id: string
  name: string
  /** 품목기준코드(사전에서 확실히 맞춘 약) */
  registry?: string
  unit: string
  /** 며칠분(필요할 때 약은 null 가능) */
  days: number | null
  repeat: Repeat
  lines: DoseLine[]
  /** 필요할 때 약(CR-10): 하루 최대 n번, 알림 없음 */
  prn?: { maxPerDay: number | null } | null
  /** 봉투에 적힌 총량(ER-06 비교용) */
  envelopeTotal?: number | null
  /** MN32: 언제 먹는지 아직 모름(회색) */
  unknown?: boolean
  /** ER-03 · ER-16 이름 후보(최대 3) */
  nameChoices?: string[]
  /** 노란 '확인해 주세요': 사진에서 읽은 며칠분이 90일을 넘음(오인식 가능, 맞으면 그대로 저장). 읽은 총량과 며칠분×횟수×1회 양이 맞으면 안 띄움 */
  daysCheck?: boolean
  /**
   * 노란 '확인해 주세요': 용법 글(아침 · 저녁 · 취침 전…) 없이 하루 횟수만으로 정한 1 · 2회 칸(희성님 12/20, D-1220-OCR1).
   * 1회는 아침, 2회는 아침 · 저녁, 4회는 아침 · 점심 · 저녁 · 자기 전(희성님 12/25)이 기본이지만 약마다 다를 수 있어 한 번 확인받는다. 고치기에서 저장하면 지운다
   */
  slotCheck?: boolean
  /** 노란 '확인해 주세요': 용법 칸의 날짜 범위('1-23일')를 '매달 N~M일만'으로 읽음(희성님 12/20 D-828-04). 복용 시작 후 N~M일째일 수도 있어 확인 */
  rangeCheck?: boolean
}

/** 사진에서 읽은 며칠분이 이 값을 넘으면 노랑으로 확인을 부탁한다(희성님 12/13: 206일·140일은 맞는 값, 막지 않고 확인만) */
export const daysCheckOver = () => setting('med_days_check_over') // 기본 90

/** 화면에 보이는 약 이름: 뒤 괄호(성분명 등)를 뺀 짧은 이름. 저장 이름·품목 코드는 그대로 */
export const shortName = (name: string): string => name.replace(/\s*[(（].*$/, '').trim() || name

export interface Draft {
  meds: DraftMed[]
  /** 언제부터 먹나요(CR-07, 묶음 안 모든 약에 같이) */
  startDate: string
  /** 첫 복용 칸(CR-08) */
  firstSlot: Slot
  /** 시작일 첫날에 이 시각(HH:MM)까지는 지났다: 자기 전이 지난 뒤 직접 시각이 남아 오늘 시작할 때(tonightStart) */
  passed?: string
  /** 요약에서 시작일이나 첫 복용 칸을 사람이 골랐다 — 저절로 바꾸지 않는다 */
  startPicked?: boolean
  dept: string
  hospital: string | null
  received: string | null
  fromPhoto: boolean
  /** MN31o: '이미 끝난 약일 수 있어요' 물음에 답했나(오늘부터 · 날짜 고름) */
  startSure?: boolean
}

let seq = 0
export const lineId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`

const DAY_SLOTS: Slot[] = ['morning', 'lunch', 'dinner', 'bedtime']

/** CR-08 첫 복용 칸: 등록 시각 뒤 가장 가까운 칸(지금 오후 4시면 저녁). 자기 전도 지났으면 null(오늘 남은 칸 없음) */
export function firstSlotAfter(now: string, life: Partial<Record<Slot, string>> = {}): Slot | null {
  const t = now.slice(11, 16)
  return DAY_SLOTS.find((s) => (life[s] ?? DEFAULT_LIFE_TIME[s]) > t) ?? null
}

/** CR-07 · CR-08 시작일과 첫 복용 칸 기본값. 오늘 자기 전까지 모두 지났으면 다음 날 아침부터(D-1226-21, 총 횟수 모두) */
export function firstStart(
  now: string,
  life: Partial<Record<Slot, string>> = {},
): Pick<Draft, 'startDate' | 'firstSlot'> {
  const today = now.slice(0, 10)
  const slot = firstSlotAfter(now, life)
  return slot ? { startDate: today, firstSlot: slot } : { startDate: addDays(today, 1), firstSlot: 'morning' }
}

/**
 * 생활 시간을 읽었거나 바꾸면 시작일과 첫 복용 칸을 새 시각으로 다시 정한다(CR-08).
 * 자동으로 정한 값일 때만 — 봉투 날짜나 사용자가 고른 값은 그대로 둔다.
 */
export function retimeStart<T extends Pick<Draft, 'startDate' | 'firstSlot'>>(
  d: T,
  now: string,
  before: Partial<Record<Slot, string>>,
  after: Partial<Record<Slot, string>>,
): T {
  const auto = firstStart(now, before)
  if (d.startDate !== auto.startDate || d.firstSlot !== auto.firstSlot) return d
  return { ...d, ...firstStart(now, after) }
}

/** 오늘 먹을, 아직 안 지난 직접 시각 가운데 가장 이른 것 */
function tonightTime(meds: DraftMed[], now: string): string | null {
  const today = now.slice(0, 10)
  const runsToday = (m: DraftMed) =>
    runsOn(
      {
        id: '',
        bundle_id: '',
        slot: null,
        fixed_time: null,
        alert_mode: 'sound',
        starts_date: today,
        ends_date: null,
        repeat_kind: m.repeat.kind,
        repeat_n: m.repeat.n,
        repeat_weekdays: m.repeat.weekdays,
        repeat_day_from: m.repeat.from,
        repeat_day_to: m.repeat.to,
      },
      today,
    )
  const left = meds
    .filter((m) => !m.prn && !m.unknown && runsToday(m))
    .flatMap((m) => m.lines)
    .filter((l) => !l.slot && l.time && l.time > now.slice(11, 16))
    .map((l) => l.time as string)
  return left.sort()[0] ?? null
}

/**
 * CR-08 보탬(D-1226-94): 자기 전이 지났어도 오늘 먹을 직접 시각이 남아 있으면 내일이 아니라 오늘부터.
 * 이미 지난 줄은 다음 날부터 먹는다(lineStart). 시작일을 사람이 골랐으면 그대로 둔다
 */
export function tonightStart(d: Draft, now: string, life: Partial<Record<Slot, string>> = {}): Draft {
  const auto = firstStart(now, life)
  const { passed, ...rest } = d
  // 앞서 오늘로 바꾼 것이면 자동 값에서 다시 정한다(그새 시각이 지났을 수 있다)
  const base: Draft = passed ? { ...rest, ...auto } : d
  if (base.startPicked || base.startDate !== auto.startDate || base.firstSlot !== auto.firstSlot) return base
  if (auto.startDate === now.slice(0, 10) || !tonightTime(base.meds, now)) return base
  return { ...base, startDate: now.slice(0, 10), firstSlot: 'bedtime', passed: now.slice(11, 16) }
}

/** 요약의 '○월 ○일 ○부터'에 들어갈 말: 오늘 밤 직접 시각부터면 그 시각, 아니면 칸 이름 */
export function firstText(d: Draft, today: string): string {
  const at = d.passed ? tonightTime(d.meds, `${today}T${d.passed}`) : null
  return at ? ampmLabel(at) : SLOT_NAME[shownFirstSlot(d, today)]
}

/** 요약에 보일 첫 복용 칸: 다음 날부터면 그날 실제로 처음 먹는 칸(자기 전 약만 있으면 '자기 전부터') */
export function shownFirstSlot(d: Pick<Draft, 'startDate' | 'firstSlot' | 'meds'>, today: string): Slot {
  if (d.startDate <= today) return d.firstSlot
  const has = (s: Slot) => d.meds.some((m) => !m.prn && !m.unknown && m.lines.some((l) => l.slot === s))
  // 직접 정한 시각이 있으면 어느 칸이 먼저인지 몰라 고른 칸 그대로
  if (d.meds.some((m) => !m.prn && m.lines.some((l) => !l.slot))) return d.firstSlot
  return DAY_SLOTS.slice(DAY_SLOTS.indexOf(d.firstSlot)).find(has) ?? d.firstSlot
}

/** 하루 줄 수(필요할 때 약은 0) */
export const perDay = (m: DraftMed) => (m.prn ? 0 : m.lines.length)

/** CR-05 총 횟수 = 며칠분 × 하루 줄 수(줄마다 며칠분이 다르면 줄마다 더함) */
export const totalTimes = (m: DraftMed) => (m.prn ? 0 : m.lines.reduce((a, l) => a + (lineDays(m, l) ?? 0), 0))

/** CR-06 총 개수 = Σ(횟수 × 1회 양) */
export function totalCount(m: DraftMed): number {
  return m.lines.reduce((a, l) => a + (lineDays(m, l) ?? 0) * l.amount, 0)
}

/** ½ 단위 표시 */
export function amountText(n: number, unit = '정'): string {
  const whole = Math.floor(n)
  const half = n - whole >= 0.5
  if (whole === 0 && half) return `½${unit}`
  return `${whole}${half ? '½' : ''}${unit}`
}

/** 며칠분으로 끝나는 날 = 시작일 + 며칠분 − 1 (첫날에 그 줄을 먹을 수 있을 때) */
export function endDate(start: string, days: number | null): string | null {
  return days && days > 0 ? addDays(start, days - 1) : null
}

/**
 * 줄의 첫 복용일(CR-09 v4.14 · D-B4-07): 묶음 시작일 첫날에 '첫 복용 칸'(CR-08)보다 앞선 줄은 이미 지났으니
 * 다음 날부터 먹는다(매일 먹는 약만). 그래야 총 횟수(CR-05)가 모두 들어간다.
 * 예) 오전 10시에 아침 약 3일분 → 첫 복용 칸 점심 → 아침 줄은 19일부터 21일까지 3번.
 * 앞 처방에 이어 먹는 약(startOverride)은 그날 모든 칸을 먹으므로 밀지 않는다.
 */
export function lineStart(
  d: Pick<Draft, 'startDate' | 'firstSlot' | 'passed'>,
  m: Pick<DraftMed, 'repeat'>,
  l: Pick<DoseLine, 'slot' | 'time'>,
  start: string = d.startDate,
  life: Partial<Record<Slot, string>> = {},
): string {
  if (start !== d.startDate) return start
  if (d.passed) return cellTime(l, life) <= d.passed ? addDays(start, 1) : start
  if (m.repeat.kind !== 'daily') return start
  // 첫 복용 칸 바로 앞 칸의 시각까지는 지났다고 본다(CR-08: 첫 칸 = 등록 시각 뒤 가장 가까운 칸)
  const prev = DAY_SLOTS[DAY_SLOTS.indexOf(d.firstSlot) - 1]
  if (!prev) return start
  const at = cellTime(l, life)
  const passed = cellTime({ slot: prev, time: null }, life)
  // 앞 칸과 시각이 같아도 첫 복용 칸부터는 아직 안 지난 줄이다(아침 = 점심 10:10)
  if (at === passed && l.slot && DAY_SLOTS.indexOf(l.slot) >= DAY_SLOTS.indexOf(d.firstSlot)) return start
  return at <= passed ? addDays(start, 1) : start
}

/** CR-09 약의 끝나는 날 = 줄마다(첫 복용일 + 그 줄 며칠분 − 1) 중 가장 늦은 날 */
export function medEnd(
  d: Pick<Draft, 'startDate' | 'firstSlot' | 'passed'>,
  m: DraftMed,
  start: string = d.startDate,
  life: Partial<Record<Slot, string>> = {},
): string | null {
  if (m.prn) return null
  let best: string | null = null
  for (const l of m.lines) {
    const e = endDate(lineStart(d, m, l, start, life), lineDays(m, l))
    if (e && (!best || e > best)) best = e
  }
  return best ?? endDate(start, m.days)
}

/** CR-09 묶음의 끝나는 날 = 약 중 가장 늦은 날 */
export function draftEnd(
  d: Draft,
  life: Partial<Record<Slot, string>> = {},
): { date: string | null; by: string | null } {
  let best: { date: string | null; by: string | null } = { date: null, by: null }
  for (const m of d.meds) {
    const e = medEnd(d, m, d.startDate, life)
    if (e && (!best.date || e > best.date)) best = { date: e, by: m.name }
  }
  return best
}

/** 시간 칸 한 장(MN31 카드). key가 같으면 같은 카드 */
export interface Cell {
  key: string
  slot: Slot | null
  time: string | null
  meal: Meal
  repeat: Repeat
  prn: boolean
  items: { med: DraftMed; line: DoseLine | null }[]
}

const repeatKey = (r: Repeat) => `${r.kind}:${r.n ?? ''}:${r.weekdays ?? ''}:${r.from ?? ''}:${r.to ?? ''}`
export const lineKey = (l: DoseLine, r: Repeat) => `${l.slot ?? l.time}|${l.slot ? '' : l.meal}|${repeatKey(r)}`

/** 시각 순서(칸은 생활 시간, 직접 시각은 그대로) */
export function cellTime(c: { slot: Slot | null; time: string | null }, life: Partial<Record<Slot, string>> = {}) {
  return c.time ?? (c.slot ? (life[c.slot] ?? DEFAULT_LIFE_TIME[c.slot]) : '99:99')
}

/** MN31: 시간 칸으로 묶기(필요할 때 약은 맨 아래 한 칸) */
export function cells(d: Draft, life: Partial<Record<Slot, string>> = {}): Cell[] {
  const map = new Map<string, Cell>()
  for (const m of d.meds) {
    if (m.unknown) continue
    if (m.prn) {
      const c = map.get('prn') ?? {
        key: 'prn',
        slot: null,
        time: null,
        meal: 'any',
        repeat: DAILY,
        prn: true,
        items: [],
      }
      c.items.push({ med: m, line: null })
      map.set('prn', c)
      continue
    }
    for (const l of m.lines) {
      const k = lineKey(l, m.repeat)
      const c = map.get(k) ?? {
        key: k,
        slot: l.slot,
        time: l.time,
        meal: l.meal,
        repeat: m.repeat,
        prn: false,
        items: [],
      }
      c.items.push({ med: m, line: l })
      map.set(k, c)
    }
  }
  return [...map.values()].sort((a, b) => {
    if (a.prn !== b.prn) return a.prn ? 1 : -1
    return cellTime(a, life).localeCompare(cellTime(b, life))
  })
}

/** 주기 꼬리말(MN31 '자기 전 · 10~23일째만') */
export function repeatText(r: Repeat): string {
  const days = ['월', '화', '수', '목', '금', '토', '일']
  switch (r.kind) {
    case 'every_n_days':
      return r.n === 2 ? '이틀에 한 번' : `${r.n ?? 2}일마다`
    case 'weekdays':
      return `${days.filter((_, i) => ((r.weekdays ?? 0) >> i) & 1).join(' · ')}요일만`
    case 'every_n_hours':
      return `${r.n ?? 8}시간마다`
    case 'every_n_weeks':
      return `${r.n ?? 2}주마다`
    case 'cycle_days':
      return `${r.from ?? 1}~${r.to ?? 1}일째만`
    case 'month_days':
      return `매달 ${r.from ?? 1}~${r.to ?? 1}일만`
    default:
      return ''
  }
}

/** 이름에 시각이 이미 들어 있는 칸(직접 정한 시각 · 식간) */
export const timeInName = (c: Cell): boolean => !c.prn && !c.slot && c.meal !== 'before'

/** 카드 이름(아침 식전 · 점심 식전 · 식간 오후 2:30 · 오전 1:50 · 자기 전 · 10~23일째만 · 필요할 때) */
export function cellName(c: Cell): string {
  if (c.prn) return '필요할 때'
  const at = c.time ? ampmLabel(c.time) : ''
  let base = c.slot
    ? SLOT_NAME[c.slot]
    : c.meal === 'between'
      ? `식간 ${at}`
      : c.meal === 'before'
        ? `${Number(c.time!.slice(0, 2)) < 15 ? '점심' : '저녁'} 식전`
        : at
  const rep = repeatText(c.repeat)
  if (rep) base += ` · ${rep}`
  return base
}

/** D-634-01: 언제 먹는지 아직 정하지 않은 약(MN31 카드에 안 나옴)이 있나 — 있으면 MN32에서 정한 뒤 요약·저장 */
export function undecided(d: Pick<Draft, 'meds'>): boolean {
  return d.meds.some((m) => m.unknown)
}

/**
 * MN31o 오래된 봉투(v4.52): 받은 날을 1일째로 세어 가장 긴 약의 며칠분이 어제까지 끝났으면 받은 날 · 며칠분.
 * 직접 입력 · 받은 날이나 며칠분을 모름 · '필요할 때' 약만 있음 · 이미 답함이면 null(묻지 않음)
 */
export function oldEnvelope(d: Draft, today: string): { received: string; days: number } | null {
  if (!d.fromPhoto || !d.received || d.startSure) return null
  const days = Math.max(0, ...d.meds.filter((m) => !m.prn).map((m) => m.days ?? 0))
  const last = endDate(d.received, days)
  return last && last < today ? { received: d.received, days } : null
}

/** 노란 항목 수(VR-01 · MN31 '확인할 것 n'). today를 주면 오래된 봉투 물음(MN31o)도 센다 */
export function pending(d: Draft, today?: string): { text: string; medId?: string }[] {
  const out: { text: string; medId?: string }[] = []
  if (today && oldEnvelope(d, today)) out.push({ text: '언제부터 먹는지' })
  for (const m of d.meds) {
    if (m.lines.some((l) => l.askTime)) out.push({ text: `${shortName(m.name)} 알림 시각`, medId: m.id })
    if (m.lines.some((l) => l.guess)) out.push({ text: `${shortName(m.name)} 1회 양(추정)`, medId: m.id })
    if (m.daysCheck) out.push({ text: `${shortName(m.name)} 며칠분(${m.days}일)`, medId: m.id })
    if (m.slotCheck) out.push({ text: `${shortName(m.name)} 먹는 때(추정)`, medId: m.id })
    if (m.rangeCheck) out.push({ text: `${shortName(m.name)} 먹는 날(${repeatText(m.repeat)})`, medId: m.id })
  }
  return out
}

/** 읽은 하루 횟수 → 기본 칸(아침 · 점심 · 저녁 = 식후 기본, CR-03) */
export function slotsForTimes(times: number | null): Slot[] {
  if (times === 1) return ['morning']
  if (times === 2) return ['morning', 'dinner']
  if (times === 3) return ['morning', 'lunch', 'dinner']
  if (times === 4) return ['morning', 'lunch', 'dinner', 'bedtime']
  return []
}

/**
 * ER-08 노란 확인(점심 · 저녁 식전): 미리 채운 시각 = 그 칸 식사 시각 − 30분(명세 MN31 · CR-04).
 * 30분은 명세 규칙 값(식전 = 식사 30분 전)이라 여기 한 곳에만 둔다(설정 키 전환은 뒤로 미룸)
 */
export const BEFORE_MEAL_MIN = 30

/** 확인 카드의 칸: 줄이 가진 칸(점심 · 저녁)을 쓴다. 칸이 없을 때만 시각으로 판단(D-1221-02: 저녁 카드가 점심으로 뜸) */
export function askSlot(l: DoseLine): 'lunch' | 'dinner' {
  if (l.slot === 'lunch' || l.slot === 'dinner') return l.slot
  return l.time && Number(l.time.slice(0, 2)) >= 15 ? 'dinner' : 'lunch'
}

const minus = (t: string, min: number) => {
  const [h, m] = t.split(':').map(Number)
  const v = (((h * 60 + m - min) % 1440) + 1440) % 1440
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`
}

/** 확인 카드의 식전 시각(줄에 시각이 있으면 그 값, 없으면 식사 시각 − 30분) */
export function askBefore(l: DoseLine, lifeAt: Partial<Record<Slot, string>>): string {
  const slot = askSlot(l)
  return l.time ?? minus(lifeAt[slot] ?? DEFAULT_LIFE_TIME[slot], BEFORE_MEAL_MIN)
}

/**
 * 확인 카드 답을 줄에 반영. 'before' = 식전 시각 칩(직접 시각 줄), 'meal' = '○○ 시간 그대로'(그 칸 식후).
 * 어느 쪽도 줄의 칸을 다른 칸으로 옮기지 않는다(D-1221-02: 저녁이 점심으로 옮겨 사라짐)
 */
export function answerAsk(l: DoseLine, pick: 'before' | 'meal', lifeAt: Partial<Record<Slot, string>>): DoseLine {
  if (pick === 'meal') return { ...l, slot: askSlot(l), time: null, meal: 'after', askTime: undefined }
  return { ...l, slot: null, time: askBefore(l, lifeAt), meal: 'before', askTime: undefined }
}

export const linesFor = (slots: Slot[], amount: number, guess = false): DoseLine[] =>
  slots.map((slot) => ({ id: lineId(), slot, time: null, meal: 'after', amount, guess: guess || undefined }))

/**
 * 같은 약이 처방전에 여러 줄(1회 양 · 칸 · 며칠분이 다름)이면 약 하나 + 복용 줄 n개로 합친다
 * (희성님 12/18 '약 하나로 합치기' · D-B3-05 · CR-01). 같은 약 = 품목 코드가 같거나, 코드가 없으면 이름이 같음.
 * - 줄마다 며칠분을 지킨다(DoseLine.days, 약의 며칠분 = 가장 긴 값)
 * - 필요할 때 줄은 알림이 없는 다른 종류라 합치지 않고 같은 이름의 '필요할 때' 약으로 둔다
 * - 칸이 겹치거나(같은 칸 두 줄) 아직 모르는 약(MN32 회색)은 합치지 않는다(사람이 MN32에서 정함)
 */
export function mergeSame(list: DraftMed[]): DraftMed[] {
  const out: DraftMed[] = []
  const idOf = (m: DraftMed) => m.registry ?? `name:${m.name.replace(/\s+/g, '')}`
  for (const m of list) {
    const into = m.prn || m.unknown ? undefined : out.find((o) => !o.prn && !o.unknown && idOf(o) === idOf(m))
    const clash = into && m.lines.some((l) => into.lines.some((x) => x.slot === l.slot && x.time === l.time))
    if (!into || clash || m.unit !== into.unit || JSON.stringify(m.repeat) !== JSON.stringify(into.repeat)) {
      out.push(m)
      continue
    }
    const days = Math.max(into.days ?? 0, m.days ?? 0) || null
    into.lines = [
      ...into.lines.map((l) => ({ ...l, days: l.days ?? into.days })),
      ...m.lines.map((l) => ({ ...l, days: l.days ?? m.days })),
    ].map((l) => (l.days === days ? { ...l, days: undefined } : l))
    into.days = days
    if (m.daysCheck) into.daysCheck = true
    if (m.slotCheck) into.slotCheck = true
    const order = SLOTS5
    into.lines.sort((a, b) => order.indexOf(a.slot!) - order.indexOf(b.slot!))
  }
  return out
}

/**
 * BR-03 읽은 결과 나누기: 모두 명확 → MN31 / 하나라도 모름 → MN32 / 하나도 못 읽음 → MN2e.
 * 명확 = 사전에서 확실히 맞춘 이름 + 하루 횟수를 앎 + 함량 형제 없음(ER-16).
 * 단 사전에서 찾은 품목의 함량이 읽은 함량과 같으면(보험 코드 또는 함량 뺀 이름으로 맞춤) 함량 형제가 있어도 명확(D-B3-05 · 희성님 12/19)
 */
const PILL_UNITS = new Set(['정', '캡슐', 'T', 'C', '알'])
/** 이름에 함량이 적혀 있나('300mg' · '300밀리그램') */
const READ_STRENGTH = /\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|밀리그램|밀리그람|마이크로그램|㎎|㎍)/i

/** 읽은 총량 = 며칠분 × 하루 횟수 × 1회 양이면 며칠분을 믿는다(90일 넘어도 노랑 없음, 희성님 12/20). 총량을 못 읽었거나 안 맞으면 false */
export const totalMatches = (
  c: { total?: number; amount: number; times: number | null },
  days: number | null | undefined,
) =>
  c.total !== undefined &&
  days !== null &&
  days !== undefined &&
  c.times !== null &&
  c.amount > 0 &&
  Math.abs(days * c.times * c.amount - c.total) < 1e-6

export function fromRead(
  env: Envelope,
  meds: Checked[],
  dict: DrugDict | null,
  base: Omit<Draft, 'meds' | 'dept' | 'hospital' | 'received' | 'fromPhoto'>,
): { draft: Draft; clear: boolean } {
  const read: DraftMed[] = meds.map((c) => {
    const times = c.times ?? env.timesPerDay
    // 용법 글에서 칸을 읽었으면 그 칸(D-B3-05), 아니면 하루 횟수로 기본 칸(CR-03)
    const allBefore = Boolean(c.when?.allBefore) && !c.when?.slots.length
    const baseSlots = c.when?.slots.length ? c.when.slots : slotsForTimes(times)
    // '식전'만 적힌 용법: 아침은 '아침 식전' 칸, 점심 · 저녁은 식전 시각 확인(ER-08)
    const slots = allBefore ? baseSlots.map((s) => (s === 'morning' ? 'before_breakfast' : s)) : baseSlots
    const prn = Boolean(c.when?.prn) && !c.when?.slots.length
    const siblings = dict && !c.needsCheck && !c.strengthSure ? dict.siblings(c.name) : []
    // 희성님 12/19: 알약(정 · 캡슐)은 봉투에 함량이 없으면 묻지 않고 이름만 넣는다. 함량 형제는 참고로만 두고
    // 고치기(MN321)에서 고를 수 있다. 시럽 · 가루약은 지금처럼 묻는다
    // (함량이 여럿인데 못 읽으면 사전 맞추기가 '확인 필요'로 돌려준다: 함량 뺀 이름이 사전과 같으면 그 형제들)
    const pillNoSt = PILL_UNITS.has(c.unit || '정') && (c.noStrength ?? !READ_STRENGTH.test(c.name))
    const pillNoStrength =
      pillNoSt && dict !== null && c.needsCheck && !c.suggest && !c.itemSeq && dict.siblings(c.name).length > 0
    const choices = siblings.length
      ? siblings
      : pillNoStrength
        ? dict!.siblings(c.name)
        : c.needsCheck
          ? [c.suggest, ...(dict?.prefix(c.name).map((m) => m.name) ?? [])].filter((x): x is string => Boolean(x))
          : []
    const guess = !(c.amount > 0) || Boolean(c.amountUnsure)
    const days = c.days ?? env.days
    const lines = prn
      ? linesFor(['morning'], c.amount > 0 ? c.amount : 1, guess)
      : linesFor(slots, c.amount > 0 ? c.amount : 1, guess).map((l) =>
          (allBefore || c.when?.before.includes(l.slot!)) && (l.slot === 'lunch' || l.slot === 'dinner')
            ? { ...l, askTime: true }
            : l,
        )
    return {
      id: newId(),
      name: c.name,
      ...(c.itemSeq && !c.needsCheck ? { registry: c.itemSeq } : {}),
      unit: c.unit || '정',
      days: prn ? null : days,
      ...(!prn && days !== null && days !== undefined && days > daysCheckOver() && !totalMatches({ ...c, times }, days)
        ? { daysCheck: true }
        : {}),
      ...(!prn && !c.when?.slots.length && (times === 1 || times === 2 || times === 4) ? { slotCheck: true } : {}),
      // 용법 칸 날짜 범위('1-23일')는 매달 N~M일만 + 노랑 확인(희성님 12/20 D-828-04)
      ...(!prn && c.monthDays
        ? { repeat: { kind: 'month_days' as const, from: c.monthDays.from, to: c.monthDays.to }, rangeCheck: true }
        : { repeat: DAILY }),
      lines,
      ...(prn ? { prn: { maxPerDay: times ?? null } } : {}),
      unknown: (!prn && slots.length === 0) || (c.needsCheck && !pillNoStrength) || (siblings.length > 0 && !pillNoSt),
      nameChoices: [...new Set(choices)].slice(0, 3),
    }
  })
  const list = mergeSame(read)
  const draft: Draft = {
    ...base,
    meds: list,
    dept: '',
    hospital: env.hospital ?? env.pharmacy,
    received: env.received,
    fromPhoto: true,
  }
  return { draft, clear: list.every((m) => !m.unknown) }
}

/** BR-07 겹치는 약: 같은 약(품목 코드 같음, 없으면 이름 앞부분)이 먹는 중이고 남은 양 > 0 */
export interface Overlap {
  med: DraftMed
  old: Row
  leftTimes: number | null
  endsDate: string | null
}
export function overlaps(d: Draft, current: Row[], today: string, items: Row[] = []): Overlap[] {
  const head = (s: string) => s.replace(/\s|\(.*$/g, '').slice(0, 4)
  const stopped = stoppedMedIds(items, today) // A-2: 이미 그만 먹은 약은 겹침이 아님
  const out: Overlap[] = []
  for (const m of d.meds) {
    const old = current.find(
      (o) =>
        !o.deleted_at &&
        !o.is_prn &&
        !stopped.has(String(o.id)) &&
        (!o.ends_date || String(o.ends_date) >= today) &&
        ((m.registry && o.registry_code === m.registry) || head(String(o.name ?? '')) === head(m.name)),
    )
    if (!old) continue
    const left = old.ends_date
      ? Math.max(0, Math.round((Date.parse(String(old.ends_date)) - Date.parse(today)) / 86_400_000) + 1)
      : null
    if (left === 0) continue
    out.push({ med: m, old, leftTimes: left, endsDate: old.ends_date ? String(old.ends_date) : null })
  }
  return out
}

/** 저장할 줄(med_bundle 1 · medication n · dose_schedule · schedule_item · prn_rule). 같은 시간 칸은 일정 하나(CR-11) */
export function toRows(
  d: Draft,
  person: string,
  startOverride: Record<string, string> = {},
  life: Partial<Record<Slot, string>> = {},
) {
  const id = (k: string) => uuid5(DOSE_NAMESPACE, `mn:${person}:${d.startDate}:${k}`)
  const bundleId = id(`bundle:${d.meds.map((m) => m.id).join(',')}`)
  const bundle = {
    id: bundleId,
    person_id: person,
    kind: 'bundle',
    name: `${d.startDate.slice(5).replace('-', '/')} ${d.dept || d.hospital || '받은 약'}`,
    received_date: d.received,
    hospital: d.hospital || null,
    from_photo: d.fromPhoto,
    status: 'active',
  }
  const meds = d.meds.map((m) => {
    const start = startOverride[m.id] ?? d.startDate
    return {
      id: m.id,
      person_id: person,
      bundle_id: bundleId,
      name: m.name,
      source: m.registry ? 'registry' : d.fromPhoto ? 'photo' : 'manual',
      ...(m.registry ? { registry_code: m.registry } : {}),
      amount: m.lines[0]?.amount ?? 1,
      unit: m.unit,
      is_prn: Boolean(m.prn),
      prescribed_date: d.received,
      days_supply: m.days,
      ends_date: medEnd(d, m, start, life),
      remaining: m.days && !m.prn ? totalCount(m) : null,
      remind_before_end: !m.prn,
    }
  })
  const schedules = new Map<string, Record<string, unknown>>()
  const items: Record<string, unknown>[] = []
  for (const m of d.meds) {
    if (m.prn) continue
    const medStart = startOverride[m.id] ?? d.startDate
    const medLast = medEnd(d, m, medStart, life)
    for (const l of m.lines) {
      // CR-09 v4.14: 첫날 이미 지난 칸의 줄은 다음 날부터(총 횟수가 다 들어가게)
      const start = lineStart(d, m, l, medStart, life)
      // 줄마다 며칠분이 다르면(같은 약 여러 줄) 그 줄만 먼저 끝난다(A-2 schedule_item.ends_date)
      const end = endDate(start, lineDays(m, l))
      const short = end !== null && medLast !== null && end < medLast
      const k = `${lineKey(l, m.repeat)}|${start}`
      let s = schedules.get(k)
      if (!s) {
        s = {
          id: id(`schedule:${k}`),
          person_id: person,
          bundle_id: bundleId,
          slot: l.slot,
          fixed_time: l.slot ? null : l.time,
          meal: l.slot && l.slot !== 'before_breakfast' ? 'after' : l.meal,
          alert_mode: 'sound',
          starts_date: start,
          ends_date: end,
          repeat_kind: m.repeat.kind,
          repeat_n: m.repeat.n ?? null,
          repeat_weekdays: m.repeat.weekdays ?? null,
          repeat_day_from: m.repeat.from ?? null,
          repeat_day_to: m.repeat.to ?? null,
        }
        schedules.set(k, s)
      } else if (s.ends_date !== null && (end === null || end > String(s.ends_date))) {
        s.ends_date = end // 일정은 그 칸에서 가장 늦게 끝나는 약까지(약마다 끝은 medication.ends_date)
      }
      items.push({
        id: id(`item:${String(s.id)}:${m.id}`),
        person_id: person,
        schedule_id: s.id,
        medication_id: m.id,
        amount: l.amount,
        starts_date: start, // A-2: 약마다 시작(앞 처방에 이어 먹으면 그다음 날)
        // A-2: 그만 먹을 때 채움(약 떨어지는 날은 medication.ends_date). 같은 약의 짧은 줄은 그 줄 끝날(D-B3-05)
        ends_date: short ? end : null,
      })
    }
  }
  const prn = d.meds
    .filter((m) => m.prn)
    .map((m) => ({
      id: id(`prn:${m.id}`),
      person_id: person,
      medication_id: m.id,
      max_per_day: m.prn?.maxPerDay ?? null,
      received_count: m.envelopeTotal ?? null,
    }))
  return { bundle, meds, schedules: [...schedules.values()], items, prn }
}

/**
 * D-1226-53: 같은 날 같은 때에 약을 또 넣으면 일정 id가 같아 덮어쓴다 — 먼저 넣은 약의 끝날보다 짧아지지 않게
 * (끝날 없음 = 계속). 약마다 끝은 medication.ends_date가 따로 정한다
 */
export function keepLonger<T extends Record<string, unknown>>(next: T, old: Record<string, unknown> | undefined): T {
  if (!old || old.deleted_at) return next
  const a = String(old.ends_date ?? '') || null
  const b = String(next.ends_date ?? '') || null
  return b !== null && (a === null || a > b) ? { ...next, ends_date: a } : next
}

/**
 * 그날 회차의 약 목록: 약마다 기간(A-2 schedule_item.starts_date·ends_date)과 약 떨어지는 날(medication.ends_date)
 * 안의 약만. 일정은 칸의 가장 늦은 약까지 이어진다
 */
export function liveItems<T extends Row>(items: T[], meds: Row[], date: string): T[] {
  return items.filter((i) =>
    itemLiveOn(
      i,
      meds.find((m) => m.id === i.medication_id),
      date,
    ),
  )
}
