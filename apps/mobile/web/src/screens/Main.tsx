import { useEffect, useState } from 'react'
import { ReportLink, useSupportState } from './Help'
import { nameOf, RECENT, useApp, useCanWrite, useRows, useWriterName } from '../app/context'
import { addDays, hhmm, localDay, localToDate, monthDay, sev } from '../app/time'
import { currentSchedules, SLOT_LABEL, type Slot } from '../data/planner'
import { BODY_WORDS, healthLine, logHealth, type HealthKind } from '../data/health'
import { runScenarios, scenarioSend, scenarioWhy } from '../data/scenarioRun'
import { newId, todayIso } from '../data/store'
import { markRead, unreadIn } from '../data/reads'
import { supply } from '../data/supply'
import { Badge, ICONS, Screen, Sheet, Tabs, type Tab } from '../ui/kit'
import type { Dose, Row } from '../bridge/core'
import { Face, MoodPic, Say } from '../ui/yeonami'
import { useBack } from '../ui/back'
import { PauseBand, PauseSheet } from './Pause'
import { SickCard } from './SickCard'
import { answerable, countDone, done, DoseAnswerBar, DoseCard, nextDose, slotName, useDoses } from './Dose'
import { BODY, CheerCard, GuardianFirstCard, QuickFour, SelfFirstCard, TodayCard } from './HomeFirst'
import { TimingBand } from './Body'
import { now as nowMs, nowDate } from '../app/clock'
import { PersonChips } from './PersonChips'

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

const GUARDIAN_CARDS = new Set(['SC03', 'SC06'])

type Pending = { at: number; dose?: Dose; msg?: Row }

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

/** 위험 소식이 가리키는 기록의 아픈 곳 이름(폰 사본에서만 읽음) */
function RiskWhere(props: { recordId: string }) {
  const rec = useRows('symptom_record', { id: props.recordId })[0]
  if (!rec?.place_name) return null
  return <strong className="risk-where">아픈 곳 · {String(rec.place_name)}</strong>
}

/** H1 '3시간 남음'(지났으면 '지금') */

