import { useMemo } from 'react'
import { useRelationName, useRows, useWriterName, useApp } from '../app/context'
import { josa } from '../app/josa'
import { hhmm } from '../app/time'
import type { Dose, Row } from '../bridge/core'
import { todayIso } from '../data/store'
import { joinDoses, partsOf } from '../data/twins'
import { Say } from '../ui/yeonami'
import { byPlanned, PillIcon, slotName } from './Dose'

/** ids: 이 줄이 대표하는 회차들(같은 시각 두 처방이면 둘) */
export type Past = { dose: Dose; row: Row; partial: boolean; ids: string[] }

/** 대화방이 읽는 회차 기록의 가장 많은 수(하루 9회차로 3주쯤) */
const PAST_DOSES = 200

/** 대화방이 쓰는 회차 기록(최근 것부터). 오늘 줄 · 지난 답 · '기록이 아직 없어요' 거르기가 한 번 읽은 것을 같이 쓴다(D-1226-87) */
export const useRoomOccurrences = (person: string | null): Row[] =>
  useRows('dose_occurrence', person ? { person_id: person } : null, 'planned_at desc', PAST_DOSES)

/**
 * D-1231-01: 지난 날에 답한 약(보관 기간 X16 안). 방은 오늘 회차만 읽어서, 날이 바뀌면 '먹었어요'가 사라지고
 * 가족에게 간 '기록이 아직 없어요'만 남았다. 답하지 않은 회차는 넣지 않는다(고치기는 지난 기록에서).
 */
export function usePastDoses(person: string | null, rows: Row[], since: string): Past[] {
  const where = person ? { person_id: person } : null
  const plans = useRows('dose_schedule', where)
  const skipped = useRows('dose_exception', where)
  const today = todayIso()
  return useMemo(() => pastDoses(rows, plans, skipped, since, today), [rows, plans, skipped, since, today])
}

export function pastDoses(rows: Row[], plans: Row[], skipped: Row[], since: string, today: string): Past[] {
  const planOf = new Map(plans.map((s) => [s.id, s]))
  const part = new Set(skipped.filter((e) => !e.deleted_at).map((e) => String(e.occurrence_id)))
  const answered = rows.filter((o) => {
    const day = String(o.local_date ?? '').slice(0, 10)
    return !o.deleted_at && (o.status === 'taken' || o.status === 'not_taken') && day >= since && day < today
  })
  const rowOf = new Map(answered.map((o) => [String(o.id), o]))
  const doses = answered.map((row): Dose => {
    const plan = planOf.get(String(row.schedule_id))
    return {
      id: String(row.id),
      scheduleId: String(row.schedule_id),
      bundleId: String(row.bundle_id ?? plan?.bundle_id ?? ''),
      slot: (plan?.slot as Dose['slot']) ?? null,
      plannedAt: String(row.planned_at),
      quiet: false,
      status: row.status as Dose['status'],
      movedAt: null,
    }
  })
  return byPlanned(joinDoses(doses)).map((dose) => {
    const all = partsOf(dose)
    return {
      dose,
      row: rowOf.get(dose.id)!,
      partial: dose.status === 'taken' && all.some((d) => d.status === 'not_taken' || part.has(d.id)),
      ids: all.map((d) => d.id),
    }
  })
}

/** C2 모양 그대로(흐린 물음 + 내 답 · 가족 답). 고치는 단추는 없다 */
export function PastDose(props: Past) {
  const { dose, row, partial } = props
  const app = useApp()
  const writerName = useWriterName(app.person)
  const relationName = useRelationName(app.person)
  const writer = row.entered_by ? String(row.entered_by) : ''
  const mine = !writer || writer === app.me
  const byProxy = row.entered_via === 'guardian' && Boolean(writer) && writer !== app.person
  const at = dose.status === 'taken' && row.taken_at ? hhmm(String(row.taken_at)) : ''
  return (
    <>
      <Say past label={`${slotName(dose)} 물음`}>
        <div className="dose-card">
          <div className="row">
            <PillIcon />
            <strong>
              {slotName(dose)} · {hhmm(dose.plannedAt)}
            </strong>
          </div>
        </div>
      </Say>
      <div className={mine ? 'msg-row me' : 'msg-row'} data-testid="C2-past">
        <div className={mine ? 'bubble me' : 'bubble'} aria-label={`${slotName(dose)} 기록`}>
          {byProxy ? (
            <span className="sub">{mine ? '대신 적음' : `${josa(relationName(writer), '가')} 대신 적음`}</span>
          ) : (
            !mine && <span className="sub">{josa(writerName(writer), '가')} 답함</span>
          )}
          <div>
            <strong>{dose.status === 'taken' ? '먹었어요' : '안 먹어요'}</strong>
            {partial && <span className="sub"> · 일부만</span>}
          </div>
        </div>
        <span className="stamp">{at ? `${at} · ` : ''}기록됨</span>
      </div>
    </>
  )
}
