import type { Row } from '../bridge/core'
import { ampmLabel } from '../app/timePick'
import { addDays } from '../app/time'
import { SLOT_LABEL, type Slot } from './planner'
import { newId, type Store } from './store'

/**
 * M10 알림 쉬기의 두 표(데이터 사전 v4.35)를 한 모양으로 다룬다.
 * - med_pause: 모든 약(bundle_id 없음) · 처방 묶음 하나(이전 판에서 만든 줄 — 끝날 때까지 그대로 쉰다)
 * - med_pause_time: 시간 묶음(아침 · 저녁 같은 생활 시간 칸, 또는 직접 정한 시각)
 */
export type Pause = Row & { table: 'med_pause' | 'med_pause_time' }

/** 시간 묶음 하나: 생활 시간 칸이거나 직접 시각(HH:MM) */
export interface Cell {
  slot: Slot | null
  fixed_time: string | null
}

export const cellOf = (r: Row): Cell => ({
  slot: (r.slot as Slot | null | undefined) ?? null,
  fixed_time: r.slot || !r.fixed_time ? null : String(r.fixed_time).slice(0, 5),
})
export const cellKey = (c: Cell): string => c.slot ?? c.fixed_time ?? ''

/** '아침' · 직접 시각은 '오후 1:30' */
export const cellWord = (c: Cell): string => (c.slot ? SLOT_LABEL[c.slot] : c.fixed_time ? ampmLabel(c.fixed_time) : '')
export const cellName = (c: Cell): string => `${cellWord(c)} 묶음`

/** 쉬는 것의 이름: '모든 약' · '아침 묶음' · 처방 묶음 이름 */
export function pauseName(p: Pause, bundles: Row[]): string {
  if (p.table === 'med_pause_time') return cellName(cellOf(p))
  return p.bundle_id ? String(bundles.find((b) => b.id === p.bundle_id)?.name ?? '약') : '모든 약'
}

/** 지금 먹는 묶음의 살아 있는 일정에서 서로 다른 시간 묶음(시각 순) */
export function liveCells(schedules: Row[], activeBundles: Set<string>, today: string, life: Row[]): Cell[] {
  const at = (c: Cell) => c.fixed_time ?? String(life.find((l) => l.slot === c.slot)?.at_time ?? '')
  const out = new Map<string, Cell>()
  for (const s of schedules) {
    if (s.deleted_at || !activeBundles.has(String(s.bundle_id))) continue
    if (s.ends_date && String(s.ends_date) < today) continue
    const c = cellOf(s)
    if (cellKey(c)) out.set(cellKey(c), c)
  }
  return [...out.values()].sort((a, b) => at(a).localeCompare(at(b)))
}

/** 그만 쉬기: 오늘 시작한 쉬기는 지우고, 지난날부터 쉰 것은 어제로 끝냄(쉰 기록은 진료 한 장에 남음) */
export async function endPause(store: Pick<Store, 'write'>, p: Pause, today: string): Promise<void> {
  if (String(p.starts_date) >= today) await store.write(p.table, { id: p.id }, { delete: true })
  else await store.write(p.table, { id: p.id, ends_date: addDays(today, -1) })
}

/**
 * M7에서 시간 묶음의 시각을 바꾸면 그 묶음의 쉬기도 새 시각을 따라간다(안 그러면 쉬는 중인데 새 시각에 알람이 울린다).
 * 옛 칸에 남은 일정이 있으면 옛 쉬기는 그대로 둔다. 이 표를 모르는 옛 앱에서는 쉬기 자체가 없으니 할 일이 없다.
 */
export async function movePauses(
  store: Pick<Store, 'select' | 'write'>,
  person: string,
  from: Cell[],
  toTime: string,
  today: string,
): Promise<void> {
  const rows = await store.select('med_pause_time', { person_id: person }).catch(() => [] as Row[])
  const schedules = await store.select('dose_schedule', { person_id: person })
  for (const key of new Set(from.map(cellKey))) {
    if (key === toTime) continue
    const live = rows.filter((r) => !r.deleted_at && cellKey(cellOf(r)) === key && String(r.ends_date) >= today)
    const left = schedules.some(
      (s) => !s.deleted_at && cellKey(cellOf(s)) === key && (!s.ends_date || String(s.ends_date) > today),
    )
    for (const r of live) {
      await store.write('med_pause_time', {
        id: newId(),
        person_id: person,
        slot: null,
        fixed_time: toTime,
        starts_date: String(r.starts_date) > today ? r.starts_date : today,
        ends_date: r.ends_date,
        reason: r.reason ?? null,
      })
      if (!left) await endPause(store, { ...r, table: 'med_pause_time' }, today)
    }
  }
}
