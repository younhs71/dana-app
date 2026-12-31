/** 오류 접수 방(C13, 명세 v4.122)의 규칙: 상태 말 · 어느 접수에 이어 적나 · 대화 목록 줄과 배지가 보는 요약 */
import { useEffect, useSyncExternalStore } from 'react'
import { reportRoomOn } from '../app/switches'
import { setting } from './settings'
import { getSupport, type Ticket, type TicketDetail } from './support'

/** 지금까지 온 단계(0 접수됨 · 1 확인 중 · 2 끝) */
export const stepOf = (t: Ticket) =>
  t.status === 'received' ? 0 : t.status === 'checking' || t.status === 'answered' ? 1 : 2

/** 끝난 접수의 말: 고친 기록 없이 닫혔으면 '끝났어요' */
export const doneWord = (t: Ticket) => (t.status === 'fixed' || t.fixed ? '고쳤어요' : '끝났어요')

export function statusWord(t: Ticket): string {
  return t.pending ? '연결되면 보낼게요' : ['접수됨', '확인 중', doneWord(t)][stepOf(t)]
}

/**
 * 새 글이 저절로 붙을 접수: 운영팀이 물어 답을 기다리는 가장 최근 접수 → 마지막으로 보낸 뒤
 * support_join_minutes 안인 접수. 없으면 새 접수(null)
 */
export function joinTarget(items: TicketDetail[], now: number): string | null {
  const last = (t: TicketDetail) => t.messages[t.messages.length - 1]
  const newest = (list: TicketDetail[]) =>
    [...list].sort((a, b) => (last(a).created_at < last(b).created_at ? 1 : -1))[0]?.id ?? null
  const open = items.filter((t) => stepOf(t) < 2 && t.messages.length > 0)
  const asked = newest(open.filter((t) => t.status === 'answered' && last(t).author === 'operator'))
  if (asked) return asked
  const within = setting('support_join_minutes') * 60_000
  return newest(
    open.filter((t) => t.messages.some((m) => m.author === 'user' && now - Date.parse(m.created_at) < within)),
  )
}

/** 시험하지 않은 안드로이드면 그 판. 기종 'K'는 웹뷰가 판을 가린 것이라 모르는 것으로 본다 */
export function untestedAndroid(phone: { model: string | null; os: string | null }): number | null {
  const n = Number(/^Android (\d+)/.exec(phone.os ?? '')?.[1])
  if (!n || phone.model === 'K') return null
  return n < setting('tested_android_min') || n > setting('tested_android_max') ? n : null
}

// ── 대화 목록 줄 · 아래 탭 배지

type Summary = { latest: Ticket | null; unread: number }
const NONE: Summary = { latest: null, unread: 0 }
/** 목록과 배지가 함께 물어도 한 번만, 화면을 자주 옮겨도 이만큼은 쉰다 */
const REST_MS = 5000
let state = NONE
let asked = 0
const listeners = new Set<() => void>()

/** 방이나 목록에서 받은 접수로 줄을 고친다. 방을 열었으면(read) 안 읽은 수는 0 */
export function noteReports(items: Ticket[], read = false): void {
  const bugs = items.filter((t) => t.kind === 'bug')
  const latest = [...bugs].sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))[0] ?? null
  state = { latest, unread: read ? 0 : bugs.filter((t) => t.new_answer).length }
  asked = Date.now()
  listeners.forEach((f) => f())
}

/** 시험용 */
export function resetReports(): void {
  state = NONE
  asked = 0
}

export function useReportSummary(tick: number): Summary & { on: boolean } {
  const on = reportRoomOn()
  const now = useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => state,
  )
  useEffect(() => {
    if (!on || Date.now() - asked < REST_MS) return
    asked = Date.now()
    getSupport()
      .list()
      .then((l) => noteReports(l.items))
      .catch(() => undefined)
  }, [on, tick])
  return on ? { ...now, on } : { ...NONE, on }
}
