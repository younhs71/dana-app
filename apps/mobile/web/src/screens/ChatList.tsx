import { isPainCheck } from '../data/painCheck'
import { joinDoses } from '../data/twins'
import { isMediaNote } from '../data/symptomMedia'
import { useEffect, useState, type ReactNode } from 'react'
import { useApp, useRows } from '../app/context'
import { roomName } from '../app/rooms'
import { shortWhen } from '../app/time'
import { todayIso } from '../data/store'
import { UpdateLine } from '../ui/UpdateLine'
import { ConsentPaused } from '../ui/ConsentPaused'
import { lastTalk, unreadIn, unreadOf } from '../data/reads'
import { statusWord, useReportSummary } from '../data/reportRoom'
import { FAMILY, listedRooms, NEWS, readRoomPrefs, REPORT, writeRoomPrefs, type RoomPrefs } from '../data/roomPrefs'
import { Screen, Tabs, type Tab } from '../ui/kit'
import { Face } from '../ui/yeonami'
import { useBack } from '../ui/back'
import { countDone } from './Dose'
import { NoPatient } from './NoPatient'
import { ChatGroups } from './community/ChatGroups'
import type { CmPage } from './community/pages'
import { useNotices } from './News'
import { newsTitle } from '../data/newsLines'
import { MovingLine } from '../ui/MovingLine'
import { CIcon, IconTile } from '../ui/colorIcons'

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
  /** '오류 접수' 줄 → C13. 스위치가 꺼져 있으면 줄도 없다 */
  report?: () => void
  /** 같은 병 모임 화면 열기. 모임이 닫혀 있으면 주지 않고, 줄도 없다 */
  community?: (page: CmPage) => void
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
  const report = useReportSummary(app.tick)
  const ordered = listedRooms(
    app.persons.map((p) => String(p.id)),
    Boolean(props.news),
    rooms,
    report.on && Boolean(props.report),
  )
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
  return (
    <Screen
      id="C7"
      title="대화"
      className="rooms"
      tabs
      right={
        app.left ? undefined : (
          <>
            <button className="btn text" onClick={() => setEdit((v) => !v)}>
              {edit ? '다 됐어요' : '편집'}
            </button>
            {props.settings && (
              <button className="icon-btn" aria-label="대화 설정" data-testid="C7-settings" onClick={props.settings}>
                <CIcon name="gear" className="cic-28" />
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
      <MovingLine testid="C7-moving" />
      {/* 동의문구 v4.0 3장(D-1220-OVW): 거둔 동의 · 폰에만 있는 기록 안내 — 혼자 쓰는 폰도 보임(옛 C7-held는 가족과 연결된 폰만) */}
      <ConsentPaused person={app.person} testid="C7-held" open={props.consent} />
      <div className="room-list" onTouchStart={pull.handlers.onTouchStart} onTouchEnd={pull.handlers.onTouchEnd}>
        {visible.map((id) => {
          const p = app.persons.find((x) => x.id === id)
          const lastNews = notices.items.find((n) => n.important) ?? notices.items[0]
          const row =
            id === NEWS ? (
              <RoomRow
                tile={<IconTile name="mega" />}
                name="다나 소식"
                testid="C7-news"
                disabled={edit}
                onClick={props.news}
                at={lastNews?.starts_at ? String(lastNews.starts_at) : undefined}
                unread={notices.unread}
                unreadLabel={`안 읽은 소식 ${notices.unread}개`}
              >
                {lastNews ? (
                  <>
                    {lastNews.important && <em>중요</em>} {lastNews.title}
                  </>
                ) : (
                  '운영팀 소식이 오는 방이에요'
                )}
              </RoomRow>
            ) : id === REPORT ? (
              <RoomRow
                tile={<IconTile name="help" />}
                name="오류 접수"
                testid="C7-report"
                disabled={edit}
                onClick={props.report}
                at={report.latest?.updated_at}
                unread={report.unread}
                unreadLabel={`안 읽은 답 ${report.unread}개`}
              >
                {report.latest
                  ? [statusWord(report.latest), report.latest.ref_no].filter(Boolean).join(' · ')
                  : '이상한 곳을 사진과 함께 알려 주세요'}
              </RoomRow>
            ) : id === FAMILY ? (
              <FamilyRow disabled={edit} onClick={props.family} />
            ) : p ? (
              <PersonRow
                person={String(p.id)}
                name={roomName({ person: String(p.id), me: app.me, persons: app.persons, links })}
                disabled={edit}
                onClick={() => {
                  app.setPerson(String(p.id))
                  props.open(String(p.id))
                }}
              />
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
      {props.community && !edit && !app.left && <ChatGroups open={props.community} />}
      {edit && <p className="sub">순서와 숨기기는 이 폰에만 적용돼요. 숨긴 방에도 알림은 와요</p>}
      <Tabs on="C7" go={props.tab} />
    </Screen>
  )
}

/** C7 한 줄(68px): 칸 48 · 이름과 마지막 일 · 오른쪽 위 때, 아래 안 읽은 수 */
function RoomRow(props: {
  tile: ReactNode
  name: string
  children: ReactNode
  at?: string
  unread: number
  unreadLabel: string
  testid?: string
  disabled?: boolean
  onClick?: () => void
}) {
  const when = shortWhen(props.at, todayIso())
  return (
    <button className="list-row grow" data-testid={props.testid} disabled={props.disabled} onClick={props.onClick}>
      {props.tile}
      <span className="grow">
        <strong>{props.name}</strong>
        <small>{props.children}</small>
      </span>
      <span className="room-end">
        {when && <time>{when}</time>}
        {props.unread > 0 && (
          <span className="unread" aria-label={props.unreadLabel}>
            {props.unread > 99 ? '99+' : props.unread}
          </span>
        )}
      </span>
    </button>
  )
}

type Last = { text: string; at?: string }

/** 환자마다 방 한 줄 */
function PersonRow(props: { person: string; name: string; disabled: boolean; onClick: () => void }) {
  const last = useRoomLast(props.person)
  const unread = useUnread([{ person: props.person }])
  return (
    <RoomRow
      tile={
        <span className="ic-tile is-face">
          <Face large />
        </span>
      }
      name={props.name}
      at={last?.at}
      unread={unread}
      unreadLabel={`안 읽은 말 ${unread}개`}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {last?.text ?? '대화방 열기'}
    </RoomRow>
  )
}

/** '우리 가족'(C8, MVP 목록에서는 숨김) */
function FamilyRow(props: { disabled: boolean; onClick: () => void }) {
  const { persons } = useApp()
  const last = useLastLine(
    persons.map((x) => String(x.id)),
    'family',
  )
  const unread = useUnread(persons.map((x) => ({ person: String(x.id), kind: 'family' })))
  return (
    <RoomRow
      tile={<IconTile name="family" />}
      name="우리 가족"
      at={last?.at}
      unread={unread}
      unreadLabel={`안 읽은 말 ${unread}개`}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {last?.text ?? '가족 소식과 응원이 이 방에 모여요'}
    </RoomRow>
  )
}

/**
 * C7 방 한 줄 요약(B4 v4.5): 그 방의 마지막 일 — 마지막 말(약 답도 포함)과 그때.
 * 오늘 아무 일이 없으면 오늘 약 수(W6), 약이 없으면 '오늘 먹을 약 없음'
 */
function useRoomLast(person: string): Last | null {
  const { store, tick, me } = useApp()
  const [line, setLine] = useState<Last | null>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      const doses = joinDoses(await store.doses(todayIso(), person))
      const msg = await lastTalk(store, person, me)
      const taken = (await store.select('dose_occurrence', { person_id: person }, 'taken_at desc', 5)).find(
        (o) => o.status === 'taken' && o.taken_at,
      )
      const msgAt = msg ? String(msg.created_at ?? '') : ''
      const out: Last =
        taken && (!msgAt || String(taken.taken_at) >= msgAt)
          ? { text: '먹었어요', at: String(taken.taken_at) }
          : msg
            ? { text: newsTitle(msg.body), at: msgAt }
            : { text: doses.length ? `오늘 약 ${countDone(doses)}` : '오늘 먹을 약 없음' }
      if (live) setLine(out)
    })().catch(() => undefined)
    return () => {
      live = false
    }
  }, [store, person, me, tick])
  return line
}

/** 여러 방에서 가장 늦은 말 */
function useLastLine(rooms: string[], kind: string): Last | null {
  const { store, tick } = useApp()
  const [line, setLine] = useState<Last | null>(null)
  const key = rooms.join(',')
  useEffect(() => {
    let live = true
    void (async () => {
      let best: { at: string; text: string } | null = null
      for (const person of rooms) {
        const room = (await store.select('chat_room', { person_id: person, kind }))[0]
        if (!room) continue
        const m = (await store.select('chat_message', { room_id: room.id }, 'created_at desc', 5)).find(
          (x) => !isMediaNote(x) && !isPainCheck(x),
        )
        if (m?.body && (!best || String(m.created_at) > best.at))
          best = { at: String(m.created_at), text: newsTitle(m.body) }
      }
      if (live) setLine(best)
    })().catch(() => undefined)
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, tick, key, kind])
  return line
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

/** C7 안 읽은 수 동그라미(12/5 결정). 0이면 안 보임. kind가 없으면 그 사람 대화방 전체(응원 포함) */
function useUnread(rooms: { person: string; kind?: string }[]): number {
  const { store, tick, me } = useApp()
  const [n, setN] = useState(0)
  const key = JSON.stringify(rooms)
  useEffect(() => {
    let live = true
    Promise.all(
      rooms.map(async (r) => {
        if (!r.kind) return unreadOf(store, r.person, me)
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
  return n
}
