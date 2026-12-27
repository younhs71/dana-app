import type { Row } from '../bridge/core'
import { addDays } from '../app/time'
import { todayIso } from './store'

/**
 * A-2(희성님 12/13 결정 '나' · 방식 1): 약마다 기간을 일정 줄(schedule_item)에 따로 둔다.
 * - schedule_item.starts_date: 이 때에 이 약을 먹기 시작한 날(null = 일정 시작과 같음)
 * - schedule_item.ends_date: 이 때에 이 약을 마지막으로 먹는 날(그만 먹기 · 새 처방으로 바꾸기, null = 약이 떨어질 때까지)
 * - medication.ends_date는 '약이 떨어지는 날'(처방일 + 며칠분, 서버 계산)로만 쓴다.
 * 알림 · 회차는 지금처럼 '때'(dose_schedule) 단위. 그 때의 약이 모두 끝나면 일정도 같은 날 끝낸다.
 */

const str = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v))

/** 그날 이 일정 줄의 약이 회차에 드는가(약 떨어진 날 지나도 빠짐) */
export function itemLiveOn(item: Row, med: Row | undefined, date: string): boolean {
  if (item.deleted_at) return false
  const from = str(item.starts_date)
  const to = str(item.ends_date)
  const out = str(med?.ends_date)
  return (!from || date >= from) && (!to || date <= to) && (!out || date <= out)
}

/**
 * 약 카드(M6 · M7)에 보일 줄: 끝난 줄과, 내일부터 다른 묶음으로 옮겨 간 줄(끝난 다음 날 같은 약의 새 줄이 시작)은 빼고,
 * 아직 시작 전인 새 줄은 넣는다 — 옮긴 약이 두 묶음에 함께 보이지 않게(D-058의 '이후 모두'와 같은 규칙).
 */
export function currentItems<T extends Row>(items: T[], today: string): T[] {
  const starts = new Set(items.filter((i) => !i.deleted_at).map((i) => `${i.medication_id}|${str(i.starts_date)}`))
  return items.filter((i) => {
    const to = str(i.ends_date)
    return !i.deleted_at && (!to || (to >= today && !starts.has(`${i.medication_id}|${addDays(to, 1)}`)))
  })
}

/** 그만 먹은 약: 일정 줄이 하나 이상 있고 모두 그만 먹은 날(ends_date)이 오늘 전 */
export function stoppedMedIds(items: Row[], today: string): Set<string> {
  const by = new Map<string, Row[]>()
  for (const i of items) {
    if (i.deleted_at) continue
    const k = String(i.medication_id)
    by.set(k, [...(by.get(k) ?? []), i])
  }
  const out = new Set<string>()
  for (const [k, list] of by) if (list.every((i) => str(i.ends_date) && String(i.ends_date) < today)) out.add(k)
  return out
}

/** 그 약을 언제까지 먹나: 일정 줄 끝(가장 늦은 것)과 약 떨어지는 날 중 이른 날. 둘 다 없으면 null */
export function medLastDay(med: Row, items: Row[]): string | null {
  const its = items.filter((i) => !i.deleted_at && i.medication_id === med.id)
  const ends = its.map((i) => str(i.ends_date))
  const stop = its.length && ends.every(Boolean) ? (ends as string[]).sort().reverse()[0] : null
  const out = str(med.ends_date)
  if (stop && out) return stop < out ? stop : out
  return stop ?? out
}

interface Writer {
  write(table: string, row: Record<string, unknown>): Promise<unknown>
}

/**
 * 약 하나를 그만 먹기(M9 · MN33): 그 약의 일정 줄만 last(그날 포함)까지. 같은 때의 다른 약 · 알림 시각은 그대로.
 * 그 때에 남은 약이 없으면 일정도 last까지(빈 알림이 오지 않게).
 */
export async function stopMed(
  store: Writer,
  medId: string,
  last: string,
  items: Row[],
  schedules: Row[],
  meds: Row[],
): Promise<void> {
  const mine = items.filter((i) => !i.deleted_at && i.medication_id === medId)
  for (const i of mine) {
    if (str(i.ends_date) && String(i.ends_date) <= last) continue
    await store.write('schedule_item', { id: i.id, ends_date: last })
  }
  for (const sid of new Set(mine.map((i) => String(i.schedule_id))))
    await endIfEmpty(store, sid, medId, last, items, schedules, meds)
}

