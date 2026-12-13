import type { Row } from '../bridge/core'
import { endsOnOf } from './scenarioRun'
import { stoppedMedIds } from './medPeriod'

/**
 * SC15 '약이 끝나 가요' 카드 아래 한 줄(와이어프레임 B4 v4.5 SC15): "12월 7일까지 · 처방 14일분".
 * 그 묶음에서 끝나는 날을 알리는 약(필요할 때 약 · 알림 끈 약 · 지운 약 빼고) 중 가장 먼저 끝나는 약 기준.
 * 문구는 서버 scenario_def 그대로 두고, 이 줄은 폰이 약 표에서 그때그때 읽는다(약을 고치면 줄도 바뀜).
 */
export function sc15Line(meds: Row[], bundleId: string, items: Row[] = [], today = ''): string | null {
  // A-2: 약 하나만 그만 먹은 약은 뺀다(SC15 알림 고르기와 같은 규칙)
  const stopped = today ? stoppedMedIds(items, today) : new Set<string>()
  let best: { ends: string; days: number } | null = null
  for (const m of meds) {
    if (String(m.bundle_id) !== bundleId || m.deleted_at || m.is_prn || m.remind_before_end === false) continue
    if (stopped.has(String(m.id))) continue
    const ends = endsOnOf(m)
    if (!ends) continue
    if (!best || ends < best.ends) best = { ends, days: Number(m.days_supply ?? 0) }
  }
  if (!best) return null
  const date = `${Number(best.ends.slice(5, 7))}월 ${Number(best.ends.slice(8, 10))}일까지`
  return best.days > 0 ? `${date} · 처방 ${best.days}일분` : date
}
