import { addDays } from '../app/time'
import type { Row } from '../bridge/core'
import { setting } from './settings'
import { todayIso, type Store } from './store'
import type { MoveCounts } from './transfers'

/** 폰 DB는 처음 500줄만 주므로 다 셀 만큼 크게 */
const ALL = 1_000_000

/** 폰이 갖고 있는 첫날. 복약 · 몸 상태 기록은 이날부터만 폰에 둔다(phone_keep_days) */
export const countSince = () => addDays(todayIso(), -setting('phone_keep_days'))

/** 이 폰에 있는 그 사람의 개수. 서버(moves.counts)와 같은 규칙으로 센다 */
export async function countMoves(store: Store, person: string, since = countSince()): Promise<MoveCounts> {
  const rows = async (table: string, keep: (r: Row) => boolean = () => true) =>
    (await store.select(table, { person_id: person }, undefined, ALL)).filter((r) => !r.deleted_at && keep(r)).length
  const [meds, doses, symptoms, visits, family] = await Promise.all([
    rows('medication'),
    rows('dose_occurrence', (r) => String(r.local_date) >= since && (r.status === 'taken' || r.status === 'not_taken')),
    rows('symptom_record', (r) => String(r.local_date) >= since),
    rows('visit'),
    rows('care_link', (r) => r.guardian_id !== r.person_id),
  ])
  return { meds, doses, symptoms, visits, family }
}
