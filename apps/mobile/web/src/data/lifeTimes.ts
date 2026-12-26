import type { Store } from './store'
import { newId } from './store'
import { SLOTS5 } from './medDraft'
import { DEFAULT_LIFE_TIME, SLOT_LABEL, type Slot } from './planner'
import { joinChanges, writeLine } from './recordLines'
import { hhmm } from '../app/time'

export type LifeValue = { at: string; weekend: string | null }

/**
 * 생활 시간 저장(MN7 · X1L · 인트로 공통). 생활 시간이 기본값으로 돌아감(12/20 하늘이 폰) 수정:
 * - 저장 직전에 폰 DB를 다시 읽는다(화면이 들고 있던 목록은 동기화 전이라 비어 있을 수 있음)
 * - 같은 칸 줄이 있으면 새 줄을 만들지 않고 그 줄을 고친다. 같은 칸 줄이 둘 이상(옛 판이 폰에만 만든 줄)이면 모두 같은 값으로
 * - 칸 줄이 아예 없을 때만 새로 만든다(서버가 같은 칸이 있으면 그 줄을 고쳐 돌려줌)
 * fill: 고치지 않은 칸도 표에 없으면 기본 시각으로 채움(5칸 모두 있게)
 * by: 고친 사람(이 폰 주인). 있으면 이미 있던 칸의 시각이 바뀐 것만 대화방 기록 줄 한 줄로(명세 v4.28 #9 · 처음 채움은 줄 없음)
 */
export async function saveLifeTimes(
  store: Pick<Store, 'select' | 'write'>,
  personId: string,
  values: Partial<Record<Slot, LifeValue>>,
  fill = false,
  by?: string | null,
): Promise<void> {
  const changed: { what: string; before: string; after: string }[] = []
  const rows = (await store.select('life_time', { person_id: personId })).filter((r) => !r.deleted_at)
  for (const s of SLOTS5) {
    const same = rows.filter((r) => r.slot === s)
    const v = values[s] ?? (fill && same.length === 0 ? { at: DEFAULT_LIFE_TIME[s], weekend: null } : undefined)
    if (!v) continue
    if (same.length === 0) {
      await store.write('life_time', {
        id: newId(),
        person_id: personId,
        slot: s,
        at_time: v.at,
        weekend_time: v.weekend,
      })
      continue
    }
    const before = hhmm(String(same[0].at_time ?? ''))
    if (before && before !== hhmm(v.at)) changed.push({ what: SLOT_LABEL[s], before, after: hhmm(v.at) })
    for (const r of same) await store.write('life_time', { id: r.id, at_time: v.at, weekend_time: v.weekend })
  }
  const vals = by ? joinChanges(changed) : null
  if (vals) await writeLine(store, { person: personId, me: by, kind: 'life_time', vals })
}