/** 그 약(medId)을 뺀 뒤 last 다음 날부터 먹을 약이 없는 일정은 last까지로 끝낸다(빈 알림이 오지 않게) */
export async function endIfEmpty(
  store: Writer,
  sid: string,
  medId: string,
  last: string,
  items: Row[],
  schedules: Row[],
  meds: Row[],
): Promise<void> {
  const s = schedules.find((x) => x.id === sid)
  if (!s || (str(s.ends_date) && String(s.ends_date) <= last)) return
  const after = addDays(last, 1)
  const alive = items
    .filter((i) => i.schedule_id === sid && i.medication_id !== medId)
    .some((i) =>
      itemLiveOrLater(
        i,
        meds.find((m) => m.id === i.medication_id),
        after,
      ),
    )
  if (!alive) await store.write('dose_schedule', { id: sid, ends_date: last })
}

/** date 이후 하루라도 회차에 들 수 있는가 */
function itemLiveOrLater(item: Row, med: Row | undefined, date: string): boolean {
  if (item.deleted_at) return false
  const to = str(item.ends_date)
  const out = str(med?.ends_date)
  return (!to || to >= date) && (!out || out >= date)
}

/** '이후 모두'로 일정을 나눌 때 새 일정 줄의 약별 기간(시작은 from 이후, 그만 먹는 날은 그대로) */
export function itemPeriodFrom(item: Row, from: string): { starts_date: string; ends_date: string | null } {
  const start = str(item.starts_date)
  return { starts_date: start && start > from ? start : from, ends_date: str(item.ends_date) }
}

/**
 * D-1226-54: 일정 하나에 다른 묶음 약이 들 수 있다. 오늘부터의 약 목록에서는 그만 먹는 · 쉬는 묶음의 약을 뺀다
 * (모두 빠지면 그대로 — 지난 기록이 비지 않게)
 */
export function askedItems<T extends Row>(items: T[], meds: Row[], bundles: Row[], pauses: Row[], date: string): T[] {
  if (date < todayIso()) return items
  const off = new Set(bundles.filter((b) => b.status && b.status !== 'active').map((b) => b.id))
  for (const p of pauses)
    if (!p.deleted_at && p.bundle_id && String(p.starts_date) <= date && date <= String(p.ends_date))
      off.add(String(p.bundle_id))
  const kept = items.filter((i) => !off.has(String(meds.find((m) => m.id === i.medication_id)?.bundle_id)))
  return kept.length ? kept : items
}

export type BundleSchedule = Row & { shared: boolean; own: Row[] }

/**
 * D-1226-54: 이 묶음이 보는 일정 = 제 일정 + 제 약이 든 다른 묶음의 일정. 함께 쓰는 일정(shared)의 끝날은
 * 제 약 줄이 모두 끝난 날(하나라도 안 끝났으면 일정의 끝날)
 */
export function bundleSchedules(bundleId: string, schedules: Row[], items: Row[], meds: Row[]): BundleSchedule[] {
  const mine = new Set(meds.filter((m) => m.bundle_id === bundleId).map((m) => m.id))
  const live = items.filter((i) => !i.deleted_at)
  return schedules.flatMap<BundleSchedule>((s) => {
    const here = live.filter((i) => i.schedule_id === s.id)
    const own = here.filter((i) => mine.has(String(i.medication_id)))
    if (s.bundle_id !== bundleId && !own.length) return []
    const shared = here.some((i) => meds.some((m) => m.id === i.medication_id && m.bundle_id !== bundleId))
    if (!shared) return [{ ...s, shared, own }]
    const ends = own.map((i) => str(i.ends_date))
    const last = ends.length && ends.every(Boolean) ? ends.sort().reverse()[0] : null
    const whole = str(s.ends_date)
    return [{ ...s, ends_date: last && (!whole || last < whole) ? last : (s.ends_date ?? null), shared, own }]
  })
}
