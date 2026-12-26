import { notYet, WORD3, scored } from '../app/time'
import { now as nowMs } from '../app/clock'
import type { Row } from '../bridge/core'
import type { PickLine } from './sheetItems'

/**
 * 진료 때 보여 줄 한 장(X9, FR-VIS-003·004). 순서: 아픈 곳 먼저 → 약 → 눈여겨볼 기록 → 물어볼 것 → 적은 이.
 * Q-29 확인 전: 숫자를 나란히 두고 '좋아졌어요/나빠졌어요' 같은 판단 말은 쓰지 않는다.
 */
export interface PlaceLine {
  placeId: string
  name: string
  days: number // 기록이 있는 날 수
  times: number // 기록 수
  top: number // 가장 센 세기(1~5), 세기 모름만 있으면 0
  topWord?: string // 가장 센 기록의 고른 말(아이 · 어르신 3단계면 말로 보임)
  last: string // 마지막 날
}

export { isWord3 } from '../app/time'

/** 한 장 '가장 셀 때': 세기 모름만 있으면 '모름', 3단계 척도는 말, 그 밖은 '심함 3/5' */
export function topText(p: { top: number; topWord?: string }): string {
  if (!p.top) return '모름'
  if (p.topWord && WORD3[p.topWord]) return WORD3[p.topWord]
  return scored(p.top)
}

export interface MedLine {
  bundleId: string
  name: string
  taken: number
  notTaken: number
  none: number // 기록이 없는 회차(미룸 포함, 시각이 지난 것만)
  later: number // D-034 아직 오지 않은 회차(오늘 남음)
  /** D-093: 묶음 중 일부만 먹은 회차(taken에는 넣지 않음)와 안 먹은 약 이름별 횟수 */
  partial?: number
  missed?: Record<string, number>
}

export interface Sheet {
  from: string
  to: string
  places: PlaceLine[]
  meds: MedLine[]
  noSymptomDays: number
  /** others: 대신 적은 사람 id · late: 나중에 적은 약 회차 */
  writers: { self: number; guardian: number; others: string[]; late: number }
}

const inRange = (d: unknown, from: string, to: string) => typeof d === 'string' && d >= from && d <= to

