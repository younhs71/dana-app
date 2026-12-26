import { isPainCheck } from './painCheck'
import type { Row } from '../bridge/core'
import { newId, type Store } from './store'
import { nowDate } from '../app/clock'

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
  const msgs = await store.select('chat_message', { room_id: roomId }, 'created_at desc', 50)
  return countUnread(msgs, since, me)
}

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

export function countUnread(msgs: Row[], since: number, me: string): number {
  // 가족에게 간 내 '많이 아파요 · 중요 증상' 소식은 내 방에 안 보이니 세지 않는다(D-1226-11)
  // '지금은 괜찮아요?' 답은 보호자 방에 안 보인다
  const hidden = (m: Row) =>
    isPainCheck(m) || (m.person_id === me && String(m.subject_key ?? '').startsWith('alert:risk:'))
  return oneAlertEach(msgs, me).filter(
    (m) => m.sender_id !== me && !hidden(m) && Date.parse(String(m.created_at)) > since,
  ).length
}
