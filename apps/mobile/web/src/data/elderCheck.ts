/**
 * 어르신 화면의 다시 여쭤보기(명세 E2r · E2rL): 4단계부터 본인이 적은 기록 뒤 30분 · 1시간(설정 elder_recheck_choices).
 * 답은 chat_message recorded_line, subject_key 'recheck:{기록}:{차례}'(아직 아파요) · 'recheck:{기록}:done'(나아졌어요) —
 * 폰 알람(dose/AlarmRules.kt elderAsks)도 같은 줄을 읽어 남은 물음을 거둔다. 두 곳의 규칙을 같이 고칠 것.
 */
import { nowDate } from '../app/clock'
import type { Row } from '../bridge/core'
import { endNow, isShort, madeAt } from './painCheck'
import { setting } from './settings'
import { newId, type Store } from './store'

const PREFIX = 'recheck:'
const MIN = 60_000
/** '아직 아파요' 뒤 이 안에 같은 곳을 다시 적으면 그 물음에 이어 적은 것(새로 여쭤보기 시작하지 않는다) */
export const FOLLOW_MS = 10 * MIN
/** 마지막 물음 뒤 대화방에서 답을 기다리는 시간 */
const WAIT_MS = 120 * MIN

export const BETTER = '나아졌어요'
export const STILL = '아직 아파요'

export const isElderCheck = (m: Row) => m.kind === 'recorded_line' && String(m.subject_key ?? '').startsWith(PREFIX)
const time = (v: unknown) => Date.parse(String(v ?? '')) || 0
const ofRecord = (msgs: Row[], id: unknown) =>
  msgs.filter((m) => isElderCheck(m) && !m.deleted_at && String(m.subject_key).split(':')[1] === id)
const turn = (m: Row) => String(m.subject_key).split(':')[2]
const minutes = () => setting('elder_recheck_choices')

/** 이 기록이 '아직 아파요' 뒤에 이어 적은 것이면 처음 기록과 몇 번째 물음이었는지 */
export function followUp(r: Row, records: Row[], msgs: Row[]): { first: Row; k: number } | null {
  const made = madeAt(r)
  for (const first of records) {
    if (first.id === r.id || first.place_id !== r.place_id) continue
    const said = ofRecord(msgs, first.id).find((m) => {
      // 답한 때(created_at)는 서버가 받은 때다. 인터넷 없이 적어 함께 올라간 것은 받은 때끼리 견준다
      const near = (at: number) => at >= time(m.created_at) && at - time(m.created_at) <= FOLLOW_MS
      return turn(m) !== 'done' && (near(made) || near(time(r.created_at)))
    })
    if (said) return { first, k: Number(turn(said)) }
  }
  return null
}

/** 여쭤볼 기록인가: 본인이 적었고, 지금 세기가 기준 이상이고, 이어 적은 것이 아님 */
const asksFor = (r: Row, me: string, records: Row[], msgs: Row[]) =>
  r.entered_by === me &&
  r.entered_via === 'self' &&
  Number(r.severity) >= setting('risk_adult_from') &&
  !followUp(r, records, msgs)

export interface ElderAsk {
  record: Row
  /** 몇 번째 물음(1부터) */
  k: number
  /** 물은 때(ms) */
  at: number
}

/** 답을 기다리는 물음 하나(가장 최근 기록). 두 번째 때가 되면 첫 물음은 지나간 것으로 본다 */
export function elderAsk(me: string, records: Row[], msgs: Row[], now: number): ElderAsk | null {
  const mins = minutes()
  const newest = [...records].sort((a, b) => madeAt(b) - madeAt(a))
  for (const record of newest) {
    const made = madeAt(record)
    if (!made || now - made > mins[mins.length - 1] * MIN + WAIT_MS || !asksFor(record, me, records, msgs)) continue
    const turns = ofRecord(msgs, record.id).map(turn)
    if (turns.includes('done')) continue
    const last = Math.max(0, ...turns.map(Number))
    const due = mins.map((m, i) => ({ record, k: i + 1, at: made + m * MIN })).filter((a) => a.k > last && a.at <= now)
    if (due.length) return due[due.length - 1]
  }
  return null
}

/** 대화방에 남길 지난 물음과 답 */
export const elderAnswers = (record: Row, msgs: Row[]) =>
  ofRecord(msgs, record.id).map((m) => ({ id: m.id, at: m.created_at, answer: turn(m) === 'done' ? BETTER : STILL }))

/** 이 기록 뒤 여쭤볼 때(ms). 이어 적은 기록이면 처음 기록에서 남은 것만 */
export function asksAfter(r: Row, me: string, records: Row[], msgs: Row[]): { times: number[]; first: boolean } {
  const follow = followUp(r, records, msgs)
  if (!follow && !asksFor(r, me, records, msgs)) return { times: [], first: true }
  const from = madeAt(follow?.first ?? r)
  const times = minutes().map((m) => from + m * MIN)
  return { times: times.filter((t, i) => i >= (follow?.k ?? 0) && t > madeAt(r)), first: !follow }
}

/** 답 남기기. '나아졌어요'면 끝난 때도 지금으로 채운다(길이를 직접 고르지 않은 기록만) */
export async function answerElder(store: Store, o: { record: Row; me: string; k: number; better: boolean }) {
  const { record, better } = o
  const person = String(record.person_id)
  const room = (await store.select('chat_room', { person_id: person, kind: 'yeonami' }))[0]
  if (!room) return
  if (better && isShort(record)) await endNow(store, record)
  await store.write('chat_message', {
    id: newId(),
    person_id: person,
    room_id: room.id,
    sender_kind: 'system',
    sender_id: o.me,
    kind: 'recorded_line',
    subject_key: `${PREFIX}${String(record.id)}:${better ? 'done' : o.k}`,
    body: `${String(record.place_name)} · ${better ? `지금은 ${BETTER}` : STILL}`,
    quiet: true,
    created_at: nowDate().toISOString(),
  })
}
