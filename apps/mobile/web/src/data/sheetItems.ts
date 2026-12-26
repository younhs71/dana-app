import { useEffect, useState } from 'react'
import type { Row } from '../bridge/core'
import { useApp } from '../app/context'
import { nowDate } from '../app/clock'
import { addDays, localDay, sev } from '../app/time'
import { WHEN, whenOf } from './history'
import { lastedText } from './lasted'
import { newId, type Store } from './store'

/**
 * 진료 한 장(X9) ③ 눈여겨볼 기록 · ④ 의사에게 물어볼 것(명세 v4.88, FR-VIS-007).
 * 어느 진료의 한 장에 나오는지는 저장하지 않는다. 넣은 때(added_at)가 '앞 진료가 끝난 뒤 ~ 이번 진료가 끝날 때'에 들면
 * 그 한 장의 것이다 → 진료 날짜를 바꾸거나 진료를 지워도 맞고, 진료가 끝나면 다음 한 장은 빈칸에서 시작한다.
 */
export const SHEET_RECORD = 'visit_sheet_record'
export const SHEET_QUESTION = 'visit_sheet_question'

/** 진료 시각부터 이만큼은 아직 그 진료(기다리는 동안 · 진료실 안에서 적는 것도 이번 한 장에) */
export const VISIT_SPAN_MS = 3 * 3600_000

export interface SheetWindow {
  after: number
  until: number
  /** 지금 넣고 적으면 이 한 장의 것이 되나(지난 진료의 한 장은 보기만) */
  open: boolean
}

const endOf = (v: Row) => new Date(String(v.starts_at)).getTime() + VISIT_SPAN_MS

/** visits: 그 사람의 진료(지운 것 빼고). visit: 보고 있는 한 장의 진료(없으면 '지금까지'의 한 장) */
export function sheetWindow(visits: Row[], visit?: Row, now = nowDate().getTime()): SheetWindow {
  const until = visit ? endOf(visit) : Infinity
  const ends = visits
    .filter((v) => !v.deleted_at && v.id !== visit?.id)
    .map(endOf)
    .filter((t) => (visit ? t < until : t < now))
  const after = Math.max(-Infinity, ...ends)
  return { after, until, open: now > after && now <= until }
}

export const inWindow = (r: Row, w: SheetWindow) => {
  const at = new Date(String(r.added_at)).getTime()
  return !r.deleted_at && at > w.after && at <= w.until
}

const ready = new WeakSet<Store>()
/** 이 폰 DB에 새 표가 있나. 옛 APK(새 화면만 받은 폰)에는 없다 → 두 칸을 숨기고 '진료 한 장에 넣기'는 한 장을 열기만 한다 */
export async function hasSheetItems(store: Store): Promise<boolean> {
  if (ready.has(store)) return true
  try {
    await store.select(SHEET_RECORD, {}, undefined, 1)
    await store.select(SHEET_QUESTION, {}, undefined, 1)
    ready.add(store)
    return true
  } catch {
    return false
  }
}

export interface SheetItems {
  ready: boolean
  picks: Row[]
  questions: Row[]
}

/** 그 사람이 넣은 것 모두(적은 순서). 어느 한 장 것인지는 inWindow로 거른다 */
export function useSheetItems(person: string | null): SheetItems {
  const { store, tick } = useApp()
  const [items, setItems] = useState<SheetItems>({ ready: false, picks: [], questions: [] })
  useEffect(() => {
    let live = true
    ;(async () => {
      if (!person || !(await hasSheetItems(store))) return
      const [picks, questions] = await Promise.all(
        // 폰 DB는 한 번에 1000줄까지 → 최근 것부터 읽고 적은 순서로 돌려놓는다
        [SHEET_RECORD, SHEET_QUESTION].map((t) => store.select(t, { person_id: person }, 'added_at desc', 1000)),
      )
      if (live) setItems({ ready: true, picks: picks.reverse(), questions: questions.reverse() })
    })().catch(() => undefined)
    return () => {
      live = false
    }
  }, [store, person, tick])
  return items
}

/** 기록을 다음 한 장에 넣는다. 이미 들어 있는 것은 그대로. 넣은 수(옛 APK는 0) */
export async function putRecords(store: Store, person: string, recordIds: string[]): Promise<number> {
  if (!(await hasSheetItems(store))) return 0
  const w = sheetWindow(await store.select('visit', { person_id: person }))
  const had = new Set(
    (await store.select(SHEET_RECORD, { person_id: person }, 'added_at desc', 1000))
      .filter((p) => inWindow(p, w))
      .map((p) => String(p.record_id)),
  )
  const fresh = [...new Set(recordIds)].filter((id) => !had.has(id))
  for (const record_id of fresh)
    await store.write(SHEET_RECORD, {
      id: newId(),
      person_id: person,
      record_id,
      added_at: nowDate().toISOString(),
    })
  return fresh.length
}

/** 두 폰에서 같은 기록을 넣어 줄이 둘이어도 모두 뺀다(기록 자체는 지우지 않는다) */
export async function takeOut(store: Store, picks: Row[], recordId: string): Promise<void> {
  for (const p of picks.filter((x) => String(x.record_id) === recordId))
    await store.write(SHEET_RECORD, { id: p.id, version: p.version }, { delete: true })
}

/**
 * 대화방 '넣어 둘게요'(SC05) · '진료 한 장에 넣기'(SC16)가 넣을 기록: 그 물음이 말한 기록만.
 * SC05 = 물은 날까지 사흘의 그 곳 기록, SC16 = 물은 날까지 14일 중 필요할 때 약을 먹은 날의 아픈 곳 기록
 */
export async function recordsOfQuestion(store: Store, m: Row): Promise<string[]> {
  const day = localDay(m.created_at)
  const where = { person_id: m.person_id }
  const within = (d: string, n: number) => d > addDays(day, -n) && d <= day
  const recs = (await store.select('symptom_record', where, 'local_date desc', 1000)).filter((r) => !r.deleted_at)
  if (m.scenario_code === 'SC05') {
    // 열쇠 'scenario:SC05:{곳 이름}:{주}'
    const key = String(m.subject_key ?? '').split('SC05:')[1] ?? ''
    const place = key.slice(0, key.lastIndexOf(':'))
    return recs.filter((r) => String(r.place_name) === place && within(String(r.local_date), 3)).map((r) => r.id)
  }
  if (m.scenario_code === 'SC16') {
    const doses = await store.select('prn_dose', where, 'taken_at desc', 1000)
    const days = new Set(doses.filter((x) => !x.deleted_at).map((x) => localDay(x.taken_at)))
    return recs.filter((r) => within(String(r.local_date), 14) && days.has(String(r.local_date))).map((r) => r.id)
  }
  return []
}

export interface PickLine {
  id: string
  date: string
  what: string
  /** '밤 · 2시간' */
  when: string
  memo: string
}

/** ③ 한 줄: 날짜 · 곳 · 세기 · 때 · 길이 · 메모. 지운 기록은 빠지고, 오래된 날부터 */
export function pickLines(picks: Row[], records: Row[], w: SheetWindow): PickLine[] {
  const ids = new Set(picks.filter((p) => inWindow(p, w)).map((p) => String(p.record_id)))
  return records
    .filter((r) => ids.has(r.id) && !r.deleted_at)
    .sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)))
    .map((r) => ({
      id: r.id,
      date: String(r.local_date),
      what: `${String(r.place_name)} · ${sev(r)}`,
      when: [WHEN[whenOf([r]).indexOf(1)], lastedText(r.duration_min)].filter(Boolean).join(' · '),
      memo: String(r.memo ?? '').trim(),
    }))
}
