import { lastedText } from './lasted'
import type { Row } from '../bridge/core'
import type { Store } from './store'
import { hasSheetItems, SHEET_QUESTION, SHEET_RECORD } from './sheetItems'
import { localDay, sev } from '../app/time'
import { nowDate } from '../app/clock'

/**
 * X7 내 기록 내보내기(FR-RPT-005). 이 폰 사본에서 한 사람의 기록만 모은다(서버로 보내지 않음).
 * JSON: 표마다 줄 그대로(동기화 칸 빼고). CSV: 사람이 읽는 한 표(날 · 시각 · 종류 · 내용 · 누가).
 */
export const EXPORT_TABLES = [
  'person',
  'med_bundle',
  'medication',
  'dose_schedule',
  'schedule_item',
  'prn_rule',
  'med_change',
  'med_pause',
  'med_pause_time',
  'dose_occurrence',
  'dose_exception',
  'prn_dose',
  'symptom_place',
  'symptom_record',
  'no_symptom_day',
  'health_log',
  'visit',
  'visit_sheet',
  'visit_sheet_record',
  'visit_sheet_question',
] as const

const DROP = new Set(['seq', 'version', 'updated_device', 'deleted_at', 'name_idx', 'registry_idx', 'photo_key'])

function clean(r: Row): Record<string, unknown> {
  return Object.fromEntries(Object.entries(r).filter(([k]) => !DROP.has(k)))
}

export async function collect(store: Store, person: string): Promise<Record<string, Record<string, unknown>[]>> {
  const out: Record<string, Record<string, unknown>[]> = {}
  const items = await hasSheetItems(store)
  for (const t of EXPORT_TABLES) {
    // 옛 APK에는 진료 한 장 표 두 개가 없다 → 나머지만 내보낸다
    if (!items && (t === SHEET_RECORD || t === SHEET_QUESTION)) continue
    const where = t === 'person' ? { id: person } : { person_id: person }
    out[t] = (await store.select(t, where, undefined, 100000)).filter((r) => !r.deleted_at).map(clean)
  }
  return out
}

export function toJson(data: Record<string, unknown[]>, now = nowDate()): string {
  return JSON.stringify({ app: 'dana', exported_at: now.toISOString(), tables: data }, null, 2)
}

const STATUS: Record<string, string> = {
  taken: '먹었어요',
  not_taken: '안 먹었어요',
  postponed: '미룸',
  no_record: '기록 없음',
}
const VIA: Record<string, string> = {
  self: '본인',
  guardian: '가족이 대신',
  child_phone: '아이 폰',
  night_close: '밤 정리',
}

function cell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v)
  // 엑셀이 수식으로 읽지 않게(=, +, -, @로 시작하면 앞에 ')
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

const time = (iso: unknown) => (iso ? new Date(String(iso)).toTimeString().slice(0, 5) : '')

/** 사람이 읽는 CSV: 약 기록 · 필요할 때 약 · 아픈 곳 · 몸·물·잠 · 진료. 날 → 시각 순 */
export function toCsv(data: Record<string, Record<string, unknown>[]>): string {
  const bundles = new Map((data.med_bundle ?? []).map((b) => [b.id, String(b.name ?? '')]))
  const meds = new Map((data.medication ?? []).map((m) => [m.id, String(m.name ?? '')]))
  const lines: string[][] = []
  for (const o of data.dose_occurrence ?? [])
    lines.push([
      String(o.local_date),
      time(o.taken_at ?? o.planned_at),
      '약',
      `${bundles.get(o.bundle_id) ?? ''} · ${STATUS[String(o.status)] ?? String(o.status)}`,
      VIA[String(o.entered_via)] ?? '',
    ])
  for (const d of data.prn_dose ?? [])
    lines.push([
      localDay(d.taken_at),
      time(d.taken_at),
      '필요할 때 약',
      meds.get(d.medication_id) ?? '',
      VIA[String(d.entered_via)] ?? '',
    ])
  for (const r of data.symptom_record ?? [])
    lines.push([
      String(r.local_date),
      time(r.started_at),
      '아픈 곳',
      `${String(r.place_name ?? '')} · 세기 ${sev(r).replace('세기 ', '')}${r.duration_min ? ` · ${lastedText(r.duration_min)}` : ''}${r.memo ? ` · ${String(r.memo)}` : ''}`,
      VIA[String(r.entered_via)] ?? '',
    ])
  for (const n of data.no_symptom_day ?? [])
    lines.push([String(n.local_date), '', '아픈 곳', '없었어요', VIA[String(n.entered_via)] ?? ''])
  for (const h of data.health_log ?? [])
    lines.push([
      String(h.local_date),
      time(h.at),
      h.kind === 'body' ? '몸 상태' : h.kind === 'water' ? '물(잔)' : '잠(분)',
      String(h.value),
      VIA[String(h.entered_via)] ?? '',
    ])
  for (const v of data.visit ?? [])
    lines.push([
      localDay(v.starts_at),
      time(v.starts_at),
      '진료',
      [v.hospital, v.dept, v.memo].filter(Boolean).map(String).join(' · '),
      '',
    ])
  for (const q of data.visit_sheet_question ?? [])
    lines.push([localDay(q.added_at), time(q.added_at), '의사에게 물어볼 것', String(q.body ?? ''), ''])
  lines.sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]))
  // 엑셀이 한글을 깨뜨리지 않게 BOM
  return '﻿' + [['날', '시각', '종류', '내용', '누가'], ...lines].map((l) => l.map(cell).join(',')).join('\r\n')
}
