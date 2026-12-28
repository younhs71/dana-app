/**
 * 아픈 곳을 적고 30분쯤 뒤 대화방의 '지금은 괜찮아요?'(희성님 12/26 17:22 'ㅇㅋ', 명세 v4.68).
 * 폰 알림 없음 · 서버 표 · 폰 스키마 변경 없음: 답은 chat_message recorded_line, subject_key pain_check:{기록 id}.
 */
import type { Row } from '../bridge/core'
import { nowDate } from '../app/clock'
import { SHORT_MIN, minutesBetween } from './lasted'
import { newId, type Store } from './store'

export const ASK_AFTER_MS = 30 * 60_000
export const BETTER = '이제 괜찮아요'
export const STILL = '아직 아파요'
const PREFIX = 'pain_check:'

export const isPainCheck = (m: Row) => m.kind === 'recorded_line' && String(m.subject_key ?? '').startsWith(PREFIX)
export const painCheckOf = (msgs: Row[], recordId: unknown) =>
  msgs.find((m) => isPainCheck(m) && String(m.subject_key).slice(PREFIX.length) === recordId)

/** 적은 때(ms). 옛 앱의 사본 · 아직 안 올라간 줄에는 recorded_at이 없어 created_at을 본다 */
export const madeAt = (r: Row): number => Date.parse(String(r.recorded_at ?? r.created_at ?? '')) || 0

/**
 * 물어볼 기록인가: 30분이 지났고, 길이를 손대지 않았고('잠깐' 그대로 · 모름), 중요 증상(S3 시간 재기)이 아닌 것.
 * 길이를 직접 고른 기록은 끝난 때를 이미 적은 것이라 묻지 않는다(답이 덮어쓰지 않게).
 */
export function askable(r: Row, now: number): boolean {
  const made = madeAt(r)
  return made > 0 && now - made >= ASK_AFTER_MS && isShort(r)
}

/** 길이를 손대지 않은 기록('잠깐' 그대로 · 모름, 시간 재기 아님) */
export function isShort(r: Row): boolean {
  const min = r.duration_min
  return !r.timer_started_at && (min === null || min === undefined || Number(min) === SHORT_MIN)
}

/** 끝난 때 = 지금(지속 시간을 채움) */
export async function endNow(store: Store, record: Row) {
  const started = new Date(String(record.started_at ?? record.created_at))
  await store.write('symptom_record', {
    id: record.id,
    duration_min: Math.max(1, minutesBetween(started, nowDate())),
    duration_unknown: false,
  })
}

/** 답 남기기. '이제 괜찮아요'면 끝난 때 = 지금(지속 시간을 채움) */
export async function answerPain(store: Store, o: { record: Row; me: string; answer: string }) {
  const person = String(o.record.person_id)
  const room = (await store.select('chat_room', { person_id: person, kind: 'yeonami' }))[0]
  if (!room) return
  if (o.answer === BETTER) await endNow(store, o.record)
  await store.write('chat_message', {
    id: newId(),
    person_id: person,
    room_id: room.id,
    sender_kind: 'system',
    sender_id: o.me,
    kind: 'recorded_line',
    subject_key: `${PREFIX}${String(o.record.id)}`,
    body: o.answer,
    quiet: true,
    created_at: nowDate().toISOString(),
  })
}
