import { isPainCheck } from './painCheck'
import type { Row } from '../bridge/core'
import { newId, type Store } from './store'
import { nowDate } from '../app/clock'
import { localDay } from '../app/time'
import { isPlaceAsk } from './places'
import { lineVisible } from './recordLines'

/**
 * C7 안 읽은 수(12/5 팀장: room_read 새 칸). 방을 열면 '내가 읽은 때'를 적고,
 * 목록에서는 그 뒤에 남(여남이·가족)이 보낸 말만 센다. 기기를 바꿔도 서버로 같이 간다
 */
export async function markRead(store: Store, room: Row | undefined, me: string | null): Promise<void> {
  if (!room || !me) return
  const mine = (await store.select('room_read', { room_id: room.id, reader_id: me }))[0]
  const at = nowDate().toISOString()
  await store.write(
    'room_read',
    mine
      ? { id: mine.id, read_at: at }
      : { id: newId(), person_id: room.person_id, room_id: room.id, reader_id: me, read_at: at },
  )
}

/** 한 방에서 내가 마지막으로 본 뒤 남이 보낸 말 수(최근 50개 안에서) */
export async function unreadIn(store: Store, roomId: unknown, me: string | null): Promise<number> {
  if (!roomId || !me) return 0
  const read = (await store.select('room_read', { room_id: roomId, reader_id: me }))[0]
  const since = read ? Date.parse(String(read.read_at)) : 0
  const msgs = await openNews(store, await store.select('chat_message', { room_id: roomId }, 'created_at desc', 50))
  return countUnread(msgs, since, me)
}

/**
 * 대화방 하나(사람 하나)에서 안 읽은 말 수. 화면은 그 사람의 말을 모두 한 방에 보이는데
 * 응원 · 고마움 · 보고 싶어요는 'family' 방 줄로 쌓여 여남이 방만 세면 빠졌다(D-1226-29).
 * 읽은 때는 두 방 가운데 늦은 것 — 방을 열면 여남이 방에 적는다
 */
export async function unreadOf(store: Store, person: string, me: string | null): Promise<number> {
  if (!me) return 0
  const reads = await store.select('room_read', { person_id: person, reader_id: me })
  const since = Math.max(0, ...reads.map((r) => Date.parse(String(r.read_at)) || 0))
  const msgs = await openNews(store, await store.select('chat_message', { person_id: person }, 'created_at desc', 50))
  return countUnread(msgs, since, me)
}

/** C7 미리보기에 쓸 그 방의 마지막 말(응원 포함). 기록 줄 · 내 방에 안 보이는 줄은 뺀다 */
export async function lastTalk(store: Store, person: string, me: string | null): Promise<Row | undefined> {
  const msgs = await openNews(store, await store.select('chat_message', { person_id: person }, 'created_at desc', 50))
  return msgs.find((m) => m.kind !== 'recorded_line' && m.body && !hiddenIn(m, me))
}

/** 보호자에게만 보이는 여남이 카드 */
const GUARDIAN_CARDS = new Set(['SC03', 'SC06'])
/** 가족에게 간 소식(보호자 카드 · 내 '많이 아파요 · 중요 증상', D-1226-11) — 적은 본인 방에는 보이지 않는다 */
export const forFamily = (m: Row): boolean =>
  GUARDIAN_CARDS.has(String(m.scenario_code)) || (m.kind === 'news' && isRisk(m))
const isRisk = (m: Row) => String(m.subject_key ?? '').startsWith('alert:risk:')

/** 이 폰의 그 방에 보이지 않는 줄: 가족에게 간 내 소식 · '지금은 괜찮아요?' 답 · 나에게 안 보이는 기록 줄 */
const hiddenIn = (m: Row, me: string | null): boolean =>
  isPainCheck(m) ||
  (m.person_id === me && (forFamily(m) || isRisk(m) || isPlaceAsk(m))) ||
  !lineVisible(m, me, String(m.person_id))

