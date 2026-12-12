import { DEFAULT_LIFE_TIME, type Slot } from './planner'
import { newId, todayIso, type Store } from './store'
import { DOSE_NAMESPACE, uuid5 } from './uuid5'

export interface OnboardMed {
  id: string
  name: string
  amount: number
  unit: string
}

/** 앞서 약을 쓰다 멈춘 때의 열쇠와 묶음 id(같은 화면에서 다시 누를 때 쓴다) */
export interface OnboardMemo {
  key: string
  bundle: string
}

export interface OnboardMedsInput {
  meds: OnboardMed[]
  slots: Slot[]
  slotTimes: Partial<Record<Slot, string>>
  days: number | null
  received: string
}

function addDaysIso(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * 인트로 OM1–OM4에서 고른 약을 쓴다: 묶음 하나(받은 날·며칠분은 사진에서 읽었으면 그 값), 고른 때마다 일정.
 *
 * D-119: 쓰는 도중(묶음은 써졌는데 약에서 실패 등) 멈춘 뒤 다시 누르면 같은 id로 다시 쓴다 —
 * 묶음 id는 memo에서, 일정 · 일정 줄 id는 묶음 · 때 · 약에서 정해진다(uuid5). 그래서 몇 번 다시 눌러도 줄이 하나씩만 남는다.
 * 그 사이 고른 약 · 때가 바뀌었으면 앞서 반쯤 써진 묶음을 지우고 새 묶음으로 쓴다.
 * 돌려준 memo를 다음 시도에 넘긴다(쓰기가 실패해도 throw 전에 memo는 정해져 있어야 하므로 onMemo로도 알린다).
 */
export async function writeOnboardMeds(
  s: Store,
  person: string,
  input: OnboardMedsInput,
  memo?: OnboardMemo,
  onMemo?: (m: OnboardMemo) => void,
): Promise<OnboardMemo> {
  const { meds, slots, slotTimes, days, received } = input
  const base = { person_id: person }
  const key = `${person}|${meds.map((m) => m.id).join(',')}|${slots.join(',')}`
  if (memo && memo.key !== key) await s.write('med_bundle', { id: memo.bundle }, { delete: true }).catch(() => {})
  const bid = memo && memo.key === key ? memo.bundle : newId()
  const next = { key, bundle: bid }
  onMemo?.(next)
  const endsOn = days ? addDaysIso(received, days - 1) : null
  await s.write('med_bundle', {
    ...base,
    id: bid,
    kind: meds.length > 1 ? 'bundle' : 'single',
    name: meds.length > 1 ? `${Number(received.slice(5, 7))}/${Number(received.slice(8))} 처음 넣은 약` : meds[0].name,
    received_date: received,
    from_photo: false,
    status: 'active',
  })
  for (const m of meds)
    await s.write('medication', {
      ...base,
      id: m.id,
      bundle_id: bid,
      name: m.name,
      source: 'manual',
      amount: m.amount,
      unit: m.unit,
      is_prn: false,
      prescribed_date: received,
      days_supply: days,
      remaining: null,
      remind_before_end: Boolean(days),
    })
  for (const slot of slots) {
    const sid = uuid5(DOSE_NAMESPACE, `onboard-schedule:${bid}:${slot}`)
    await s.write('dose_schedule', {
      ...base,
      id: sid,
      bundle_id: bid,
      slot,
      fixed_time: null,
      meal: 'after',
      alert_mode: 'sound',
      starts_date: todayIso(),
      ends_date: endsOn,
    })
    for (const m of meds)
      await s.write('schedule_item', {
        ...base,
        id: uuid5(DOSE_NAMESPACE, `onboard-item:${sid}:${m.id}`),
        schedule_id: sid,
        medication_id: m.id,
      })
  }
  // OM4에서 바꾼 시각은 생활 시간 기본값이 된다(B4). 이미 있는 생활 시간은 고친다
  for (const slot of slots) {
    const at = slotTimes[slot]
    if (!at || at === DEFAULT_LIFE_TIME[slot]) continue
    const row = (await s.select('life_time', { person_id: person, slot }))[0]
    await s.write('life_time', row ? { id: row.id, at_time: at } : { ...base, id: newId(), slot, at_time: at })
  }
  return next
}
