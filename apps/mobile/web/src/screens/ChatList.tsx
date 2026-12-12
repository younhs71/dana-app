import { useEffect, useState } from 'react'
import { useApp } from '../app/context'
import { todayIso } from '../data/store'
import { unreadIn } from '../data/reads'
import { Screen, Sheet, Tabs, type Tab } from '../ui/kit'
import type { Dose } from '../bridge/core'
import { Face } from '../ui/yeonami'
import { useBack } from '../ui/back'
import { countDone } from './Dose'

/** C7 대화 목록: 사람마다 여남이 방 + 가족 방(B5 2.1 첫 화면) */
export function ChatList(props: {
  tab: (t: Tab) => void
  open: (person: string) => void
  family: () => void
  firstTime?: boolean
  onSeen?: () => void
}) {
  const app = useApp()
  const [edit, setEdit] = useState(false)
  // 편집 중이면 폰 뒤로 버튼은 편집부터 끝낸다(앱이 뒤로 가지 않게)
  useBack(
    edit
      ? () => {
          setEdit(false)
          return true
        }
      : undefined,
  )
  const [rooms, setRooms] = useState<RoomPrefs>(readRoomPrefs)
  const save = (next: RoomPrefs) => {
    setRooms(next)
    writeRoomPrefs(next)
  }
  const ids = [...app.persons.map((p) => String(p.id)), FAMILY]
  const ordered = [...ids].sort((a, b) => rank(rooms, a, ids) - rank(rooms, b, ids))
  const visible = ordered.filter((id) => edit || !rooms.hidden.includes(id))
  const move = (id: string, by: number) => {
    const order = [...ordered]
    const i = order.indexOf(id)
    const j = i + by
    if (j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    save({ ...rooms, order })
  }
  const hide = (id: string) =>
    save({
      ...rooms,
      hidden: rooms.hidden.includes(id) ? rooms.hidden.filter((x) => x !== id) : [...rooms.hidden, id],
    })
  const pull = usePull(app.refresh)
  return (
    <Screen
      id="C7"
      title="대화"
      tabs
      right={
        <button className="btn text" onClick={() => setEdit((v) => !v)}>
          {edit ? '다 됐어요' : '편집'}
        </button>
      }
    >
      {/* G4: 평소엔 조용히(당기거나 눌러 새로 받기), 받는 중에만 글 */}
      <button {...pull.handlers} className="pull" aria-label="새로 받기">
        {pull.busy ? '새로 받는 중…' : '↓'}
      </button>
      {props.firstTime && (
        <Sheet title="처음 한 번 · 다나 둘러보기" onClose={() => props.onSeen?.()}>
          <strong>다나는 아래 다섯 칸에서 찾아요</strong>
          <div className="tour">
            <span>
              <b>대화</b>여남이와 가족
            </span>
            <span>
              <b>홈</b>오늘 약
            </span>
            <span>
              <b>내 약</b>약 보기·추가
            </span>
            <span>
              <b>＋기록</b>아픈 곳 바로 적기
            </span>
            <span>
              <b>더보기</b>
              진료·가족·설정
            </span>
          </div>
          <button className="btn primary" data-testid="C7a-ok" onClick={props.onSeen}>
            알았어요
          </button>
        </Sheet>
      )}
      <div className="room-list">
        {visible.map((id) => {
          const p = app.persons.find((x) => x.id === id)
          const row =
            id === FAMILY ? (
              <button className="list-row grow" onClick={props.family} disabled={edit}>
                <span className="family-face" aria-hidden>
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                    <circle cx="8" cy="8" r="3" />
                    <circle cx="16.5" cy="9.5" r="2.5" />
                    <path d="M3 19c0-3 2.2-5 5-5s5 2 5 5M13 19c.3-2.4 1.8-4 3.5-4s3.2 1.6 3.5 4" />
                  </svg>
                </span>
                <span className="grow">
                  <strong>우리 가족</strong>
                  <small>가족 소식과 응원이 이 방에 모여요</small>
                </span>
                <Unread rooms={app.persons.map((x) => ({ person: String(x.id), kind: 'family' }))} />
              </button>
            ) : p ? (
              <button
                className="list-row grow"
                disabled={edit}
                onClick={() => {
                  app.setPerson(String(p.id))
                  props.open(String(p.id))
                }}
              >
                <Face large />
                <span className="grow">
                  <strong>{p.id === app.me ? '여남이 · 나의 약과 몸' : `${String(p.display_name)} · 여남이`}</strong>
                  <small>
                    <RoomSummary person={String(p.id)} />
                  </small>
                </span>
                <Unread rooms={[{ person: String(p.id), kind: 'yeonami' }]} />
              </button>
            ) : null
          if (!row) return null
          if (!edit) return <div key={id}>{row}</div>
          const hidden = rooms.hidden.includes(id)
          return (
            <div key={id} className="row" style={{ opacity: hidden ? 0.5 : 1 }}>
              {row}
              <button className="btn small" aria-label="위로" onClick={() => move(id, -1)}>
                ↑
              </button>
              <button className="btn small" aria-label="아래로" onClick={() => move(id, 1)}>
                ↓
              </button>
              <button className="btn text" onClick={() => hide(id)}>
                {hidden ? '보이기' : '숨기기'}
              </button>
            </div>
          )
        })}
      </div>
      {edit && <p className="sub">순서와 숨기기는 이 폰에만 적용돼요. 숨긴 방에도 알림은 와요</p>}
      <Tabs on="C7" go={props.tab} />
    </Screen>
  )
}

/** C7 방 한 줄 요약(W6): 사람마다 그 사람의 오늘 약 기록 수. 지금 보는 사람이 아니어도 같은 모양 */
function RoomSummary(props: { person: string }) {
  const { store, tick } = useApp()
  const [doses, setDoses] = useState<Dose[] | null>(null)
  useEffect(() => {
    let live = true
    store
      .doses(todayIso(), props.person)
      .then((d) => live && setDoses(d))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [store, props.person, tick])
  if (!doses) return <>대화방 열기</>
  return <>{doses.length ? `오늘 약 ${countDone(doses)}` : '오늘 먹을 약 없음'}</>
}

/** C7 당겨서 새로 받기(F6): 목록 맨 위에서 아래로 80px 넘게 끌면 */
function usePull(refresh: () => Promise<boolean>) {
  const [busy, setBusy] = useState(false)
  const [y0, setY0] = useState<number | null>(null)
  const run = async () => {
    setBusy(true)
    await refresh().catch(() => false)
    setBusy(false)
  }
  return {
    busy,
    handlers: {
      onTouchStart: (e: React.TouchEvent) => setY0(e.touches[0].clientY),
      onTouchEnd: (e: React.TouchEvent) => {
        if (y0 !== null && e.changedTouches[0].clientY - y0 > 80) void run()
        setY0(null)
      },
      onClick: () => void run(),
    },
  }
}

/** C7 안 읽은 수 동그라미(12/5 결정). 0이면 안 보임 */
function Unread(props: { rooms: { person: string; kind: string }[] }) {
  const { store, tick, me } = useApp()
  const [n, setN] = useState(0)
  const key = JSON.stringify(props.rooms)
  useEffect(() => {
    let live = true
    Promise.all(
      props.rooms.map(async (r) => {
        const room = (await store.select('chat_room', { person_id: r.person, kind: r.kind }))[0]
        return unreadIn(store, room?.id, me)
      }),
    )
      .then((ns) => live && setN(ns.reduce((a, b) => a + b, 0)))
      .catch(() => undefined)
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, tick, me, key])
  if (!n) return null
  return (
    <span className="unread" aria-label={`안 읽은 말 ${n}개`}>
      {n > 99 ? '99+' : n}
    </span>
  )
}

const FAMILY = 'family'
const ROOM_KEY = 'dana.rooms'
type RoomPrefs = { order: string[]; hidden: string[] }

/** C7 편집: 방 순서·숨기기(이 폰의 보기 설정이라 폰에만 둔다) */
function readRoomPrefs(): RoomPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(ROOM_KEY) ?? '') as RoomPrefs
    return { order: v.order ?? [], hidden: v.hidden ?? [] }
  } catch {
    return { order: [], hidden: [] }
  }
}

function writeRoomPrefs(v: RoomPrefs) {
  try {
    localStorage.setItem(ROOM_KEY, JSON.stringify(v))
  } catch {
    // 저장이 안 되는 환경이면 이번 화면에서만
  }
}

function rank(p: RoomPrefs, id: string, base: string[]): number {
  const i = p.order.indexOf(id)
  return i >= 0 ? i : p.order.length + base.indexOf(id)
}
