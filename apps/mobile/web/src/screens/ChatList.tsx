import { isPainCheck } from '../data/painCheck'
import { isMediaNote } from '../data/symptomMedia'
import { useEffect, useState } from 'react'
import { useApp, useRows } from '../app/context'
import { roomName } from '../app/rooms'
import { hhmm } from '../app/time'
import { todayIso } from '../data/store'
import { UpdateLine } from '../ui/UpdateLine'
import { ConsentPaused } from '../ui/ConsentPaused'
import { unreadIn } from '../data/reads'
import { ICONS, Screen, Tabs, type Tab } from '../ui/kit'
import { Face } from '../ui/yeonami'
import { useBack } from '../ui/back'
import { countDone } from './Dose'
import { NoPatient } from './NoPatient'
import { useNotices } from './News'
import { newsTitle } from '../data/newsLines'
import { markMovePending, movePending } from '../data/transfers'

/**
 * C7 대화 목록(방 구조 · 보호자 역할 설계 v4.0): 환자마다 방 하나 + 다나 소식(계정당 하나).
 * '우리 가족'(C8) 줄은 MVP 목록에서 숨김(희성님 12/19) — 화면 · 코드는 커뮤니티 때 되살리려고 남긴다
 */
export function ChatList(props: {
  tab: (t: Tab) => void
  open: (person: string) => void
  family: () => void
  /** G5e [가족 등록하기] → OGN */
  register?: () => void
  /** 톱니 → X16 대화 설정 */
  settings?: () => void
  /** 맨 아래 '다나 소식' 줄 → C12 */
  news?: () => void
  /** 동의 안내 줄 → X7s 동의 다시 보기(그 사람) */
  consent?: (who: string) => void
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
  const notices = useNotices()
  const ids = [...app.persons.map((p) => String(p.id)), ...(SHOW_FAMILY ? [FAMILY] : []), ...(props.news ? [NEWS] : [])]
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
  const links = useRows('care_link', {})
  // 명세 v4.21 O03a: 새 폰으로 옮긴 뒤 기록을 못 받았으면 '받아 오는 중' 줄 + 자동 다시 받기(15초마다)
  const [moving, setMoving] = useState(movePending)
  useEffect(() => {
    if (!moving) return
    const t = setInterval(() => {
      void app.store
        .sync()
        .then((ok) => {
          if (!ok) return
          markMovePending(false)
          setMoving(false)
          app.bump()
        })
        .catch(() => undefined)
    }, 15000)
    return () => clearInterval(t)
  }, [moving, app])
  return (
    <Screen
      id="C7"
      title="대화"
      tabs
      right={
        app.left ? undefined : (
          <>
            <button className="btn text" onClick={() => setEdit((v) => !v)}>
              {edit ? '다 됐어요' : '편집'}
            </button>
            {props.settings && (
              <button className="icon-btn" aria-label="대화 설정" data-testid="C7-settings" onClick={props.settings}>
                <svg
                  aria-hidden
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={ICONS.gear} />
                </svg>
              </button>
            )}
          </>
        )
      }
    >
      <UpdateLine />
      {app.left && props.register && <NoPatient news register={props.register} />}
      {/* B4 v4.5 C7: 위 '↓' 줄은 지움. 목록을 아래로 당기면 새로 받기(F6), 받는 중에만 한 줄 */}
      {pull.busy && <p className="sub center">새로 받는 중…</p>}
      {moving && (
        <p className="notice" role="status" data-testid="C7-moving">
          기록을 받아 오는 중이에요 · 인터넷이 이어지면 채워져요
        </p>
      )}
      {/* 동의문구 v4.0 3장(D-1220-OVW): 거둔 동의 · 폰에만 있는 기록 안내 — 혼자 쓰는 폰도 보임(옛 C7-held는 가족과 연결된 폰만) */}
      <ConsentPaused person={app.person} testid="C7-held" open={props.consent} />
      <div className="room-list" onTouchStart={pull.handlers.onTouchStart} onTouchEnd={pull.handlers.onTouchEnd}>
        {visible.map((id) => {
          const p = app.persons.find((x) => x.id === id)
          const lastNews = notices.items.find((n) => n.important) ?? notices.items[0]
          const row =
            id === NEWS ? (
              <button className="list-row grow" data-testid="C7-news" disabled={edit} onClick={props.news}>
                <Face large />
                <span className="grow">
                  <strong>다나 소식</strong>
                  <small>
                    {lastNews ? (
                      <>
                        {lastNews.important && <span className="tag">중요</span>} {lastNews.title}
                      </>
                    ) : (
                      '운영팀 소식이 오는 방이에요'
                    )}
                  </small>
                </span>
                {notices.unread > 0 && (
                  <span className="unread" aria-label={`안 읽은 소식 ${notices.unread}개`}>
                    {notices.unread}
                  </span>
                )}
              </button>
            ) : id === FAMILY ? (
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
                  <small>
                    <LastLine
                      rooms={app.persons.map((x) => String(x.id))}
                      kind="family"
                      fallback="가족 소식과 응원이 이 방에 모여요"
                    />
                  </small>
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
                  <strong>{roomName({ person: String(p.id), me: app.me, persons: app.persons, links })}</strong>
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

/**
 * C7 방 한 줄 요약(B4 v4.5): 그 방의 마지막 일 — 마지막 말('먹었어요 · 8:41'처럼 약 답도 포함).
 * 오늘 아무 일이 없으면 오늘 약 수(W6), 약이 없으면 '오늘 먹을 약 없음'
 */
function RoomSummary(props: { person: string }) {
  const { store, tick } = useApp()
  const [line, setLine] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      const doses = await store.doses(todayIso(), props.person)
      const room = (await store.select('chat_room', { person_id: props.person, kind: 'yeonami' }))[0]
      const msg = room
        ? (await store.select('chat_message', { room_id: room.id }, 'created_at desc', 20)).find(
            (m) => m.kind !== 'recorded_line' && m.body,
          )
        : undefined
      const taken = (await store.select('dose_occurrence', { person_id: props.person }, 'taken_at desc', 5)).find(
        (o) => o.status === 'taken' && o.taken_at,
      )
      const msgAt = msg ? String(msg.created_at ?? '') : ''
      const out =
        taken && (!msgAt || String(taken.taken_at) >= msgAt)
          ? `먹었어요 · ${hhmm(String(taken.taken_at))}`
          : msg
            ? newsTitle(msg.body)
            : doses.length
              ? `오늘 약 ${countDone(doses)}`
              : '오늘 먹을 약 없음'
      if (live) setLine(out)
    })().catch(() => undefined)
    return () => {
      live = false
    }
  }, [store, props.person, tick])
  return <>{line ?? '대화방 열기'}</>
}

/** 우리 가족 방 마지막 말(없으면 안내 글) */
function LastLine(props: { rooms: string[]; kind: string; fallback: string }) {
  const { store, tick } = useApp()
  const [line, setLine] = useState('')
  const key = props.rooms.join(',')
  useEffect(() => {
    let live = true
    void (async () => {
      let best: { at: string; body: string } | null = null
      for (const person of props.rooms) {
        const room = (await store.select('chat_room', { person_id: person, kind: props.kind }))[0]
        if (!room) continue
        const m = (await store.select('chat_message', { room_id: room.id }, 'created_at desc', 5)).find(
          (x) => !isMediaNote(x) && !isPainCheck(x),
        )
        if (m?.body && (!best || String(m.created_at) > best.at))
          best = { at: String(m.created_at), body: newsTitle(m.body) }
      }
      if (live) setLine(best?.body ?? '')
    })().catch(() => undefined)
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, tick, key, props.kind])
  return <>{line || props.fallback}</>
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
/** C8 우리 가족 방: MVP 목록에서 숨김(희성님 12/19 결정, 설계 v4.0 1.2) */
const SHOW_FAMILY = false
const NEWS = 'news'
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
