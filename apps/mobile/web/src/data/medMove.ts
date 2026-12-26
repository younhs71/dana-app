import type { Row } from '../bridge/core'
import { now as nowMs } from '../app/clock'
import { addDays, localToDate } from '../app/time'
import { endIfEmpty, itemPeriodFrom } from './medPeriod'
import { cellKey, cellOf, type Cell } from './pauses'
import { runsOn, type ScheduleRow } from './planner'
import { newId, type Store } from './store'

/**
 * M7 '끌어서 다른 묶음으로': 약 하나를 다른 시간 묶음(아침 → 저녁)으로 옮긴다.
 * - 지난 기록은 그대로: 옛 일정 줄은 끝나는 날만 넣고(지우지 않음), 옮긴 날부터 새 일정 줄로 먹는다.
 * - 같은 처방 묶음에 옮길 시각 · 식전후 · 도는 날이 같은 일정이 있으면 거기에, 없으면 지금 일정을 본떠 새로 만든다.
 * - 식전 · 식후는 바꾸지 않는다(약마다 받은 안내라서).
 */

/** 옮길 수 있는 반복인가. 'n주마다 여러 요일' · '며칠 먹고 며칠 쉬기'는 시작 날에 매여 있어 날을 나누면 먹는 날이 틀어진다 */
export function canMove(s: Row): boolean {
  if (s.repeat_kind === 'cycle_days') return false
  if (s.repeat_kind !== 'every_n_weeks') return true
  const days = Number(s.repeat_weekdays ?? 0)
  return (days & (days - 1)) === 0
}

/** from부터 이 일정이 처음 도는 날(반복의 박자를 지키려고 새 일정은 이날 시작). 없으면 from */
function firstRun(s: Row, from: string): string {
  for (let i = 0; i < 400; i++) if (runsOn(s as unknown as ScheduleRow, addDays(from, i))) return addDays(from, i)
  return from
}

/** 앞으로 도는 날이 같은 일정인가(이틀에 한 번이면 날짜까지) */
function sameDays(a: Row, b: Row, from: string): boolean {
  if ((a.ends_date ?? null) !== (b.ends_date ?? null) || String(b.starts_date) > from) return false
  for (let i = 0; i < 84; i++) {
    const d = addDays(from, i)
    if (runsOn(a as unknown as ScheduleRow, d) !== runsOn(b as unknown as ScheduleRow, d)) return false
  }
  return true
}

/**
 * 옮긴 묶음으로 먹기 시작하는 날. 오늘 것을 아직 안 적었고 두 시각이 모두 남았으면 오늘,
 * 아니면 내일(오늘 두 번 먹으라고 하거나 오늘 몫이 사라지지 않게)
 */
export async function moveFrom(
  store: Pick<Store, 'doses'>,
  person: string,
  scheduleId: string,
  fromTime: string,
  toTime: string,
  today: string,
): Promise<string> {
  const left = (t: string) => localToDate(`${today}T${t}:00`).getTime() > nowMs()
  const d = (await store.doses(today, person)).find((x) => x.scheduleId === scheduleId)
  return !d?.status && left(fromTime) && left(toTime) ? today : addDays(today, 1)
}

export async function moveMed(
  store: Store,
  o: { person: string; medId: string; itemIds: string[]; to: Cell; from: string },
): Promise<void> {
  const where = { person_id: o.person }
  const meds = await store.select('medication', where)
  for (const itemId of o.itemIds) {
    // 앞 약이 만든 새 일정에 이어서 들어가도록 약마다 다시 읽는다
    const items = await store.select('schedule_item', where)
    const schedules = await store.select('dose_schedule', where)
    const it = items.find((i) => i.id === itemId)
    const s = schedules.find((x) => x.id === it?.schedule_id)
    if (!it || !s) continue
    const period = itemPeriodFrom(it, o.from)
    const start = firstRun(
      s,
      s.starts_date && String(s.starts_date) > period.starts_date ? String(s.starts_date) : period.starts_date,
    )
    const there = schedules.find(
      (x) =>
        !x.deleted_at &&
        x.bundle_id === s.bundle_id &&
        cellKey(cellOf(x)) === cellKey(o.to) &&
        (x.meal ?? 'any') === (s.meal ?? 'any') &&
        sameDays(s, x, start),
    )
    // 새 줄 먼저, 옛 줄 나중에: 서버는 열린 줄이 하나도 없는 순간을 '그만 먹음'으로 적는다
    let sid = there ? String(there.id) : ''
    if (!sid) {
      sid = newId()
      await store.write('dose_schedule', {
        id: sid,
        person_id: o.person,
        bundle_id: s.bundle_id,
        slot: o.to.slot,
        fixed_time: o.to.fixed_time,
        meal: s.meal ?? 'any',
        alert_mode: s.alert_mode ?? 'sound',
        starts_date: start,
        ends_date: s.ends_date ?? null,
        repeat_kind: s.repeat_kind ?? 'daily',
        repeat_n: s.repeat_n ?? null,
        repeat_weekdays: s.repeat_weekdays ?? null,
        repeat_day_from: s.repeat_day_from ?? null,
        repeat_day_to: s.repeat_day_to ?? null,
      })
    }
    await store.write('schedule_item', {
      id: newId(),
      person_id: o.person,
      schedule_id: sid,
      medication_id: o.medId,
      amount: it.amount ?? null,
      ...period,
    })
    const last = addDays(o.from, -1)
    await store.write('schedule_item', { id: it.id, ends_date: last })
    await endIfEmpty(store, String(s.id), o.medId, last, items, schedules, meds)
  }
}
