/**
 * M7 '이후 모두'(명세 v4.114, D-056 · D-1226-71). 오늘 약에 아직 답하지 않았고(답 없음 · 미룸) 새 시각이 아직 남았으면
 * 오늘 것부터 옮긴다. 이미 적었거나 새 시각이 지났으면 오늘까지는 그대로 두고 내일부터의 새 일정으로 나눈다.
 */
import { now as nowMs } from '../app/clock'
import { addDays, minutesUntil } from '../app/time'
import type { Row } from '../bridge/core'
import { itemPeriodFrom } from './medPeriod'
import { newId, todayIso, type Store } from './store'

/** 오늘(또는 그날) 그 시각까지 남은 분. 1보다 작으면 지난 시각 */
export const minutesTo = (day: string, time: string) => minutesUntil(new Date(`${day}T${time}:00`).getTime(), nowMs())

/** 이 일정의 시각을 바꾼다. 돌려주는 값은 언제부터 바뀌었는지 */
export async function moveFromNow(
  store: Pick<Store, 'doses' | 'answer' | 'select' | 'write'>,
  person: string,
  s: Row,
  time: string,
): Promise<'today' | 'tomorrow'> {
  const today = todayIso()
  const d = (await store.doses(today, person)).find((x) => x.scheduleId === s.id)
  const left = minutesTo(today, time)
  if (!d || ((d.status === null || d.status === 'postponed') && left >= 1)) {
    await store.write('dose_schedule', { id: s.id, slot: null, fixed_time: time })
    // 미룬 회차는 '미룬 때'에 울리므로 그 때도 새 시각으로
    if (d?.status === 'postponed') await store.answer(d.id, 'later', { minutes: left, personId: person })
    return 'today'
  }
  const tomorrow = addDays(today, 1)
  await store.write('dose_schedule', { id: s.id, ends_date: today })
  const id = newId()
  await store.write('dose_schedule', {
    person_id: person,
    id,
    bundle_id: s.bundle_id,
    slot: null,
    fixed_time: time,
    meal: s.meal ?? 'any',
    alert_mode: s.alert_mode ?? 'sound',
    starts_date: tomorrow,
    ends_date: s.ends_date && String(s.ends_date) >= tomorrow ? s.ends_date : null,
    repeat_kind: s.repeat_kind ?? 'daily',
    repeat_n: s.repeat_n ?? null,
    repeat_weekdays: s.repeat_weekdays ?? null,
    repeat_day_from: s.repeat_day_from ?? null,
    repeat_day_to: s.repeat_day_to ?? null,
  })
  // 방금 다른 묶음으로 옮긴 약은 빼고(끝난 날이 들어감) — 저장소에서 다시 읽는다
  for (const it of await store.select('schedule_item', { schedule_id: s.id }))
    if (!it.deleted_at && (!it.ends_date || String(it.ends_date) >= tomorrow))
      await store.write('schedule_item', {
        person_id: person,
        id: newId(),
        schedule_id: id,
        medication_id: it.medication_id,
        amount: it.amount ?? null,
        ...itemPeriodFrom(it, tomorrow), // A-2: 약마다 기간은 새 일정에도 그대로
      })
  return 'tomorrow'
}