/**
 * 가족 알림 줄(alert:<종류>:<일>:<받을 보호자>)은 보호자마다 하나씩 온다 → 같은 일은 한 줄만(D-1226-15).
 * 내게 온 줄이 있으면 그것, 없으면(알림을 껐거나 환자 본인) 먼저 것 하나. 차례는 그대로
 */
export function oneAlertEach(msgs: Row[], me: string | null | undefined): Row[] {
  const parts = (m: Row) => String(m.subject_key ?? '').split(':')
  const event = (m: Row) => {
    const p = parts(m)
    return p[0] === 'alert' && p.length >= 4 ? p.slice(0, -1).join(':') : null
  }
  const pick = new Map<string, Row>()
  for (const m of msgs) {
    const e = event(m)
    if (e && (!pick.has(e) || parts(m).at(-1) === me)) pick.set(e, m)
  }
  return msgs.filter((m) => {
    const e = event(m)
    return !e || pick.get(e) === m
  })
}

/**
 * R-1230-01: 처방이 달라 같은 시각에 회차가 둘이면 '기록이 아직 없어요'(S7)도 회차마다 하나씩 와 똑같은 말이 겹친다
 * → 그날 같은 말(때 · 시각까지 같음)은 한 줄만. 화면에 남길 줄을 다 거른 뒤에 쓴다(거를 줄이 대표가 되지 않게)
 */
export function oneNoRecordEach(msgs: Row[]): Row[] {
  const seen = new Set<string>()
  return msgs.filter((m) => {
    if (!String(m.subject_key ?? '').startsWith('alert:no_record:') || !m.body) return true
    const key = `${m.person_id}|${localDay(m.created_at)}|${m.body}`
    return !seen.has(key) && Boolean(seen.add(key))
  })
}

const noRecordDose = (m: Row): string | null => {
  const p = String(m.subject_key ?? '').split(':')
  return p[0] === 'alert' && p[1] === 'no_record' ? p[2] : null
}

/**
 * 희성님 12/31(R-1230-02와 함께): 그 약을 적었으면(먹었어요 · 안 먹어요) '기록이 아직 없어요'(S7)는 치운다.
 * 줄은 지우지 않고 보이지 않게만 한다 — 기록을 되돌리면 다시 보인다
 */
export function withoutDoneNews(msgs: Row[], occurrences: Row[]): Row[] {
  const answered = new Set(
    occurrences.filter((o) => !o.deleted_at && (o.status === 'taken' || o.status === 'not_taken')).map((o) => o.id),
  )
  return msgs.filter((m) => !answered.has(noRecordDose(m) ?? ''))
}

/** 안 읽은 수 · 미리보기도 방에 보이는 것과 같게. 소식이 있을 때만 그 회차를 읽는다 */
async function openNews(store: Store, msgs: Row[]): Promise<Row[]> {
  const ids = [...new Set(msgs.map(noRecordDose).filter((id) => id !== null))]
  if (!ids.length) return msgs
  const occ = await Promise.all(ids.map((id) => store.select('dose_occurrence', { id })))
  return withoutDoneNews(msgs, occ.flat())
}

/** 나(보호자)에게 온 가족 알림 줄인가 — 보기만 보호자도 여기에는 '확인했어요'로 답한다(서버 _own_news와 같은 기준) */
export function isMyAlert(m: Row, me: string | null | undefined): boolean {
  const p = String(m.subject_key ?? '').split(':')
  return Boolean(me) && p[0] === 'alert' && p.length >= 4 && p.at(-1) === me
}

export function countUnread(msgs: Row[], since: number, me: string): number {
  return oneNoRecordEach(
    oneAlertEach(msgs, me).filter(
      (m) => m.sender_id !== me && !hiddenIn(m, me) && Date.parse(String(m.created_at)) > since,
    ),
  ).length
}