export function summarize(
  input: {
    /** D-034: 오늘 회차(store.doses). 아직 서버·폰 기록에 없는 오늘 회차도 '오늘 남음'·'기록 없음'으로 센다 */
    today?: { id: string; bundleId: string; plannedAt: string; status: unknown; movedAt: string | null; date: string }[]
    records: Row[]
    noSymptom: Row[]
    occurrences: Row[]
    bundles: Row[]
    person: string
    /** D-093: 약별 예외(dose_exception)와 약 이름(medication) */
    exceptions?: Row[]
    medications?: Row[]
    placeIds?: string[] // 고른 곳만(비우면 전부)
  },
  from: string,
  to: string,
  at: number = nowMs(),
): Sheet {
  const recs = input.records.filter(
    (r) =>
      !r.deleted_at &&
      inRange(r.local_date, from, to) &&
      (!input.placeIds?.length || input.placeIds.includes(String(r.place_id))),
  )
  const byPlace = new Map<string, PlaceLine & { dates: Set<string> }>()
  for (const r of recs) {
    const id = String(r.place_id)
    const p = byPlace.get(id) ?? {
      placeId: id,
      name: String(r.place_name ?? ''),
      days: 0,
      times: 0,
      top: 0,
      last: '',
      dates: new Set<string>(),
    }
    p.times += 1
    if (Number(r.severity ?? 0) > p.top) {
      p.top = Number(r.severity ?? 0)
      p.topWord = r.severity_word ? String(r.severity_word) : undefined
    }
    p.dates.add(String(r.local_date))
    p.last = String(r.local_date) > p.last ? String(r.local_date) : p.last
    byPlace.set(id, p)
  }
  const places = [...byPlace.values()]
    .map(({ dates, ...p }) => ({ ...p, days: dates.size }))
    .sort((a, b) => b.days - a.days || b.top - a.top || a.name.localeCompare(b.name))

  const byBundle = new Map<string, MedLine>()
  // D-093: 먹었어요 회차에 약별 예외가 있으면 '일부만'으로 따로 세고, 안 먹은 약 이름을 모음
  const skipped = (input.exceptions ?? []).filter((e) => !e.deleted_at)
  const tally = (m: MedLine, occurrenceId: string) => {
    const miss = skipped.filter((e) => e.occurrence_id === occurrenceId)
    if (!miss.length) {
      m.taken += 1
      return
    }
    m.partial = (m.partial ?? 0) + 1
    m.missed = m.missed ?? {}
    for (const e of miss) {
      const name = String(input.medications?.find((x) => x.id === e.medication_id)?.name ?? '약')
      m.missed[name] = (m.missed[name] ?? 0) + 1
    }
  }
  for (const o of input.occurrences) {
    if (o.deleted_at || !inRange(o.local_date, from, to)) continue
    const id = String(o.bundle_id)
    const m = byBundle.get(id) ?? {
      bundleId: id,
      name: String(input.bundles.find((b) => b.id === id)?.name ?? '약'),
      taken: 0,
      notTaken: 0,
      none: 0,
      later: 0,
    }
    if (o.status === 'taken') tally(m, String(o.id))
    else if (o.status === 'not_taken') m.notTaken += 1
    else if (notYet(o as Parameters<typeof notYet>[0], at)) m.later += 1
    else m.none += 1
    byBundle.set(id, m)
  }
  // D-034(R3): 아직 오지 않은 오늘 회차는 기록 줄(dose_occurrence)이 없을 수 있음 → 오늘 회차 목록에서 더함
  const seen = new Set(input.occurrences.filter((o) => !o.deleted_at).map((o) => String(o.id)))
  for (const d of input.today ?? []) {
    if (seen.has(d.id) || !inRange(d.date, from, to)) continue
    const m = byBundle.get(d.bundleId) ?? {
      bundleId: d.bundleId,
      name: String(input.bundles.find((b) => b.id === d.bundleId)?.name ?? '약'),
      taken: 0,
      notTaken: 0,
      none: 0,
      later: 0,
    }
    if (d.status === 'taken') tally(m, d.id)
    else if (d.status === 'not_taken') m.notTaken += 1
    else if (notYet(d as Parameters<typeof notYet>[0], at)) m.later += 1
    else m.none += 1
    byBundle.set(d.bundleId, m)
  }

  let self = 0
  let guardian = 0
  const others = new Set<string>()
  for (const r of [...recs, ...input.occurrences.filter((o) => inRange(o.local_date, from, to) && o.entered_by)]) {
    if (r.entered_by === input.person) self += 1
    else {
      guardian += 1
      others.add(String(r.entered_by))
    }
  }
  const late = input.occurrences.filter((o) => !o.deleted_at && o.late_entry && inRange(o.local_date, from, to)).length
  return {
    from,
    to,
    places,
    meds: [...byBundle.values()].sort((a, b) => a.name.localeCompare(b.name)),
    // D-084: 아픈 곳을 적은 날은 '없었던 날'로 세지 않음
    noSymptomDays: new Set(
      input.noSymptom
        .filter((n) => inRange(n.local_date, from, to) && !recs.some((r) => r.local_date === n.local_date))
        .map((n) => n.local_date),
    ).size,
    writers: { self, guardian, others: [...others], late },
  }
}

/** D-093: " · 일부만 1(Mexa 안 먹음 1)" */
export function partialText(m: MedLine): string {
  if (!m.partial) return ''
  const miss = Object.entries(m.missed ?? {})
    .map(([n, c]) => `${n} 안 먹음 ${c}`)
    .join(' · ')
  return ` · 일부만 ${m.partial}${miss ? `(${miss})` : ''}`
}

/** 공유용 글(PDF가 안 되는 곳에서). 이름·병원은 넣지 않는다 */
export function sheetText(
  s: Sheet,
  md: (d: string) => string,
  picks: PickLine[] = [],
  questions: string[] = [],
): string {
  const lines = [`${md(s.from)} ~ ${md(s.to)}`, '', '[아픈 곳]']
  if (!s.places.length) lines.push('기록 없음')
  for (const p of s.places) lines.push(`${p.name}: ${p.days}일 · ${p.times}번 · 가장 셀 때 ${topText(p)}`)
  if (s.noSymptomDays) lines.push(`아픈 곳 없었던 날 ${s.noSymptomDays}일`)
  lines.push('', '[약]')
  if (!s.meds.length) lines.push('기록 없음')
  for (const m of s.meds)
    lines.push(
      `${m.name}: 먹음 ${m.taken}${partialText(m)} · 안 먹음 ${m.notTaken} · 기록 없음 ${m.none}` +
        (m.later ? ` · 오늘 남음 ${m.later}` : ''),
    )
  if (picks.length) lines.push('', '[눈여겨볼 기록]')
  for (const p of picks)
    lines.push([md(p.date), p.what, p.when, p.memo && `메모: ${p.memo}`].filter(Boolean).join(' · '))
  if (questions.length) lines.push('', '[의사에게 물어볼 것]', ...questions.map((q) => `- ${q}`))
  lines.push('', `[적은 이] 직접 ${s.writers.self} · 보호자 ${s.writers.guardian}`)
  return lines.join('\n')
}
