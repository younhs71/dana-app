import type { Row } from '../bridge/core'
import { localDay } from '../app/time'
import { now as nowMs } from '../app/clock'
import { stoppedMedIds } from './medPeriod'

/**
 * 남은 약 · 다음 진료 한 줄(B4 H1·H2·M6·GM6·C11): "약 5일치 남음 · 다음 진료 D-3".
 * 남은 날은 끝나는 날(ends_date)이 오늘 이후인 약 중 가장 빠른 것. 없으면 그 칸은 빠진다
 */
export function supply(
  meds: Row[],
  visits: Row[],
  today: string,
  now = nowMs(),
  bundles: Row[] = [],
  items: Row[] = [],
) {
  // D-062: 그만 먹은(보관한) 묶음의 약은 남은 양에서 뺀다
  const ended = new Set(bundles.filter((b) => b.status === 'ended').map((b) => String(b.id)))
  const stopped = stoppedMedIds(items, today) // A-2: 약 하나만 그만 먹은 것도 뺀다
  const day = (d: string) => Math.round((Date.parse(localDay(d)) - Date.parse(today)) / 86_400_000)
  const soon = meds
    .filter(
      (m) =>
        !m.deleted_at &&
        !ended.has(String(m.bundle_id)) &&
        !stopped.has(String(m.id)) &&
        m.ends_date &&
        String(m.ends_date) >= today,
    )
    .sort((a, b) => String(a.ends_date).localeCompare(String(b.ends_date)))[0]
  const visit = visits
    .filter((v) => !v.deleted_at && new Date(String(v.starts_at)).getTime() >= now - 3 * 3600_000)
    .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))[0]
  const left = soon ? day(String(soon.ends_date)) + 1 : null
  const dday = visit ? day(String(visit.starts_at)) : null
  const parts = [
    left !== null ? `약 ${left}일치 남음` : '',
    dday !== null ? `다음 진료 ${dday <= 0 ? '오늘' : `D-${dday}`}` : '',
  ].filter(Boolean)
  return { soon, left, visit, dday, line: parts.join(' · ') }
}
