import type { Row } from '../bridge/core'
import { addDays } from '../app/time'
import { endDate } from './medDraft'

interface Rw {
  select(table: string, where?: Record<string, unknown>): Promise<Row[]>
  write(table: string, row: Record<string, unknown>): Promise<unknown>
}

/** 새 약 묶음 말고 먹는 중인 다른 약봉투가 있나(SC04 '약봉투 새로' 조건, 희성님 12/13 11:52 결정) */
export async function hasOtherActiveBundle(store: Rw, person: string, bundleId: string): Promise<boolean> {
  const live = await store.select('med_bundle', { person_id: person, status: 'active' })
  return live.some((b) => b.id !== bundleId && !b.deleted_at)
}

/**
 * SC04 '오늘 저녁부터 · 내일 아침부터'(희성님 12/13 결정): 새 묶음의 시작일을 start로 옮기고 끝나는 날도 같이 옮긴다.
 * - 약(medication.ends_date '약이 떨어지는 날') = start + 며칠분 − 1, 일정 줄(schedule_item.starts_date) = start
 * - 때(dose_schedule) = start ~ 그 때 약 중 가장 늦게 떨어지는 날
 * - 지난 약(와이어프레임 SC04 '지난 약은 그 전날 끝나고'): 같은 사람의 다른 묶음에서 '새 처방으로 바꾸기'(MN33)로
 *   어제 끝낸 일정 줄 · 때는 새 약 시작 전날까지로 맞춘다(내일 아침부터면 오늘까지 먹음)
 */
export async function startBundleOn(store: Rw, person: string, bundleId: string, start: string, today: string) {
  const meds = (await store.select('medication', { bundle_id: bundleId })).filter((m) => !m.deleted_at)
  const ends = new Map<string, string | null>()
  for (const m of meds) {
    const e = m.is_prn ? null : endDate(start, Number(m.days_supply ?? 0) || null)
    ends.set(String(m.id), e)
    if (e) await store.write('medication', { id: m.id, ends_date: e })
  }
  for (const s of (await store.select('dose_schedule', { bundle_id: bundleId })).filter((x) => !x.deleted_at)) {
    const its = (await store.select('schedule_item', { schedule_id: s.id })).filter((i) => !i.deleted_at)
    const ds = its.map((i) => ends.get(String(i.medication_id)) ?? null)
    const last = ds.length && ds.every(Boolean) ? (ds as string[]).sort().reverse()[0] : null
    await store.write('dose_schedule', { id: s.id, starts_date: start, ends_date: last })
    for (const i of its) await store.write('schedule_item', { id: i.id, starts_date: start })
  }
  // 지난 약: 어제 끝낸(바꾸기) 줄을 새 약 시작 전날까지
  const yesterday = addDays(today, -1)
  const before = addDays(start, -1)
  if (before === yesterday) return
  const others = (await store.select('med_bundle', { person_id: person, status: 'active' })).filter(
    (b) => b.id !== bundleId,
  )
  for (const b of others)
    for (const s of await store.select('dose_schedule', { bundle_id: b.id })) {
      const its = await store.select('schedule_item', { schedule_id: s.id })
      for (const i of its)
        if (!i.deleted_at && String(i.ends_date ?? '') === yesterday)
          await store.write('schedule_item', { id: i.id, ends_date: before })
      if (!s.deleted_at && String(s.ends_date ?? '') === yesterday)
        await store.write('dose_schedule', { id: s.id, ends_date: before })
    }
}
