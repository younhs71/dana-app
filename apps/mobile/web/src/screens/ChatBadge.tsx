import { useEffect, useState } from 'react'
import { useAppIfAny, type App } from '../app/context'
import { useGroupUnread } from '../data/community/unread'
import { unreadOf } from '../data/reads'
import { useReportSummary } from '../data/reportRoom'
import { FAMILY, listedRooms, NEWS, readRoomPrefs, REPORT } from '../data/roomPrefs'
import { useNotices } from './News'

/** 화면을 옮길 때 배지가 깜빡이지 않게 지난 값에서 시작 */
let last = 0

/**
 * 아래 탭 '대화' 배지(C7 · 희성님 12/27): 대화 목록에 보이는 줄의 안 읽은 수를 모두 더한 값(모임 포함).
 * 0이면 숨기고 99를 넘으면 '99+'. 숨긴 방은 목록 줄이 없으므로 세지 않는다
 */
export function ChatBadge() {
  const app = useAppIfAny()
  return app ? <Badge app={app} /> : null
}

function Badge({ app }: { app: App }) {
  const { store, tick, me } = app
  const notices = useNotices()
  const groups = useGroupUnread(tick)
  const report = useReportSummary(tick)
  const rooms = readRoomPrefs()
  const shown = listedRooms(
    app.persons.map((p) => String(p.id)),
    true,
    rooms,
    report.on,
  ).filter((id) => !rooms.hidden.includes(id))
  const people = shown.filter((id) => id !== NEWS && id !== FAMILY && id !== REPORT)
  const key = JSON.stringify(people)
  const [talk, setTalk] = useState(last)
  useEffect(() => {
    let live = true
    Promise.all((JSON.parse(key) as string[]).map((p) => unreadOf(store, p, me)))
      .then((ns) => {
        last = ns.reduce((a, b) => a + b, 0)
        if (live) setTalk(last)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [store, tick, me, key])
  const n = talk + (shown.includes(NEWS) ? notices.unread : 0) + (shown.includes(REPORT) ? report.unread : 0) + groups
  if (!n) return null
  return (
    <span className="unread tab-badge" data-testid="tab-unread" aria-label={`대화에 새 말 ${n}개`}>
      {n > 99 ? '99+' : n}
    </span>
  )
}