/** 오늘 적은 아픈 곳 기록 수(방 위 요약 · G4 오늘 상태 한 줄) */
function usePainToday(person: string | null): number {
  return useRows('symptom_record', person ? { person_id: person } : null, 'created_at desc', 50).filter(
    (r) => (r.local_date ? String(r.local_date) : localDay(r.created_at)) === todayIso() && !r.deleted_at,
  ).length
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

export type ScenarioGo =
  'symptom' | 'night' | 'records' | 'alarm' | 'visit' | 'add' | 'prn' | 'invite' | 'info' | 'family' | 'kidSettings'

/** 시나리오 물음의 버튼 → 다음 화면(없으면 닫기만). B5 SC01~SC13 */
const SCENARIO_NEXT: Record<string, Record<string, ScenarioGo>> = {
  SC01: { 불편해요: 'symptom' },
  SC02: { '더 아파요': 'symptom' },
  SC07: { '지금 적기': 'night' },
  SC16: { '진료 한 장에 넣기': 'visit' },
  SC08: { 바뀌었어요: 'add' },
  SC09: { '한 장 보기': 'records' },
  SC14: { 볼게요: 'visit' },
  SC15: { '새 약 넣기': 'add' },
  SC06: { '지난 기록': 'records' },
  SC13: { '다시 보내기': 'invite', '코드 보기': 'invite' },
}

/** C1/C2 대화방: 오늘 약 물음 카드 → 답하면 기록 줄. 여남이가 먼저 거는 말(시나리오). 약이 없으면 C11 안내 */
export function ChatRoom(props: {
  onBack: () => void
  addMed: () => void
  go: (to: ScenarioGo) => void
  openBundle?: (id: string) => void
}) {
  const app = useApp()
  const writerName = useWriterName(app.person)
  const doses = useDoses()
  const where = app.person ? { person_id: app.person } : null
  const meds = useRows('medication', where)
  const msgs = [...useRows('chat_message', where, 'created_at desc', RECENT)].reverse()
  const scenarioDefs = useRows('scenario_def', {})
  const title = app.person === app.me ? '여남이 · 나의 약과 몸' : `${nameOf(app.persons, app.person)} · 여남이`
  const next = nextDose(doses)
  const manages = useRows(
    'care_link',
    app.me && app.person ? { guardian_id: app.me, person_id: app.person } : null,
  ).some((l) => l.permission === 'manage' && !l.deleted_at)
  const subjectKind = app.persons.find((p) => p.id === app.person)?.phone_kind
  useEffect(() => {
    // 내 방을 열 때 한 번: 엔진이 보낼 말을 고른다(하루 3개·조용한 시간·한 번만)
    if (app.person && app.person === app.me) runScenarios(app.store, app.person).then((n) => n && app.bump())
    // W3: 관리 권한 보호자가 챙기는 사람의 방을 열 때는 약·진료 준비(SC15 약 끝나는 날 · SC14 진료 일주일 전)만.
    // 아이·어르신은 스스로 약을 다시 받지 못하므로 보호자 방에서 안내한다(본인 폰이 있는 어른은 본인 폰에서)
    else if (app.person && manages && subjectKind !== 'own')
      runScenarios(app.store, app.person, {}, ['SC15', 'SC14']).then((n) => n && app.bump())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.person, manages])
  // 시험 빌드만: 시나리오 확인 훅(R6 확인 요청 — SC01·SC02 띄우기)
  useEffect(() => {
    if (import.meta.env.VITE_TEST_CLOCK !== '1' || !app.person) return
    const w = window as unknown as Record<string, unknown>
    const person = app.person
    w.__danaScenarioWhy = () => scenarioWhy(app.store, person)
    w.__danaScenarioSend = async (code: string) => {
      const ok = await scenarioSend(app.store, person, code)
      app.bump()
      return ok
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.store, app.person])
  async function answer(m: (typeof msgs)[number], button: string) {
    await app.store.write('chat_message', { id: m.id, state: 'answered' })
    if (m.scenario_code)
      app.people.metric('scenario_answered', {
        code: String(m.scenario_code),
        answer: String(Math.max(0, buttonsOf(m).indexOf(button))),
      })
    if (m.scenario_code === 'SC02' && String(m.subject_key).startsWith('prn:') && button !== '더 아파요')
      await app.store.write('prn_dose', { id: String(m.subject_key).slice(4), recheck_answer: button })
    app.bump()
    // SC15 그만 먹어요 → 그 묶음 고치기(그만 먹기는 거기서 한 번 더 확인)
    if (m.scenario_code === 'SC15' && button === '그만 먹어요' && String(m.subject_key).startsWith('bundle:'))
      return props.openBundle?.(String(m.subject_key).slice(7))
    if (m.scenario_code === 'SC07' && button === '당분간 알림 쉬기') return setPauseOpen(true)
    const to = SCENARIO_NEXT[String(m.scenario_code)]?.[button]
    if (to) props.go(to)
  }
  const buttonsOf = (m: (typeof msgs)[number]): string[] => {
    const raw = scenarioDefs.find((d) => d.code === m.scenario_code)?.buttons
    const b = (typeof raw === 'string' ? (JSON.parse(raw) as string[]) : (raw as string[] | undefined)) ?? []
    return b.length ? b : ['알았어요']
  }
  const asks = doses.some((d) => answerable(d, nowMs()))
  const allDone = doses.length > 0 && doses.every((d) => d.status === 'taken' || d.status === 'not_taken')
  // C4 답 안 한 물음: 시각이 지난 기록 없는 약 + 열린 여남이 물음. 최근 것부터
  const now = nowMs()
  // D-075: pending 거르기가 self를 쓰므로 먼저(선언 전 사용 → 방이 하얗게 멈춤)
  const self = app.person === app.me
  const pending: Pending[] = [
    ...doses
      .filter((d) => !done(d) && localToDate(d.movedAt ?? d.plannedAt).getTime() <= now)
      .map((d) => ({ at: localToDate(d.movedAt ?? d.plannedAt).getTime(), dose: d })),
    ...msgs
      .filter(
        (m) =>
          m.state === 'open' && m.scenario_code !== 'SC12' && !(self && GUARDIAN_CARDS.has(String(m.scenario_code))),
      )
      .map((m) => ({ at: Date.parse(String(m.created_at ?? '')) || 0, msg: m })),
  ].sort((a, b) => b.at - a.at)
  const family = useRows('care_link', where).filter((l) => l.guardian_id !== app.person)
  const [plus, setPlus] = useState(false)
  const [proxy, setProxy] = useState(false)
  const [health, setHealth] = useState<HealthKind | null>(null)
  const [healthDone, setHealthDone] = useState('')
  useEffect(() => {
    if (!healthDone) return
    const t = setTimeout(() => setHealthDone(''), 6000)
    return () => clearTimeout(t)
  }, [healthDone])
  const [pauseOpen, setPauseOpen] = useState(false)
  // C11 남은 준비(O10 준비 완료·OG8~OG10 알림 허락을 대신해 대화방에서 하나씩): 알림 · 가족 · 병 이름
  // F13 실제 허락 상태로: 알림이 꺼졌는지, 정확한 알람만 꺼졌는지
  const [alarmOff, setAlarmOff] = useState<'' | 'notifications' | 'exact'>('')
  useEffect(() => {
    app.store
      .alarmStatus()
      .then((st) => setAlarmOff(!st.notifications ? 'notifications' : !st.exactAlarm ? 'exact' : ''))
      .catch(() => undefined)
  }, [app.store, app.tick])
  const subject = app.persons.find((p) => p.id === app.person)
  // 아이 폰으로 시작한 사람(OF1에서 '나중에')인데 아직 폰이 이어지지 않았으면 C11에 남김(W2)
  const [kidPhone, setKidPhone] = useState<boolean | null>(null)
  useEffect(() => {
    if (subject?.phone_kind !== 'child' || !app.person || app.person === app.me) return setKidPhone(null)
    let live = true
    app.people
      .patientPhone(app.person)
      .then((v) => live && setKidPhone(v))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [app.people, app.person, app.me, subject?.phone_kind])
  // 인트로에서 이름만 넣은 약: 기간(며칠분)이 비어 있으면 채우기(Q-40)
  const bare = meds.find((m) => !m.is_prn && !m.days_supply && !m.ends_date)
  const todo: [string, ScenarioGo][] = [
    ...(alarmOff === 'notifications'
      ? ([['알림 켜기 · 꺼져 있으면 약 시간을 알려 드릴 수 없어요', 'alarm']] as [string, ScenarioGo][])
      : alarmOff === 'exact'
        ? ([['정확한 시간 켜기 · 알림은 켜졌어요. 꺼져 있으면 몇 분 늦을 수 있어요', 'alarm']] as [
            string,
            ScenarioGo,
          ][])
        : []),
    ...(family.length === 0
      ? ([['같이 볼 가족 부르기 · 기록이 없을 때 가족이 알 수 있어요', 'invite']] as [string, ScenarioGo][])
      : []),
    ...(kidPhone === false
      ? ([[`${String(subject?.display_name ?? '')} 폰 잇기 · 아이 폰에서 큰 버튼으로 답해요`, 'invite']] as [
          string,
          ScenarioGo,
        ][])
      : []),
    ...(subject && !subject.conditions
      ? ([['병 이름 적기 · 진료 한 장에 함께 적혀요', 'info']] as [string, ScenarioGo][])
      : []),
  ]
  // D-096: 머리글 숫자 = 실제로 보이는 줄 수(줄 목록 하나로 세고 그림)
  const prep: { key: string; label: string; run: () => void }[] = [
    ...(meds.length === 0 ? [{ key: 'med', label: '먹는 약 적기', run: () => props.addMed() }] : []),
    ...(bare && props.openBundle
      ? [{ key: 'bare', label: '약 기간·남은 양 채우기', run: () => props.openBundle!(String(bare.bundle_id)) }]
      : []),
    ...todo.map(([label, to], i) => ({ key: `todo-${i}`, label: label.split(' · ')[0], run: () => props.go(to) })),
  ]
  const [called, setCalled] = useState('')
  const [riskPlace, setRiskPlace] = useState<Row | null>(null)
  async function openRiskCard(recordId: string) {
    const rec = (await app.store.select('symptom_record', { id: recordId }))[0]
    const place = rec ? (await app.store.select('symptom_place', { id: rec.place_id }))[0] : undefined
    if (place) setRiskPlace(place)
  }
  async function callFamily() {
    try {
      const n = await app.people.callFamily(app.person!)
      setCalled(n ? '가족 폰에 알렸어요' : '같이 보는 가족이 없어요')
    } catch {
      setCalled('부르지 못했어요. 바로 전화해 주세요')
    }
  }
  const [catchUp, setCatchUp] = useState(false)
  const [memo, setMemo] = useState<string | null>(null)
  const [line, setLine] = useState('')
  const room = useRows('chat_room', where ? { ...where, kind: 'yeonami' } : null)[0]
  const painToday = usePainToday(app.person)
  const roomBundles = useRows('med_bundle', where)
  const roomSupply = supply(meds, useRows('visit', where), todayIso(), undefined, roomBundles).line
  const lastMsg = msgs.length ? String(msgs[msgs.length - 1].id) : ''
  useEffect(() => {
    markRead(app.store, room, app.me).catch(() => undefined)
  }, [app.store, app.me, room, lastMsg])
  // F6 방을 열 때 새 소식 받아 오기
  const { refresh } = app
  useEffect(() => {
    void refresh()
  }, [refresh, app.person])
  async function saveMemo(text = memo) {
    if (!text?.trim() || !room || !app.person) return
    await app.store.write('chat_message', {
      id: newId(),
      person_id: app.person,
      room_id: room.id,
      sender_kind: app.person === app.me ? 'person' : 'guardian',
      sender_id: app.me,
      kind: 'memo',
      body: text.trim(),
      quiet: true,
      created_at: nowDate().toISOString(),
    })
    setMemo(null)
    setLine('')
    app.bump()
  }
  // D-074: 답 줄이 있어도 원래 아래 줄(대신 적기 · 응원 보내기 · ＋ / 아픈 곳 · 오늘 정리 · ＋)은 그대로 — 답하기 전에도 응원 · ＋
  const foot = (
    <div className="room-foot">
      {self ? (
        <>
          <button className="btn primary" onClick={() => props.go('symptom')}>
            아픈 곳 기록하기
          </button>
          <button className="btn" onClick={() => props.go('night')}>
            오늘 정리
          </button>
        </>
      ) : (
        // 보호자 방(B4 F3/G3): 대신 적기 · 응원 보내기
        <>
          <button className="btn primary" data-testid="C1-record" onClick={() => setProxy(true)}>
            대신 적기
          </button>
          <button className="btn" data-testid="C1-cheer" onClick={() => props.go('family')}>
            응원 보내기
          </button>
        </>
      )}
      {healthDone && (
        <p className="notice" role="status" data-testid="C5-done">
          {healthDone}
        </p>
      )}
      <button className="btn" aria-label="더 하기" onClick={() => setPlus(true)}>
        ＋
      </button>
    </div>
  )

  return (
    <Screen id="C1" title={title} lead={<Face />} onBack={props.onBack}>
      {/* 2차 G8(B4 v0.81 C1): 머리 줄 아래 흰 카드 한 줄 — 다음 · 답 안 한 물음(안내 면, 테두리 없음) · 오늘 */}
      <div className="room-sum" role="status" data-testid="C1-sum">
        <span className="grow">
          {next ? (
            <>
              다음 · <strong>{`${slotName(next)} ${hhmm(next.movedAt ?? next.plannedAt)}`}</strong>
            </>
          ) : (
            '오늘 약 끝'
          )}
        </span>
        {pending.length > 0 && (
          <button className="rs-pill" onClick={() => setCatchUp(true)}>
            답 안 한 물음 {pending.length}
          </button>
        )}
        <span className="rs-today" aria-label={`오늘 약 ${countDone(doses)} · 아픈 곳 ${painToday}`}>
          오늘 {countDone(doses)}
        </span>
      </div>
      <div className="line">오늘 {monthDay(todayIso())}</div>
      {prep.length > 0 && (
        // F-1(t1312): 말풍선 안 카드 대신 안내 띠 한 장(G11) — 제목 한 줄 + 할 일은 글자 링크
        <div className="notice-band prep" role="note" aria-label="남은 준비" data-testid="C1-prep">
          <strong data-testid="C1-prep-title">{prep.length}가지를 해 두면 알림과 기록이 제대로 이어져요</strong>
          {prep.map((p) => (
            <button key={p.key} className="link-row" onClick={p.run}>
              {p.label} ›
            </button>
          ))}
          {roomSupply && <span className="sub">{roomSupply}</span>}
          <span className="sub">다 하면 이 안내는 사라져요</span>
        </div>
      )}
      {msgs
        .filter((m) => localDay(m.created_at) === todayIso() || m.state === 'open')
        // 보호자에게 가는 카드(SC03 이틀째 기록 없음 · SC06 하루 요약)는 본인 방에 보이지 않는다
        .filter((m) => !(self && GUARDIAN_CARDS.has(String(m.scenario_code))))
        .map((m) => {
          const def = scenarioDefs.find((d) => d.code === m.scenario_code)
          const raw = def?.buttons
          const buttons =
            (typeof raw === 'string' ? (JSON.parse(raw) as string[]) : (raw as string[] | undefined)) ?? []
          if (m.scenario_code === 'SC12' && m.state === 'open')
            return (
              <Say key={m.id}>
                <strong>알림이 늦게 올 수 있어요</strong>
                <span className="sub">폰 설정에서 '정확한 알람'이 꺼져 있으면 약 알림이 몇 분 늦게 와요.</span>
                <button
                  className="btn answer"
                  onClick={async () => {
                    await app.store.requestPermission('exactAlarm').catch(() => undefined)
                    await answer(m, '고치기')
                  }}
                >
                  정확한 알람 켜기
                </button>
                <button className="btn text" onClick={() => answer(m, '나중에')}>
                  나중에
                </button>
                <ReportLink category="alarm" />
              </Say>
            )
          // D-030 내가 쓴 말만 오른쪽, 가족·아이가 쓴 말은 왼쪽에 누가 썼는지
          const mine = !m.sender_id || m.sender_id === app.me
          const who = mine ? '' : writerName(String(m.sender_id))
          if (m.kind === 'memo')
            return (
              <div key={m.id} className={mine ? 'bubble me' : 'bubble'}>
                <span className="sub">
                  {who ? `${who} · ` : ''}메모 · {hhmm(String(m.created_at ?? ''))}
                </span>
                <div>{String(m.body)}</div>
              </div>
            )
          if (m.kind === 'recorded_line')
            return (
              <div key={m.id} className="line">
                {!m.body || m.body === 'recorded_by_guardian' ? '대신 적어서 닫혔어요' : String(m.body)}
              </div>
            )
          const risk = String(m.subject_key ?? '').startsWith('alert:risk:')
          const body = (
            <>
              <div>{String(m.body)}</div>
              {/* I-006 위험 소식: 아픈 곳 이름은 앱 안에서만(푸시·잠금 화면에는 없음) */}
              {risk && <RiskWhere recordId={String(m.subject_key).split(':')[2]} />}
              {risk && (
                <button className="btn small" onClick={() => openRiskCard(String(m.subject_key).split(':')[2])}>
                  아플 때 카드
                </button>
              )}
              {m.state === 'open' ? (
                <div className="chips">
                  {(buttons.length ? buttons : ['알았어요']).map((b) => (
                    <button key={b} className="chip" onClick={() => answer(m, b)}>
                      {b}
                    </button>
                  ))}
                </div>
              ) : m.state === 'closed_silent' ? (
                <span className="sub">대신 적어서 닫혔어요</span>
              ) : null}
            </>
          )
          return m.sender_kind === 'yeonami' || m.sender_kind === 'system' ? (
            <Say key={m.id}>{body}</Say>
          ) : (
            <div key={m.id} className={mine ? 'bubble me' : 'bubble'}>
              {who && <span className="sub">{who}</span>}
              {body}
            </div>
          )
        })}
      {doses
        // F12 아직 오지 않은 때의 물음은 미리 띄우지 않는다(지났거나 1시간 안, 답한 것만). 다음 약은 위 띠에
        .filter((d) => d.status || localToDate(d.movedAt ?? d.plannedAt).getTime() - nowMs() <= 3600_000)
        .map((d) => (
          <DoseCard key={d.id} dose={d} bar />
        ))}
      {allDone && (
        <Say>
          <MoodPic mood="cheer" />
          <span>오늘 약을 다 챙겼어요</span>
        </Say>
      )}
      {/* 2차 G8: 답할 약 물음이 있으면 아래에 답 줄(D-074: 원래 아래 버튼 줄은 답 줄 아래 그대로, 적기 칸만 접음) */}
      {asks ? (
        <DoseAnswerBar doses={doses}>{foot}</DoseAnswerBar>
      ) : (
        <>
          {self && (
            // C11 아래 '여남이에게 적기'(메모로 남음)
            <div className="row">
              <input
                className="field grow"
                aria-label="여남이에게 적기"
                placeholder="여남이에게 적기"
                maxLength={500}
                value={line}
                onChange={(e) => setLine(e.target.value)}
              />
              <button className="btn small answer" disabled={!line.trim()} onClick={() => saveMemo(line)}>
                보내기
              </button>
            </div>
          )}
          {foot}
        </>
      )}
      {plus && (
        <Sheet title="더 하기" onClose={() => setPlus(false)}>
          <div className="plus-grid">
            {(
              [
                ['메모 쓰기', ICONS.pen, () => setMemo('')],
                ['아픈 곳', BODY, () => props.go('symptom')],
                ['약 추가 · 약봉투 찍기', ICONS.camera, () => props.addMed()],
                ['몸 상태', ICONS.child, () => setHealth('body')],
                ['물 · 잠 기록', ICONS.drop, () => setHealth('water')],
                ['진료 한 장', ICONS.image, () => props.go('visit')],
                ['달력', ICONS.calendar, () => props.go('records')],
                ...(self && family.length > 0
                  ? ([['가족에게 보내기', ICONS.family, () => props.go('family')]] as const)
                  : []),
              ] as (readonly [string, string, () => void])[]
            ).map(([label, icon, run]) => (
              <button
                key={label}
                className="btn answer plus-item"
                onClick={() => {
                  setPlus(false)
                  run()
                }}
              >
                <Badge d={icon} small />
                <span>{label}</span>
              </button>
            ))}
          </div>
          {self && family.length > 0 && (
            <>
              <button className="btn" onClick={callFamily}>
                가족 부르기
              </button>
              <p className="sub">가족 폰에 '찾아요' 알림이 가요. 아픈 곳 이름은 넣지 않아요</p>
            </>
          )}
          {called && <p className="notice">{called}</p>}
        </Sheet>
      )}
      {riskPlace && app.person && <SickCard place={riskPlace} person={app.person} onClose={() => setRiskPlace(null)} />}
      {pauseOpen && app.person && <PauseSheet person={app.person} onClose={() => setPauseOpen(false)} />}
      {health && app.person && (
        <HealthSheet
          kind={health}
          person={app.person}
          onKind={setHealth}
          onDone={async (line) => {
            setHealth(null)
            // I-049: 적은 뒤 방에 바로 한 줄 확인(방 줄 쓰기가 늦거나 실패해도 보이게)
            if (line) setHealthDone(`${line} · 적었어요`)
            if (line && room)
              await app.store
                .write('chat_message', {
                  id: newId(),
                  person_id: app.person,
                  room_id: room.id,
                  sender_kind: 'system',
                  sender_id: app.me,
                  kind: 'recorded_line',
                  body: line,
                  quiet: true,
                  created_at: nowDate().toISOString(),
                })
                .catch(() => undefined)
            app.bump()
          }}
        />
      )}
      {memo !== null && (
        <Sheet title="메모 쓰기" onClose={() => setMemo(null)}>
          <textarea
            className="field"
            aria-label="메모"
            rows={4}
            maxLength={500}
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
          />
          <p className="sub">여남이는 메모에 답하지 않아요. 지난 기록에서 다시 볼 수 있어요</p>
          <button className="btn primary" disabled={!memo.trim()} onClick={() => saveMemo()}>
            남기기
          </button>
        </Sheet>
      )}
      {proxy && (
        // D-036 F3b 보호자 '대신 적기': 답 안 한 물음(약·몸)을 하나씩 → 아래에 아픈 곳 대신 적기 · 오늘 정리(D-037 S8g)
        <Sheet
          title={pending.length ? `대신 적기 · ${pending.length}개 남음` : '대신 적기'}
          onClose={() => setProxy(false)}
        >
          {pending.length > 0 ? (
            <>
              <p className="sub">답 안 한 물음부터 하나씩 보여 드려요. 적으면 '대신 적음'으로 남아요</p>
              {pending[0].dose ? (
                <DoseCard dose={pending[0].dose} />
              ) : (
                <Say>
                  <span className="sub">{hhmm(String(pending[0].msg!.created_at ?? ''))} 물음</span>
                  <div>{String(pending[0].msg!.body)}</div>
                  <div className="chips">
                    {buttonsOf(pending[0].msg!).map((b) => (
                      <button key={b} className="chip" onClick={() => answer(pending[0].msg!, b)}>
                        {b}
                      </button>
                    ))}
                  </div>
                </Say>
              )}
            </>
          ) : (
            <p className="sub">답 안 한 물음이 없어요</p>
          )}
          <button
            className="btn"
            data-testid="C1-proxy-symptom"
            onClick={() => {
              setProxy(false)
              props.go('symptom')
            }}
          >
            아픈 곳 대신 적기 ›
          </button>
          <button
            className="btn"
            data-testid="C1-proxy-night"
            onClick={() => {
              setProxy(false)
              props.go('night')
            }}
          >
            오늘 정리 ›
          </button>
        </Sheet>
      )}
      {catchUp && pending.length > 0 && (
        <Sheet title={`이어서 답하기 · ${pending.length}개 남음`} onClose={() => setCatchUp(false)}>
          <p className="sub">최근 물음부터 하나씩 물어요. 약 물음은 오늘 밤 12시까지 답할 수 있어요</p>
          {pending[0].dose ? (
            <DoseCard dose={pending[0].dose} />
          ) : (
            <Say>
              <span className="sub">{hhmm(String(pending[0].msg!.created_at ?? ''))} 물음</span>
              <div>{String(pending[0].msg!.body)}</div>
              <div className="chips">
                {buttonsOf(pending[0].msg!).map((b) => (
                  <button key={b} className="chip" onClick={() => answer(pending[0].msg!, b)}>
                    {b}
                  </button>
                ))}
              </div>
            </Say>
          )}
          <button className="btn text" onClick={() => setCatchUp(false)}>
            나중에
          </button>
        </Sheet>
      )}
    </Screen>
  )
}

/** S4 몸 상태 하루 한 번 · C5 물·잠 기록. 기본 선택 없음, 다시 적으면 그날 줄을 고침(물은 더함) */
function HealthSheet(props: {
  kind: HealthKind
  person: string
  onKind: (k: HealthKind) => void
  onDone: (line: string | null) => void
}) {
  const app = useApp()
  // I-049: 다시 열면 오늘 적은 값이 골라져 보이게
  const todayRows = useRows('health_log', { person_id: props.person, local_date: todayIso() }).filter(
    (r) => !r.deleted_at,
  )
  const todayOf = (k: HealthKind) => todayRows.find((r) => r.kind === k)?.value
  const bodyRaw = todayOf('body')
  const bodyNow = bodyRaw === undefined || bodyRaw === null ? null : String(bodyRaw)
  const waterNow = Number(todayOf('water') ?? 0)
  const sleepRaw = todayOf('sleep')
  const sleepNow = sleepRaw === undefined || sleepRaw === null ? null : Math.round(Number(sleepRaw) / 60)
  const [sleep, setSleep] = useState<number | null>(null)
  const sleepPick = sleep ?? sleepNow
  async function save(kind: HealthKind, value: string) {
    await logHealth(app.store, { person: props.person, me: app.me ?? props.person, kind, value })
    const row = (await app.store.select('health_log', { person_id: props.person, local_date: todayIso(), kind }))[0]
    props.onDone(healthLine(kind, String(row?.value ?? value)))
  }
  if (props.kind === 'body')
    return (
      <Sheet title="오늘 몸은 어땠어요?" onClose={() => props.onDone(null)}>
        {bodyNow && (
          <p className="sub" data-testid="S4-today">
            오늘은 '{BODY_WORDS[bodyNow] ?? bodyNow}'로 적었어요. 다시 고르면 고쳐요
          </p>
        )}
        {Object.entries(BODY_WORDS).map(([v, w]) => (
          <button
            key={v}
            className={`btn answer${bodyNow === v ? ' on' : ''}`}
            aria-pressed={bodyNow === v}
            data-testid={`S4-${v}`}
            onClick={() => save('body', v)}
          >
            {bodyNow === v ? `✓ ${w}` : w}
          </button>
        ))}
        <p className="sub">밤 정리의 '오늘 몸'과 같은 기록이에요. 하루에 한 번이면 돼요</p>
      </Sheet>
    )
  return (
    <Sheet title="물 · 잠 기록" onClose={() => props.onDone(null)}>
      <div className="tabs-row" role="tablist">
        <button
          className={`chip${props.kind === 'water' ? ' on' : ''}`}
          role="tab"
          aria-selected={props.kind === 'water'}
          onClick={() => props.onKind('water')}
        >
          물
        </button>
        <button
          className={`chip${props.kind === 'sleep' ? ' on' : ''}`}
          role="tab"
          aria-selected={props.kind === 'sleep'}
          onClick={() => props.onKind('sleep')}
        >
          잠
        </button>
      </div>
      {props.kind === 'water' ? (
        <>
          <p className="sub">마신 만큼 눌러요. 오늘 적은 잔 수에 더해요</p>
          <p className="sub" data-testid="C5-water-today">
            {waterNow ? `오늘 지금까지 ${waterNow}잔` : '오늘은 아직 안 적었어요'}
          </p>
          <div className="chips">
            {[1, 2, 3].map((n) => (
              <button key={n} className="chip" onClick={() => save('water', String(n))}>
                {n}잔
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p className="sub">어젯밤 몇 시간 잤어요?</p>
          <div className="chips">
            {[4, 5, 6, 7, 8, 9, 10].map((h) => (
              <button
                key={h}
                className={`chip${sleepPick === h ? ' on' : ''}`}
                aria-pressed={sleepPick === h}
                onClick={() => setSleep(h)}
              >
                {h}시간
              </button>
            ))}
          </div>
          {sleepNow !== null && (
            <p className="sub" data-testid="C5-sleep-today">
              오늘은 {sleepNow}시간으로 적었어요
            </p>
          )}
          <button
            className="btn primary"
            disabled={sleepPick === null || (sleep === null && sleepNow !== null)}
            onClick={() => save('sleep', String(sleepPick! * 60))}
          >
            {sleepNow !== null ? '고쳐 적기' : '적기'}
          </button>
        </>
      )}
    </Sheet>
  )
}

/**
 * GM1 홈 · 전체 / GM6 내 약 · 전체(FR-SHR-009): 사람마다 카드 한 장. 걱정 소식(오늘 많이 아픔 · 지난 약 기록 없음)이
 * 있는 사람이 위. 카드를 누르면 그 사람 탭.
 */
function Everyone(props: { kind: 'home' | 'meds' }) {
  const app = useApp()
  const [cards, setCards] = useState<
    { id: string; name: string; worry: string | null; line: string; times: string[] }[] | null
  >(null)
  useEffect(() => {
    let live = true
    ;(async () => {
      const today = todayIso()
      const now = nowMs()
      const out = []
      for (const p of app.persons) {
        const id = String(p.id)
        const doses = await app.store.doses(today, id).catch(() => [] as Dose[])
        const recs = await app.store.select('symptom_record', { person_id: id, local_date: today })
        const hard = recs.filter((r) => Number(r.severity) >= 4)
        const missing = doses.filter(
          (d) => !done(d) && localToDate(d.movedAt ?? d.plannedAt).getTime() < now - 30 * 60_000,
        )
        const worry = hard.length
          ? `${String(hard[hard.length - 1].place_name)} · 많이 아파요`
          : missing.length
            ? `${slotName(missing[0])} 기록이 아직 없어요` // D-109: slotName에 '약'이 이미 들어 있음
            : null
        const nd = nextDose(doses)
        const sup = supply(
          await app.store.select('medication', { person_id: id }),
          await app.store.select('visit', { person_id: id }),
          today,
          undefined,
          await app.store.select('med_bundle', { person_id: id }),
        ).line
        out.push({
          id,
          name: id === app.me ? '나' : String(p.display_name),
          worry,
          line: doses.length
            ? `오늘 약 ${countDone(doses)}${nd ? ` · 다음 ${slotName(nd)} ${hhmm(nd.movedAt ?? nd.plannedAt)}` : ''}${sup ? ` · ${sup}` : ''}`
            : '오늘 먹을 약 없음' + (sup ? ` · ${sup}` : ''),
          times: doses.map((d) => `${hhmm(d.movedAt ?? d.plannedAt)} ${slotName(d)}`),
        })
      }
      out.sort((a, b) => Number(Boolean(b.worry)) - Number(Boolean(a.worry)))
      if (live) setCards(out)
    })()
    return () => {
      live = false
    }
  }, [app.store, app.persons, app.me, app.tick])
  if (!cards) return null
  return (
    <>
      <p className="sub">
        {props.kind === 'home' ? '걱정되는 소식이 있는 사람이 맨 위로 와요' : '오늘 약 시간표를 사람별로 봐요'}
      </p>
      {cards.map((c) => (
        <button key={c.id} className="card list-row everyone" onClick={() => app.setPerson(c.id)}>
          <strong>{c.name}</strong>
          {c.worry && <span className="pill on">{c.worry}</span>}
          <span className="sub">{props.kind === 'home' ? c.line : c.times.join(' · ') || '오늘 먹을 약 없음'}</span>
        </button>
      ))}
    </>
  )
}

function MoreIcon(props: { d: string }) {
  return <Badge d={props.d} />
}

/** H1 홈: 다음 약 카드 · 빠른 버튼 · 오늘 약. 할 일이 없으면 H3 */
export function Home(props: {
  tab: (t: Tab) => void
  addMed: () => void
  openRoom: () => void
  go: (to: ScenarioGo) => void
  /** D-067 재는 중인 중요 증상으로 */
  openTimer?: (recordId: string) => void
}) {
  const app = useApp()
  const hour = nowDate().getHours()
  const hello = hour < 11 ? '좋은 아침이에요' : hour < 17 ? '좋은 오후예요' : '편안한 저녁이에요'
  const name = nameOf(app.persons, app.me)
  const subject = app.persons.find((p) => p.id === app.person)
  const guardian = app.person !== app.me
  if (app.everyone && app.persons.length > 1)
    return (
      <Screen id="H1" title="홈 · 전체" tabs>
        <PersonChips all />
        <Everyone kind="home" />
        <Tabs on="H1" go={props.tab} />
      </Screen>
    )
  return (
    <Screen id="H1" title="홈" tabs>
      <PersonChips all />
      <div className="row hello-row">
        <Face />
        <div className="grow">
          <strong className="hello-title">
            {name ? `${name}님, ` : ''}
            {hello}
          </strong>
          <div className="hello-sub">{monthDay(todayIso())}</div>
        </div>
      </div>
      {/* 2차 G6: 진한 첫 카드 하나 → 빠른 칸 한 줄 4칸 → 오늘 카드(다나_2차기준_G6G8G7 1장) */}
      {props.openTimer && <TimingBand open={props.openTimer} />}
      {guardian ? <GuardianFirstCard /> : <SelfFirstCard addMed={props.addMed} />}
      <QuickFour
        guardian={guardian}
        childPhone={subject?.phone_kind === 'child'}
        addMed={props.addMed}
        openRoom={props.openRoom}
        meds={() => props.tab('M6')}
        go={props.go}
      />
      <TodayCard guardian={guardian} openRoom={props.openRoom} />
      <HomeMore go={props.go} visit={() => props.go('visit')} />
      {guardian && <CheerCard onClick={() => props.go('family')} />}
      <Tabs on="H1" go={props.tab} />
    </Screen>
  )
}

/** H1 중요 증상 줄 + H2 홈 아래: 최근 아픈 곳 · 이번 주 복용 · 약 남은 양 · 다음 진료 · 가족 응원(B5 H1·H2) */
function HomeMore(props: { go: (to: ScenarioGo) => void; visit: () => void }) {
  const app = useApp()
  const where = app.person ? { person_id: app.person } : null
  const today = todayIso()
  const recent = useRows('symptom_record', where, 'started_at desc', 30).filter((r) => !r.deleted_at)
  const places = useRows('symptom_place', where).filter((p) => p.important)
  const homeBundles = useRows('med_bundle', where)
  const meds = useRows('medication', where).filter((m) => m.ends_date && String(m.ends_date) >= today)
  const visits = useRows('visit', where, 'starts_at').filter(
    (v) => !v.deleted_at && new Date(String(v.starts_at)).getTime() >= nowMs() - 3 * 3600_000,
  )
  const cheer = useRows('chat_message', where ? { ...where, kind: 'cheer' } : null, 'created_at desc', 1)[0]
  const [week, setWeek] = useState<{ taken: number; total: number; days: (boolean | null)[] } | null>(null)
  useEffect(() => {
    if (!app.person) return
    let live = true
    const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
    Promise.all(days.map((d) => app.store.doses(d, app.person!))).then((all) => {
      if (!live) return
      const flat = all.flat()
      setWeek({
        taken: flat.filter((d) => d.status === 'taken').length,
        total: flat.length,
        days: all.map((ds) => (ds.length === 0 ? null : ds.every((d) => d.status === 'taken'))),
      })
    })
    return () => {
      live = false
    }
  }, [app.store, app.person, app.tick, today])
  const weekStart = addDays(today, -6)
  const { soon, left, visit: next, dday } = supply(meds, visits, today, undefined, homeBundles)
  return (
    <>
      {places.map((p) => {
        const mine = recent.filter((r) => r.place_id === p.id)
        const todayHas = mine.some((r) => r.local_date === today)
        const weekN = mine.filter((r) => String(r.local_date) >= weekStart).length
        return (
          <button key={p.id} className="list-row card" onClick={() => props.go('symptom')}>
            <span className="grow">
              <strong>중요 증상 · {String(p.name)}</strong>
              <small>
                {todayHas ? '오늘 기록 있음' : '오늘 아직 없음'} · 이번 주 {weekN}번
              </small>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </button>
        )
      })}
      {/* 검수 t1808 3장: 왼쪽 제목 · 오른쪽 짧은 요약 · › 한 줄 */}
      {recent.length > 0 && (
        <button className="list-row card home-line" data-testid="H1-recent" onClick={() => props.go('records')}>
          <strong className="grow">최근 아픈 곳</strong>
          <small>
            {String(recent[0].place_name ?? '')} · {sev(recent[0])}
          </small>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
      )}
      {week && week.total > 0 && (
        <button className="list-row card home-line" data-testid="H1-week" onClick={() => props.go('records')}>
          <strong className="grow">이번 주 복용</strong>
          <small>
            {week.total}번 중 {week.taken}번
          </small>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
      )}
      {soon && left !== null && (
        <div className={left <= 7 ? 'card' : 'card soft'}>
          <strong>약 남은 양{left <= 7 ? ' · 곧 떨어져요' : ''}</strong>
          <small style={{ display: 'block' }} className="sub">
            {String(soon.name)} · {left}일치 남았어요 · {monthDay(String(soon.ends_date))}까지
          </small>
        </div>
      )}
      {next && (
        <button className="list-row card" onClick={props.visit}>
          <span className="grow">
            <strong>다음 진료 · {monthDay(localDay(next.starts_at))}</strong>
            <small>{dday !== null && dday <= 0 ? '오늘' : `D-${dday}`} · 진료 때 보여 줄 한 장</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
      )}
      {cheer && (
        <div className="card soft">
          <strong>{nameOf(app.persons, String(cheer.sender_id)) || '가족'}의 응원</strong>
          <div>{String(cheer.body)}</div>
        </div>
      )}
    </>
  )
}

/** M6 내 약: 때마다 묶음 카드, 남은 양 띠 */
export function MyMeds(props: {
  tab: (t: Tab) => void
  addMed: () => void
  open: (bundleId: string) => void
  /** B3 M7: 시각 카드의 일정들 */
  editTime: (scheduleIds: string[]) => void
  prn: () => void
}) {
  const app = useApp()
  const [ended, setEnded] = useState(false)
  const [pause, setPause] = useState(false)
  const can = useCanWrite()
  const one = !(app.everyone && app.persons.length > 1)
  return (
    <Screen
      id="M6"
      title={one ? '내 약' : '내 약 · 전체'}
      tabs
      right={
        one && can && !ended ? (
          <button className="m6-pause" data-testid="M6-pause" onClick={() => setPause(true)}>
            알림 쉬기
          </button>
        ) : undefined
      }
    >
      <PersonChips all />
      {app.everyone && app.persons.length > 1 ? (
        <>
          <Everyone kind="meds" />
          <Tabs on="M6" go={props.tab} />
        </>
      ) : (
        <MyMedsOne {...props} ended={ended} setEnded={setEnded} pause={pause} setPause={setPause} />
      )}
    </Screen>
  )
}

function MyMedsOne(props: {
  tab: (t: Tab) => void
  addMed: () => void
  open: (bundleId: string) => void
  /** B3 M7: 시각 카드의 일정들 */
  editTime: (scheduleIds: string[]) => void
  prn: () => void
  ended: boolean
  setEnded: (v: boolean) => void
  pause: boolean
  setPause: (v: boolean) => void
}) {
  const app = useApp()
  const can = useCanWrite()
  const { ended, setEnded, pause, setPause } = props
  const where = app.person ? { person_id: app.person } : null
  const bundles = useRows('med_bundle', where)
  const meds = useRows('medication', where)
  const schedules = useRows('dose_schedule', where)
  const items = useRows('schedule_item', where)
  const life = useRows('life_time', where)
  const timeOf = (s: (typeof schedules)[number]) =>
    String(s.fixed_time ?? life.find((l) => l.slot === s.slot)?.at_time ?? '')
  const visits = useRows('visit', where)
  const prnRules = useRows('prn_rule', where)
  const supplyLine = supply(meds, visits, todayIso(), undefined, bundles).line
  // D-045 M9: 정한 날까지만 먹는 묶음은 그날이 지나면 '끝난 약'에
  const today = todayIso()
  const overByDate = (b: (typeof bundles)[number]) => {
    const sc = schedules.filter((x) => x.bundle_id === b.id)
    return sc.length > 0 && sc.every((x) => x.ends_date && String(x.ends_date) < today)
  }
  const endedBundle = (b: Row) => b.status === 'ended' || overByDate(b)
  const liveMeds = meds.filter((m) => {
    const b = bundles.find((x) => x.id === m.bundle_id)
    return !m.deleted_at && b && !endedBundle(b) && (!m.ends_date || String(m.ends_date) >= today)
  })
  const endedMeds = meds.filter((m) => !m.deleted_at && !liveMeds.includes(m))
  // B3 M6(와이어프레임 B4 v4.5): 같은 시각 · 식전/식후는 카드 하나(묶음을 넘어 합침), 필요할 때 약은 맨 아래 카드
  const cards = new Map<
    string,
    { title: string; time: string; first: Row; ids: string[]; rows: { med: Row; amount: number }[] }
  >()
  const liveIds = new Set(liveMeds.map((m) => String(m.id)))
  for (const s of currentSchedules(schedules, today)) {
    const t = timeOf(s)
    const key = `${t}|${String(s.meal ?? '')}`
    const its = items.filter((i) => i.schedule_id === s.id && liveIds.has(String(i.medication_id)))
    if (!its.length) continue
    let c = cards.get(key)
    if (!c) {
      const meal =
        s.meal === 'after' ? ' · 식후' : s.meal === 'before' ? ' · 식전' : s.meal === 'between' ? ' · 식간' : ''
      const name = s.slot ? SLOT_LABEL[s.slot as Slot] : '직접'
      c = { title: `${name} ${clock12(t)}${meal}`, time: t, first: s, ids: [], rows: [] }
      cards.set(key, c)
    }
    c.ids.push(String(s.id))
    for (const i of its) {
      const m = meds.find((x) => x.id === i.medication_id)
      if (m && !c.rows.some((r) => r.med.id === m.id))
        c.rows.push({ med: m, amount: Number(i.amount ?? m.amount ?? 1) })
    }
  }
  const timed = [...cards.values()].sort((x, y) => x.time.localeCompare(y.time))
  const prnMeds = liveMeds.filter((m) => m.is_prn)
  const left = (m: Row) => {
    if (!m.ends_date) return ''
    const n = Math.round((Date.parse(String(m.ends_date)) - Date.parse(today)) / 86_400_000) + 1
    return n > 0 && n <= 7 ? ` · ${n}일치 남음` : ''
  }
  return (
    <>
      <PauseBand person={app.person} />
      <div className="m6-filter">
        <div className="chips" role="tablist">
          <button
            role="tab"
            aria-selected={!ended}
            className={!ended ? 'chip s on' : 'chip s'}
            onClick={() => setEnded(false)}
          >
            먹는 중 {liveMeds.length}
          </button>
          <button
            role="tab"
            aria-selected={ended}
            className={ended ? 'chip s on' : 'chip s'}
            onClick={() => setEnded(true)}
          >
            끝난 약 {endedMeds.length}
          </button>
        </div>
        {/* D-076: 보기만이면 약 추가 길 없음 */}
        {can && (
          <button className="btn s accent" data-testid="M6-add" onClick={props.addMed}>
            ＋ 새 약 추가
          </button>
        )}
      </div>
      {!can && (
        <p className="sub" data-testid="M6-readonly">
          보기만이라 약을 더하거나 바꿀 수 없어요
        </p>
      )}
      {!ended && timed.length === 0 && prnMeds.length === 0 && (
        <div className="empty">
          <Badge d={ICONS.pill} />
          <p className="sub">아직 적은 약이 없어요. 약봉투를 보고 넣어 보세요.</p>
        </div>
      )}
      {!ended &&
        timed.map((c) => (
          <div key={`${c.time}${c.title}`} className="card m6-card" data-testid="M6-card">
            <div className="m6-head">
              <b className="grow">{c.title}</b>
              {can && (
                <button className="mn-more" data-testid="M6-edit" onClick={() => props.editTime(c.ids)}>
                  고치기 ›
                </button>
              )}
            </div>
            {c.rows.map(({ med, amount }) => (
              <div key={String(med.id)} className="m6-row">
                <span className="grow">{String(med.name)}</span>
                <small>
                  {amountLabel(amount, String(med.unit ?? '정'))}
                  {left(med)}
                </small>
              </div>
            ))}
          </div>
        ))}
      {!ended && prnMeds.length > 0 && (
        <div className="card m6-card" data-testid="M6-prn">
          <div className="m6-head">
            <b className="grow">필요할 때만</b>
            {can && (
              <button className="mn-more" onClick={props.prn}>
                고치기 ›
              </button>
            )}
          </div>
          {prnMeds.map((m) => {
            const r = prnRules.find((x) => x.medication_id === m.id)
            const hint = [
              r?.max_per_day ? `하루 ${Number(r.max_per_day)}번까지` : '',
              r?.interval_hint_min ? `${Math.round(Number(r.interval_hint_min) / 60)}시간 간격` : '',
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <div key={String(m.id)} className="m6-row">
                <span className="grow">{String(m.name)}</span>
                <small>{hint}</small>
              </div>
            )
          })}
        </div>
      )}
      {ended && endedMeds.length === 0 && (
        <div className="empty">
          <Badge d={ICONS.pill} />
          <p className="sub">끝난 약이 없어요</p>
        </div>
      )}
      {ended &&
        bundles
          .filter((b) => endedMeds.some((m) => m.bundle_id === b.id))
          .map((b) => (
            <button key={String(b.id)} className="card m6-card m6-ended" onClick={() => props.open(String(b.id))}>
              <div className="m6-head">
                <b className="grow">{String(b.name)}</b>
                <span className="chev" aria-hidden>
                  ›
                </span>
              </div>
              {endedMeds
                .filter((m) => m.bundle_id === b.id)
                .map((m) => (
                  <div key={String(m.id)} className="m6-row">
                    <span className="grow">{String(m.name)}</span>
                    <small>{m.ends_date ? `${monthDay(String(m.ends_date))}까지` : ''}</small>
                  </div>
                ))}
            </button>
          ))}
      {supplyLine && !ended && (
        <p className="m6-supply" role="status">
          {supplyLine}
        </p>
      )}
      {pause && app.person && <PauseSheet person={app.person} onClose={() => setPause(false)} />}
      <Tabs on="M6" go={props.tab} />
    </>
  )
}

/** 12시간 시각(8:00 · 1:00 · 7:00), 와이어프레임 M6 */
function clock12(t: string): string {
  const [h, m] = t.split(':').map(Number)
  if (Number.isNaN(h)) return ''
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m ?? 0).padStart(2, '0')}`
}

/** ½ 단위 양(1정 · ½정 · 1½정) */
function amountLabel(n: number, unit: string): string {
  const whole = Math.floor(n)
  const half = n - whole >= 0.5
  return whole === 0 && half ? `½${unit}` : `${whole}${half ? '½' : ''}${unit}`
}

/** X1 더보기 (S2: 알림 권한·생활 시간만. 나머지는 S3·S4) */
export function More(props: {
  tab: (t: Tab) => void
  lifeTime: () => void
  places: () => void
  records: () => void
  invite: () => void
  visit: () => void
  alarm: () => void
  info: () => void
  display: () => void
  help?: () => void
  appInfo?: () => void
  recommend?: () => void
}) {
  const support = useSupportState()
  return (
    <Screen id="X1" title="더보기" tabs>
      <PersonChips />
      <p className="section">기록과 진료</p>
      <div className="group">
        <button className="list-row" onClick={props.visit}>
          <MoreIcon d="M5 5h14v14H5zM9 9h6M9 13h6M9 17h3" />
          <span className="grow">
            <strong>진료</strong>
            <small>다음 진료 · 보여 줄 한 장 · 지난 한 장</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        <button className="list-row" onClick={props.records}>
          <MoreIcon d="M5 5h14v14H5zM5 9h14M9 3v4M15 3v4" />
          <span className="grow">
            <strong>지난 기록</strong>
            <small>하루 · 아픈 곳 · 약</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        <button className="list-row" onClick={props.places}>
          <MoreIcon d="M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
          <span className="grow">
            <strong>아픈 곳 목록</strong>
            <small>중요 증상 · 보이기</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
      </div>
      <p className="section">가족과 생활</p>
      <div className="group">
        <button className="list-row" onClick={props.invite}>
          <MoreIcon d="M8 8m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 19c0-3 2.2-5 5-5s5 2 5 5M16.5 9.5m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M13 19c.3-2.4 1.8-4 3.5-4s3.2 1.6 3.5 4" />
          <span className="grow">
            <strong>가족</strong>
            <small>같이 보는 가족 · 초대 · 아이 폰 잇기</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        <button className="list-row" onClick={props.lifeTime}>
          <MoreIcon d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2" />
          <span className="grow">
            <strong>생활 시간</strong>
            <small>아침 · 점심 · 저녁 · 자기 전 · 일하는/학교 시간</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        {/* FR-PLT-009 앱 추천하기(X15): 정해진 소개 글 + 공유, 개인 정보 없음 */}
        {props.recommend && (
          <button className="list-row" data-testid="X1-recommend" onClick={props.recommend}>
            <MoreIcon d="M18 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM6 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM18 15a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM8 11l8-4M8 13l8 4" />
            <span className="grow">
              <strong>앱 추천하기</strong>
              <small>다나를 아는 분께 소개 글 보내기</small>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </button>
        )}
      </div>
      <p className="section">설정</p>
      <div className="group">
        <button className="list-row" onClick={props.alarm}>
          <MoreIcon d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" />
          <span className="grow">
            <strong>알림</strong>
            <small>울리는 방식 · 미리 알림 · 폰 허락 · 밤 정리</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        <button className="list-row" onClick={props.display}>
          <MoreIcon d="M4 18L9 6l5 12M6 14h6M15 18l3-7 3 7M16 16h4" />
          <span className="grow">
            <strong>화면</strong>
            <small>글자 크기 · 색 · 보는 방식 · 앱 잠금 · 화면 캡처</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        <button className="list-row" onClick={props.info}>
          <MoreIcon d="M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
          <span className="grow">
            <strong>내 정보</strong>
            <small>부르는 이름 · 급할 때 걸 번호 · 동의 다시 보기</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        {/* 도움·문의(v0.82 X10): 원격 스위치 support가 켜졌을 때만(파일럿 끔) */}
        {support.on && props.help && (
          <button className="list-row" data-testid="X1-help" onClick={props.help}>
            <MoreIcon d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01" />
            <span className="grow">
              <strong>
                도움·문의
                {support.newAnswers > 0 && (
                  <span className="pill on" data-testid="X1-help-new">
                    {' '}
                    답 {support.newAnswers}
                  </span>
                )}
              </strong>
              <small>자주 묻는 질문 · 묻고 답하기 · 오류 신고</small>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </button>
        )}
        {/* FR-PLT-005 앱 정보(X14): support 스위치와 상관없이 늘 보임(파일럿에도) */}
        {props.appInfo && (
          <button className="list-row" data-testid="X1-appinfo" onClick={props.appInfo}>
            <MoreIcon d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v6M12 7.5v.5" />
            <span className="grow">
              <strong>앱 정보</strong>
              <small>판 · 업데이트 확인 · 처리방침 · 약관</small>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </button>
        )}
      </div>
      <Tabs on="X1" go={props.tab} />
    </Screen>
  )
}
