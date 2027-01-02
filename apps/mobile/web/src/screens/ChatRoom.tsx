import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { ReportLink } from './Help'
import { nameOf, RECENT, useApp, useRelationName, useRows, useWriterName, useWriteState } from '../app/context'
import { ampmIn } from '../app/timePick'
import { addDays, hhmm, localDay, localToDate, monthDay } from '../app/time'
import { BODY_WORDS, healthLine, healthNote, logHealth, type HealthKind } from '../data/health'
import { runScenarios, scenarioSend, scenarioWhy } from '../data/scenarioRun'
import { newId, todayIso } from '../data/store'
import { forFamily, isMyAlert, markRead, oneAlertEach, oneNoRecordEach } from '../data/reads'
import { supply } from '../data/supply'
import { sc15Line } from '../data/scenarioLines'
import { startBundleOn } from '../data/bundleStart'
import { ICONS, Next, Screen, Sheet } from '../ui/kit'
import { scenarioButtons, type ScenarioAction, type ScenarioButton } from '../data/scenarioButtons'
import { keepSince, roomName, useChatKeepDays } from '../app/rooms'
import { RoleGuide } from './RoleGuide'
import { FamilyCallSheet, useFamilyPhones } from './Phones'
import { telHref } from '../data/tel'
import type { Dose, Row } from '../bridge/core'
import { Face, MoodPic, Say } from '../ui/yeonami'
import { isPlaceAsk } from '../data/places'
import { PlaceAsk, PlaceSet, usePlaceAsks } from './PlaceAsk'
import { useYesterdayAsk, YesterdayAsk } from './YesterdayAsk'
import { PastDose, usePastDoses, useRoomOccurrences } from './PastDose'
import { PauseSheet } from './Pause'
import {
  HeldSheet,
  MemoFoot,
  memoItems,
  MemoList,
  MemoPages,
  MemoSafe,
  MemoTabs,
  SaidBubble,
  useFamilyMemo,
} from './FamilyMemo'
import { CheerSheet } from './KidRoom'
import { SickCard } from './SickCard'
import { ThanksSheet, useGuardians } from './HomeCards'
import {
  afterLines,
  oneAfterEach,
  answeredAtOf,
  madeAtOf,
  earlierMissed,
  answerable,
  byPlanned,
  countDone,
  done,
  DoseAnswerBar,
  DoseCard,
  nextDose,
  slotName,
  todayState,
  useDoses,
  dosesUnknown,
} from './Dose'
import { BODY } from './HomeFirst'
import { symptomLine } from './Body'
import { FamilyMediaLine, MediaLine } from './SymptomMedia'
import { isMediaNote, mediaNoteRecord, useSymptomMedia } from '../data/symptomMedia'
import { now as nowMs, nowDate } from '../app/clock'
import { truthy } from '../data/rows'
import { botTimeOn, elderUiOn } from '../app/switches'
import { newsLines, newsTitle } from '../data/newsLines'
import { byOther, lineBy, lineKindOf, lineVisible } from '../data/recordLines'
import { earlyMs } from '../data/settings'
import { putRecords, recordsOfQuestion } from '../data/sheetItems'
import { bodyAskOf } from '../data/scenarioRun'
import { useElder } from '../app/useElder'
import { useFamily } from '../data/riskNews'
import { Listen } from '../ui/Listen'
import {
  doseAsk,
  ElderDose,
  ElderDoseFoot,
  ElderPain,
  ElderPainAnswer,
  ElderPainAsk,
  ElderPainFoot,
  ElderPast,
  againText,
  painAskText,
  ElderQuietFoot,
  FamilySays,
  Mine,
  sayClock,
  Stamp,
} from './ElderRoom'
import { ElderRisk, elderRisk } from './ElderRisk'
import { answerElder, elderAnswers, elderAsk, isElderCheck } from '../data/elderCheck'
import { ASK_AFTER_MS, BETTER, STILL, answerPain, askable, isPainCheck, madeAt, painCheckOf } from '../data/painCheck'
import { CIcon } from '../ui/colorIcons'
import { isIosShell } from '../ui/ios'
import { phoneWords } from '../ui/phoneWords'

type Pending = { at: number; dose?: Dose; msg?: Row }
/** 위험 소식이 가리키는 기록의 아픈 곳 이름(폰 사본에서만 읽음) */
function RiskWhere(props: { recordId: string }) {
  const rec = useRows('symptom_record', { id: props.recordId })[0]
  if (!rec?.place_name) return null
  return <strong className="risk-where">아픈 곳 · {String(rec.place_name)}</strong>
}

/** H1 '3시간 남음'(지났으면 '지금') */

const symptomDay = (r: Row) => (r.local_date ? String(r.local_date) : localDay(r.created_at))

/** 보관 기간 안에 적은 아픈 곳 기록(D-1231-01: 날이 바뀌어도 대화방에 남는다) */
function useSymptomsSince(person: string | null, since: string): Row[] {
  return useRows('symptom_record', person ? { person_id: person } : null, 'created_at desc', RECENT).filter(
    (r) => symptomDay(r) >= since && !r.deleted_at,
  )
}

export type ScenarioGo =
  | 'symptom'
  | 'places'
  | 'night'
  | 'records'
  | 'week'
  | 'trend'
  | 'pains'
  | 'alarm'
  | 'visit'
  | 'add'
  | 'prn'
  | 'invite'
  | 'invitePhone'
  | 'info'
  | 'family'
  | 'kidSettings'
  | 'phones'
  | 'calendar'
  | 'display'
  | 'settings'
  | 'chatKeep'
  | 'personAlarm'
  | 'people'

/** F-02: 시나리오 동작 이름 → 갈 화면(동작이 화면 이동만일 때). 나머지 동작은 answer() 안에서 */
const ACTION_GO: Partial<Record<ScenarioAction, ScenarioGo>> = {
  open_symptom: 'symptom',
  open_night_close: 'night',
  open_records: 'records',
  add_med: 'add',
  resend_invite: 'invite',
  open_phone_settings: 'alarm',
  open_visit: 'visit',
  open_sheet: 'visit',
  add_to_sheet: 'visit',
}

/** 할 일 띠 한 줄(C1 접힌 띠 · C11 펼친 띠) */
type Prep = { key: string; short: string; label: string; hint: string; run: () => void }

/** C1/C2 대화방: 오늘 약 물음 카드 → 답하면 기록 줄. 여남이가 먼저 거는 말(시나리오). 할 일은 머리 아래 띠(C11) */
export function ChatRoom(props: {
  onBack: () => void
  addMed: () => void
  go: (to: ScenarioGo) => void
  /** 어르신 화면: 다시 여쭤보기에 '아직 아파요' → 그 곳의 정도를 다시 고르기 */
  stillHurts?: (record: Row) => void
  openBundle?: (id: string) => void
  /** SC03 시간 바꾸기 → M7(그 일정의 시각 카드) */
  openTime?: (scheduleIds: string[]) => void
  /** C11 '내일 진료' · SC14 → X9 보여 줄 한 장 */
  openSheet?: (visitId?: string) => void
  /** F4 응원 문구 고치기 › → F6 */
  phrases?: () => void
  /** '초대를 수락했어요' 소식: 아직 확인 전인 초대면 [확인하기] → 마지막 확인(ACK) */
  confirms?: string[]
  openConfirm?: () => void
}) {
  const app = useApp()
  const writerName = useWriterName(app.person)
  const relationName = useRelationName(app.person)
  const doses = useDoses()
  const where = app.person ? { person_id: app.person } : null
  const meds = useRows('medication', where)
  const rawMsgs = useRows('chat_message', where, 'created_at desc', RECENT)
  const occRows = useRoomOccurrences(app.person)
  const allMsgs = oneAlertEach([...rawMsgs].reverse(), app.me)
  const scenarioDefs = useRows('scenario_def', {})
  const links = useRows('care_link', where)
  const keepDays = useChatKeepDays()
  // X16 보관 기간: 그 기간 안의 대화만(열린 물음은 기간이 지나도 남김). 기록(약·몸)은 지우지 않는다
  const since = keepSince(todayIso(), keepDays)
  const msgs = allMsgs.filter((m) => m.state === 'open' || localDay(m.created_at) >= since)
  const title = roomName({ person: app.person, me: app.me, persons: app.persons })
  const next = nextDose(doses)
  const manages = links.some((l) => l.guardian_id === app.me && l.permission === 'manage' && !l.deleted_at)
  // D-1226-28 · 명세 C1: 대신 적기가 꺼진 보호자(보기만)에게는 적는 길을 보이지 않는다. 응원 · 보기는 그대로
  const denied = useWriteState() === 'no'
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
  // 자주 아픈 곳 · 새 약 뒤 적을 곳(SC19 · SC20): 본인 방이거나 스스로 답하지 않는 사람을 챙기는 보호자가 열 때.
  // 어르신 화면에는 목록을 고치는 곳이 없어 보호자 방에서만 묻는다
  const { elder: elderLook, known } = useElder()
  const elder = elderLook && app.person === app.me
  const elderPhone = elderUiOn() && truthy(app.persons.find((p) => p.id === app.person)?.large_text)
  const placeAsk = usePlaceAsks(
    app.person,
    app.person === app.me ? known && !elder : manages && !denied && (subjectKind !== 'own' || elderPhone),
  )
  // C1y 어제 안 적은 약: 본인 방, 또는 스스로 답하지 않는 사람을 챙기는 보호자 방(폰을 가진 어른은 본인 폰에서만)
  const lateAsk = useYesterdayAsk(
    app.person === app.me ? known && !elder : manages && !denied && (subjectKind !== 'own' || elderPhone),
    nowMs(),
  )
  const buttonsOf = (m: Row): ScenarioButton[] => {
    const all = scenarioButtons(
      String(m.scenario_code ?? ''),
      scenarioDefs.find((d) => d.code === m.scenario_code)?.buttons,
    )
    if (!denied) return all
    // 보기만 보호자는 나에게 온 소식에만 답한다(확인 · 전화하기)
    return isMyAlert(m, app.me) ? all.filter((b) => b.action !== 'proxy_record') : []
  }
  async function answer(m: Row, b: ScenarioButton) {
    await app.store.write('chat_message', { id: m.id, state: 'answered' })
    if (m.scenario_code)
      app.people.metric('scenario_answered', {
        code: String(m.scenario_code),
        answer: String(
          Math.max(
            0,
            buttonsOf(m).findIndex((x) => x.label === b.label),
          ),
        ),
      })
    const subject = String(m.subject_key ?? '')
    if (b.action === 'prn_recheck' && subject.startsWith('prn:'))
      await app.store.write('prn_dose', { id: subject.slice(4), recheck_answer: b.label })
    if (b.action === 'pick_start_date' && b.arg && subject.includes('SC04:'))
      await startBundleOn(
        app.store,
        String(app.person),
        subject.split('SC04:')[1],
        b.arg === 'tonight' ? todayIso() : addDays(todayIso(), 1),
        todayIso(),
      )
    app.bump()
    setCatchUp(false)
    // SC15 그만 먹어요 → 그 묶음 고치기(그만 먹기는 거기서 한 번 더 확인)
    if (b.action === 'stop_med' && subject.startsWith('bundle:')) return props.openBundle?.(subject.slice(7))
    if (b.action === 'pick_start_date' && !b.arg && subject.includes('SC04:'))
      return props.openBundle?.(subject.split('SC04:')[1])
    if (b.action === 'pause_alarm') return setPauseOpen(true)
    if (b.action === 'proxy_record') return setProxy(true)
    if (b.action === 'change_time' && subject.startsWith('SC03:')) return props.openTime?.([subject.split(':')[1]])
    if (b.action === 'open_phone_settings') {
      // 아이폰은 알림과 알람을 따로 묻고, 전에 거절했으면 설정을 연다 → 꺼진 것 하나만
      const ask = isIosShell()
        ? app.store.requestPermission(alarmOff === 'notifications' ? 'notifications' : 'exactAlarm', { settings: true })
        : app.store.requestPermission('exactAlarm')
      await ask.catch(() => undefined)
      return
    }
    // SC14 볼게요 · SC09 한 장 보기 → 다음 진료의 보여 줄 한 장(X9). 진료가 없으면 진료(X2)
    if ((b.action === 'open_visit' || b.action === 'open_sheet') && nextVisit && props.openSheet)
      return props.openSheet(String(nextVisit.id))
    // SC05 넣어 둘게요 · SC16 진료 한 장에 넣기 → 그 물음이 말한 기록을 다음 한 장에 넣고 한 장(X9)을 연다
    if (b.action === 'add_to_sheet' && app.person) {
      // 보기만 하는 보호자는 넣지 않고 한 장만 연다
      if (!denied && (await putRecords(app.store, app.person, await recordsOfQuestion(app.store, m)))) app.bump()
      if (props.openSheet) return props.openSheet()
    }
    const to = ACTION_GO[b.action]
    if (to) props.go(to)
  }
  const asks = !denied && doses.some((d) => answerable(d, nowMs()))
  const allDone = doses.length > 0 && doses.every((d) => d.status === 'taken' || d.status === 'not_taken')
  // C4 답 안 한 물음: 시각이 지난 기록 없는 약 + 열린 여남이 물음. 최근 것부터
  const now = nowMs()
  // D-075: pending 거르기가 self를 쓰므로 먼저(선언 전 사용 → 방이 하얗게 멈춤)
  const self = app.person === app.me
  const guardians = useGuardians()
  const [thanks, setThanks] = useState(false)
  // C2t(명세 v4.123): 마지막 응원이 가족이 보낸 것이면 그 말풍선에 '고마움 보내기'. 내가 답하면 내린다(홈 줄과 같은 규칙)
  const lastCheer = [...allMsgs].reverse().find((m) => m.kind === 'cheer')
  const thanksFor =
    self && !elder && guardians.length > 0 && lastCheer && lastCheer.sender_id !== app.me ? lastCheer.id : null
  // 가족에게 간 '많이 아파요 · 중요 증상' 소식(D-1226-11)은 적은 본인 방에 되풀이하지 않는다(아이 폰 K4와 같게)
  // 어르신 방은 줄 안의 시각도 오전 · 오후로(D-1226-66)
  const at12 = (text: string) => (elder ? ampmIn(text) : text)
  const helpers = useFamily(app.person)
  const shown = (m: Row) => !(self && forFamily(m)) && !(isPlaceAsk(m) && (elder || !placeAsk))
  const pending: Pending[] = [
    ...doses
      .filter((d) => !done(d) && localToDate(d.movedAt ?? d.plannedAt).getTime() <= now)
      .map((d) => ({ at: localToDate(d.movedAt ?? d.plannedAt).getTime(), dose: d })),
    ...msgs
      .filter((m) => m.state === 'open' && m.scenario_code !== 'SC12' && shown(m))
      .map((m) => ({ at: Date.parse(String(m.created_at ?? '')) || 0, msg: m })),
  ].sort((a, b) => b.at - a.at)
  const family = links.filter((l) => l.guardian_id !== app.person && !l.deleted_at)
  // 가족 메모 탭: 보호자는 늘, 환자 본인은 가족이 연결된 뒤(또는 남은 메모가 있을 때). 어르신 화면에는 없다
  const memos = useFamilyMemo({ person: app.person, on: known && !elder, always: !self || family.length > 0 })
  const onMemos = memos.tab === 'memo'
  const [plus, setPlus] = useState(false)
  // D-617-10: 답 칸이 받을 회차(대화의 약 카드를 눌러 고름)
  const [pick, setPick] = useState<string | null>(null)
  const [proxy, setProxy] = useState(false)
  const [cheerOpen, setCheerOpen] = useState(false)
  const [health, setHealth] = useState<HealthKind | null>(null)
  const [healthDone, setHealthDone] = useState('')
  useEffect(() => {
    if (!healthDone) return
    const t = setTimeout(() => setHealthDone(''), 6000)
    return () => clearTimeout(t)
  }, [healthDone])
  // S4 그 자리 답(와이어프레임 S4): 몸 상태는 시트가 아니라 대화 속 물음 + 아래 답 줄
  const bodyRow = useRows(
    'health_log',
    app.person ? { person_id: app.person, local_date: todayIso(), kind: 'body' } : null,
  ).find((r) => !r.deleted_at)
  const bodyNow = bodyRow?.value === undefined || bodyRow?.value === null ? null : String(bodyRow.value)
  async function healthSaved(line: string | null) {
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
  }
  async function saveBody(v: string) {
    if (!app.person) return
    await logHealth(app.store, { person: app.person, me: app.me ?? app.person, kind: 'body', value: v })
    await healthSaved(healthLine('body', v))
  }
  const [pauseOpen, setPauseOpen] = useState(false)
  // C11 남은 준비(O10 준비 완료·OG8~OG10 알림 허락을 대신해 대화방에서 하나씩): 알림 · 가족 · 병 이름
  // F13 실제 허락 상태로: 알림이 꺼졌는지, 정확한 알람만 꺼졌는지
  const [alarmOff, setAlarmOff] = useState<'' | 'notifications' | 'exact'>('')
  // D-758-03: 둘 다 켜진 것을 확인하면 '알림이 늦게 올 수 있어요'(SC12) 카드를 치운다
  const [alarmOk, setAlarmOk] = useState(false)
  useEffect(() => {
    app.store
      .alarmStatus()
      .then((st) => {
        setAlarmOff(!st.notifications ? 'notifications' : !st.exactAlarm ? 'exact' : '')
        setAlarmOk(st.notifications && st.exactAlarm)
      })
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
  // D-096: 머리글 숫자 = 실제로 보이는 줄 수(줄 목록 하나로 세고 그림)
  const prepAll: Prep[] = [
    ...(meds.length === 0
      ? [{ key: 'med', short: '먹는 약', label: '먹는 약 적기', hint: '약이 없으면 알림이 안 와요', run: props.addMed }]
      : []),
    ...(bare && props.openBundle
      ? [
          {
            key: 'bare',
            short: '약 기간',
            label: '약 기간 채우기',
            hint: '끝나기 전에 알려 드려요',
            run: () => props.openBundle!(String(bare.bundle_id)),
          },
        ]
      : []),
    ...(alarmOff === 'notifications'
      ? [{ key: 'alarm', short: '알림', label: '알림 켜기', hint: '꺼져 있어요', run: () => props.go('alarm') }]
      : alarmOff === 'exact'
        ? [
            {
              key: 'exact',
              ...phoneWords().ringPrep,
              run: () => props.go('alarm'),
            },
          ]
        : []),
    ...(family.length === 0
      ? [
          {
            key: 'family',
            short: '가족',
            label: '가족(보호자) 초대하기',
            hint: '많이 아플 때 알 수 있어요',
            run: () => props.go('invite'),
          },
        ]
      : []),
    ...(kidPhone === false
      ? [
          {
            key: 'kid',
            short: '아이 폰',
            label: `${String(subject?.display_name ?? '')} 폰 연결`,
            hint: '아이 폰에서 큰 버튼으로 답해요',
            run: () => props.go('invitePhone'),
          },
        ]
      : []),
    ...(subject && !subject.conditions
      ? [
          {
            key: 'cond',
            short: '병 이름',
            label: '병 이름 적기',
            hint: '진료 한 장에 함께 적혀요',
            run: () => props.go('info'),
          },
        ]
      : []),
  ]
  // 보기만 보호자는 이 폰의 알림 허락만 할 수 있다
  const prep = denied ? prepAll.filter((p) => p.key === 'alarm' || p.key === 'exact') : prepAll
  const [prepOpen, setPrepOpen] = useState(false)
  const [todayOpen, setTodayOpen] = useState(false)
  const [riskPlace, setRiskPlace] = useState<Row | null>(null)
  async function openRiskCard(recordId: string) {
    const rec = (await app.store.select('symptom_record', { id: recordId }))[0]
    const place = rec ? (await app.store.select('symptom_place', { id: rec.place_id }))[0] : undefined
    if (place) setRiskPlace(place)
  }
  const [catchUp, setCatchUp] = useState(false)
  const [memo, setMemo] = useState<string | null>(null)
  const [callPick, setCallPick] = useState(false)
  const familyPhones = useFamilyPhones(app.person) ?? []
  const [line, setLine] = useState('')
  const room = useRows('chat_room', where ? { ...where, kind: 'yeonami' } : null)[0]
  const symptoms = useSymptomsSince(app.person, since)
  const symptomsToday = symptoms.filter((r) => symptomDay(r) === todayIso())
  const past = usePastDoses(app.person, occRows, since)
  const symptomMedia = useSymptomMedia(
    symptoms.map((r) => r.id),
    app.tick,
  )
  // 다시 여쭤보기는 자정을 넘긴 기록에도 이어진다
  const recentPain = useRows('symptom_record', { person_id: app.person }, 'created_at desc', 20)
  const painToday = symptomsToday.length
  // X5 '몸 상태 묻기'를 끄면 '지금은 괜찮아요?'도 묻지 않는다
  const myPs = useRows('person_setting', app.person ? { person_id: app.person } : null)[0]
  const myDs = useRows('device_setting', {})[0]
  // D-617-10: 답한 시각(먹은 시각 · 고친 시각) — 그때 이미 지난 약 시각을 '알려 드릴게요'로 말하지 않게
  const occToday = occRows.filter((o) => String(o.local_date).slice(0, 10) === todayIso())
  const schedRows = useRows('dose_schedule', app.person ? { person_id: app.person } : null)
  const roomBundles = useRows('med_bundle', where)
  const visits = useRows('visit', where)
  const roomItems = useRows('schedule_item', where)
  const roomSupply = supply(meds, visits, todayIso(), undefined, roomBundles, roomItems)
  const nextVisit = roomSupply.visit
  const lastMsg = msgs.length ? String(msgs[msgs.length - 1].id) : ''
  useEffect(() => {
    markRead(app.store, room, app.me).catch(() => undefined)
  }, [app.store, app.me, room, lastMsg])
  // F6 방을 열 때 새 소식 받아 오기
  const { refresh } = app
  useEffect(() => {
    void refresh()
  }, [refresh, app.person])
  // C1: 대화창은 앱을 열면 맨 아래(오늘)에서 시작
  const chatEnd = useRef<HTMLDivElement>(null)
  useEffect(() => {
    chatEnd.current?.scrollIntoView?.({ block: 'end' })
    // 그림이 늦게 그려져 높이가 바뀌는 때도 한 번 더
    const t = setTimeout(() => chatEnd.current?.scrollIntoView?.({ block: 'end' }), 120)
    return () => clearTimeout(t)
  }, [lastMsg, doses.length, health, lateAsk?.id, onMemos, memos.pages.length])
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
  const openQuestion = msgs.some((m) => m.state === 'open' && shown(m) && m.scenario_code !== 'SC12')
  // C11 '지금 챙길 것'(대화로): 약 3일치 이하 · 내일 진료
  const soonLeft = roomSupply.left !== null && roomSupply.left <= 3 ? roomSupply.left : null
  const tomorrowVisit = roomSupply.dday === 1 ? nextVisit : undefined

  // ── 아래 줄 ─────────────────────────────────────────────
  // C1(G8): 답할 약 물음이 있으면 답 줄만. C4: '답 안 한 물음'을 누르면 그 물음의 답 줄
  // C2: 답한 뒤 [아픈 곳 기록하기 | ＋]. C11 · SC: 열린 물음 · 할 일이 있으면 [＋ | 메시지 적기](적은 글은 메모로)
  // 보호자 방(F3): [대신 적기 | 응원 보내기 | ＋]
  const plusBtn = (
    <button className="btn sq" aria-label="더 하기" data-testid="C1-plus" onClick={() => setPlus(true)}>
      ＋
    </button>
  )
  const catchItem = catchUp ? pending[0] : undefined
  let foot: ReactNode
  // E2 · E2b 어르신 대화방: 가장 늦게 물은 약부터 답하고, 물음이 없으면 큰 단추 둘
  const due = elder ? byPlanned(doses).filter((d) => answerable(d, now)) : []
  const ask = due[due.length - 1]
  // E2r 다시 여쭤보기: 약에 먼저 답하고 나서 단추가 나온다
  const painAsk = elder ? elderAsk(app.me!, recentPain, rawMsgs, now) : null
  if (elder)
    foot = ask ? (
      <ElderDoseFoot dose={ask} many={due.length > 1 || Boolean(painAsk)} />
    ) : painAsk ? (
      <ElderPainFoot
        onAnswer={async (better) => {
          await answerElder(app.store, { ...painAsk, me: app.me!, better })
          app.bump()
          if (!better) props.stillHurts?.(painAsk.record)
        }}
      />
    ) : (
      <ElderQuietFoot sick={() => props.go('symptom')} />
    )
  else if (health === 'body')
    foot = (
      <div className="room-foot" role="group" aria-label="몸 상태 답하기" data-testid="S4-bar">
        <div className="tl">↳ &lsquo;오늘 몸은 어땠어요?&rsquo;에 답하기</div>
        <div className="s4-btns">
          {Object.entries(BODY_WORDS).map(([v, w]) => (
            <button
              key={v}
              className={`btn${bodyNow === v ? ' on' : ''}`}
              aria-pressed={bodyNow === v}
              data-testid={`S4-${v}`}
              onClick={() => void saveBody(v)}
            >
              {bodyNow === v ? `✓ ${w}` : w}
            </button>
          ))}
        </div>
        <button className="link" onClick={() => setHealth(null)}>
          나중에
        </button>
      </div>
    )
  else if (catchItem?.msg)
    foot = (
      <div className="room-foot" role="group" aria-label="이어서 답하기">
        <div className="tl">
          ↳ 1/{pending.length} · &lsquo;{hhmm(String(catchItem.msg.created_at ?? ''))} {newsTitle(catchItem.msg.body)}
          &rsquo;에 답하기
        </div>
        <div className="btn-row">
          {buttonsOf(catchItem.msg).map((b, i) => (
            <button key={b.label} className={i === 0 ? 'btn pri' : 'btn'} onClick={() => answer(catchItem.msg!, b)}>
              {b.label}
            </button>
          ))}
          <button className="btn" onClick={() => setCatchUp(false)}>
            나중에
          </button>
        </div>
        <div className="tl">늦게 한 답은 물은 때와 함께 남아요</div>
      </div>
    )
  else if (catchItem?.dose || asks)
    foot = (
      <DoseAnswerBar doses={catchItem?.dose ? [catchItem.dose] : doses} force={Boolean(catchItem?.dose)} pick={pick}>
        {catchItem && (
          <button className="btn text" onClick={() => setCatchUp(false)}>
            나중에
          </button>
        )}
      </DoseAnswerBar>
    )
  else if (!self)
    // 보호자 방(B4 F3/G3): 대신 적기 · 응원 보내기
    foot = (
      <div className="room-foot">
        <div className="btn-row">
          {!denied && (
            <button className="btn pri" data-testid="C1-record" onClick={() => setProxy(true)}>
              대신 적기
            </button>
          )}
          <button className={denied ? 'btn pri' : 'btn'} data-testid="C1-cheer" onClick={() => setCheerOpen(true)}>
            응원 보내기
          </button>
          {plusBtn}
        </div>
      </div>
    )
  else if (openQuestion || prep.length > 0 || line)
    foot = (
      <div className="room-foot">
        <div className="btn-row">
          {plusBtn}
          <input
            className="field grow chat-input"
            aria-label="메시지 적기"
            placeholder="메시지 적기"
            maxLength={500}
            value={line}
            onChange={(e) => setLine(e.target.value)}
          />
          {line.trim() && (
            <button className="btn sq pri" aria-label="보내기" onClick={() => saveMemo(line)}>
              ↑
            </button>
          )}
        </div>
      </div>
    )
  else
    foot = (
      <div className="room-foot">
        <div className="btn-row">
          <button className="btn pri l grow" data-testid="C2-symptom" onClick={() => props.go('symptom')}>
            <Icon d={BODY} />
            아픈 곳 기록하기
          </button>
          {plusBtn}
        </div>
      </div>
    )

  // ── 대화 줄: 말 · 약 물음을 시각 순서로, 날짜가 바뀌면 구분선 ─────────────
  // 12/20 희성님 캡처: 보호자 '기록이 아직 없어요'(S7)가 기록과 거의 같은 때 서버 주기 작업에서 만들어지면
  // 기록 뒤에 거짓 말풍선이 남는다 → 그 회차가 이미 기록됐고 말풍선이 기록 뒤에 생긴 것이면 보이지 않는다.
  // 기록 전에 온 말풍선은 적은 뒤에도 그대로 남긴다(R-1230-02, 희성님 12/31 18:33)
  const staleNoRecord = (m: Row) => {
    const key = String(m.subject_key ?? '')
    if (!key.startsWith('alert:no_record:')) return false
    // D-0101-04: 같은 시각 회차가 둘이면 말풍선 하나에 회차가 둘 다 적힌다 → 둘 다 기록된 뒤에 온 것만 숨긴다
    return key
      .split(':')[2]
      .split(',')
      .every((id) => {
        const occ = occRows.find((o) => String(o.id) === id)
        if (!occ || (occ.status !== 'taken' && occ.status !== 'not_taken')) return false
        const recorded = Date.parse(String(occ.updated_at ?? occ.taken_at ?? ''))
        return Number.isFinite(recorded) && (Date.parse(String(m.created_at ?? '')) || 0) >= recorded
      })
  }
  const items: { at: number; day: string; key: string; node: ReactNode }[] = [
    ...oneNoRecordEach(
      msgs
        .filter((m) => !(self && alarmOk && m.scenario_code === 'SC12' && m.state === 'open'))
        .filter(
          (m) =>
            !isMediaNote(m) &&
            !isPainCheck(m) &&
            !(elder && isElderCheck(m)) &&
            shown(m) &&
            !staleNoRecord(m) &&
            lineVisible(m, app.me, app.person),
        ),
    ).map((m) => ({
      at: Date.parse(String(m.created_at ?? '')) || 0,
      day: localDay(m.created_at),
      key: String(m.id),
      node: renderMsg(m),
    })),
    ...past.map((p) => ({
      at: localToDate(p.dose.plannedAt).getTime(),
      day: String(p.row.local_date).slice(0, 10),
      key: `past-${p.row.id}`,
      node: elder ? <ElderPast {...p} /> : <PastDose {...p} />,
    })),
    ...doses
      // F12 아직 오지 않은 때의 물음은 미리 띄우지 않는다(지났거나 1시간 안, 답한 것만). 다음 약은 위 요약에
      // 어르신 방은 시각이 된 물음만(일찍 답하는 단추가 없다)
      .filter((d) => d.status || localToDate(d.movedAt ?? d.plannedAt).getTime() - nowMs() <= (elder ? 0 : earlyMs()))
      .map((d) => ({
        at: localToDate(d.plannedAt).getTime(),
        day: todayIso(),
        key: `dose-${d.id}`,
        node: elder ? (
          <ElderDose dose={d} row={occToday.find((o) => o.id === d.id)} />
        ) : (
          <DoseCard key={d.id} dose={d} bar onPick={denied ? undefined : () => setPick(d.id)} />
        ),
      })),
  ]
  // C2: 답한 약 다음에 여남이 한 줄 — '잘 챙기셨어요. 점심 약은 12:30에 알려 드릴게요'
  // D-617-09 · CT-12-01: 아픈 곳을 적으면 대화에 '머리 · 보통 1:31 기록됨' 한 줄(적은 시각 자리)
  for (const r of symptoms) {
    // 사진 · 영상이 이 폰에 없고 다른 사람이 남긴 말이 있으면 '○○ 폰에 있어요'
    const note = allMsgs.find((m) => isMediaNote(m) && mediaNoteRecord(m) === r.id && m.sender_id !== app.me)
    // 지난 날 것을 나중에 적었으면 그날 아팠던 때 자리에(날짜 줄이 뒤섞이지 않게)
    const day = symptomDay(r)
    const late = day < todayIso() && localDay(r.created_at) !== day
    items.push({
      at: Date.parse(String((late ? r.started_at : r.created_at) ?? '')) || 0,
      day,
      key: `sym-${r.id}`,
      node: (
        <>
          {elder && r.entered_by === app.me ? (
            <ElderPain record={r} family={helpers} again={againText(r, app.me!, recentPain, rawMsgs)} msgs={rawMsgs} />
          ) : (
            <div className="line sym" data-testid="C2-symptom-line">
              {at12(symptomLine(r))}
              {byOther(r.entered_by, app.person, relationName)}
            </div>
          )}
          <MediaLine recordId={r.id} media={symptomMedia.get(r.id)} />
          {note && !symptomMedia.get(r.id) && (
            <FamilyMediaLine text={String(note.body)} name={writerName(String(note.sender_id))} />
          )}
        </>
      ),
    })
  }
  // E2r 어르신 화면은 4단계부터 30분 · 1시간 물음만(아래 '지금은 괜찮아요?'는 나오지 않는다)
  if (elder) {
    for (const r of recentPain)
      for (const a of elderAnswers(r, rawMsgs))
        items.push({
          at: Date.parse(String(a.at)) || 0,
          day: localDay(a.at),
          key: `again-${a.id}`,
          node: <ElderPainAnswer record={r} at={a.at} answer={a.answer} />,
        })
    if (painAsk) items.push({ at: painAsk.at, day: todayIso(), key: 'again-ask', node: <ElderPainAsk ask={painAsk} /> })
  }
  // 30분쯤 뒤 '지금은 괜찮아요?'(내 방만). 답 안 한 것은 가장 최근 기록 하나만 물어 쌓이지 않게
  if (self && !elder && bodyAskOf(myPs?.body_ask ?? myDs?.body_ask)) {
    let asked = false
    const latest = [...symptoms].sort((a, b) => madeAt(b) - madeAt(a))
    for (const r of latest) {
      const answer = painCheckOf(allMsgs, r.id)
      const open = !answer && !asked && symptomDay(r) === todayIso() && askable(r, now)
      if (!answer && !open) continue
      if (open) asked = true
      items.push({
        at: answer ? Date.parse(String(answer.created_at)) || 0 : madeAt(r) + ASK_AFTER_MS,
        day: answer ? localDay(answer.created_at) : todayIso(),
        key: `pain-${r.id}`,
        node: (
          <PainCheck
            record={r}
            answer={answer ? String(answer.body) : null}
            onAnswer={(a) => answerPain(app.store, { record: r, me: app.me!, answer: a }).then(() => app.bump())}
          />
        ),
      })
    }
  }
  // G-05(추천안): 앞 약이 답 없이 지났는데 뒤 약 물음이 오면, 뒤 약 카드 바로 위에 한 줄(권유 없이 사실만)
  const missed = earlierMissed(doses, now)
  if (self && missed)
    items.push({
      at: localToDate(missed.later.plannedAt).getTime() - 1,
      day: todayIso(),
      key: `missed-${missed.earlier.id}`,
      node: <Say>{slotName(missed.earlier)} 기록이 아직 없어요</Say>,
    })
  // D-617-04: 한 번 한 말은 바뀌지 않게 — 답한 회차마다, 그 뒤 약 시각(미룬 시각 아님)으로
  // D-617-10: 답할 때 이미 지난 약 시각이면 '알려 드릴게요'를 붙이지 않는다
  // R-1230-01: 처방이 달라 같은 시각에 회차가 둘이면 똑같은 한 마디가 겹친다 → 같은 시각 · 같은 말은 한 번만
  if (self)
    for (const d of oneAfterEach(afterLines(doses, answeredAtOf(occToday), madeAtOf(schedRows))))
      items.push({
        at: localToDate(d.done.plannedAt).getTime() + 1,
        day: todayIso(),
        key: `after-${d.done.id}`,
        node: (
          <Say>
            {d.done.status === 'taken' ? '잘 챙기셨어요.' : '알았어요.'}
            {d.then ? ` ${slotName(d.then)}은 ${(elder ? sayClock : hhmm)(d.then.plannedAt)}에 알려 드릴게요` : ''}
          </Say>
        ),
      })
  if (lateAsk) {
    // 맨 아래에 두되, 지금 답할 오늘 약 물음이 있으면 그 위에(아래 답 줄이 어제 것을 답하는 것으로 보이지 않게)
    const open = doses.filter((d) => answerable(d, now)).map((d) => localToDate(d.plannedAt).getTime())
    const start = localToDate(`${todayIso()}T00:00:00`).getTime()
    items.push({
      at: Math.max(start, Math.min(now, ...open.map((t) => t - 2))),
      day: todayIso(),
      key: `yesterday-${lateAsk.id}`,
      node: <YesterdayAsk key={lateAsk.id} dose={lateAsk} />,
    })
  }
  items.push(...memoItems(memos, since, app.me, writerName))
  items.sort((a, b) => a.at - b.at)
  // 어르신 방 [듣기]: 물음이 없으면 가족 · 여남이가 마지막에 한 말
  const lastSaid = [...msgs].reverse().find((m) => shown(m) && m.sender_id !== app.me && m.kind !== 'recorded_line')
  const spoken = lastSaid?.body ? newsLines(lastSaid.body).filter(Boolean).join('. ') : null
  const chat: ReactNode[] = []
  let lastDay = ''
  for (const it of items) {
    if (it.day !== lastDay) {
      lastDay = it.day
      chat.push(
        <div key={`day-${it.day}`} className="day-line">
          {it.day === todayIso() ? `오늘 ${monthDay(it.day)}` : monthDay(it.day)}
        </div>,
      )
    }
    chat.push(<Fragment key={it.key}>{it.node}</Fragment>)
  }
  if (!items.length)
    chat.push(
      <div key="day-today" className="day-line">
        오늘 {monthDay(todayIso())}
      </div>,
    )

  /** 길게 누른 말(FM1h)에 보일 것 */
  function saidOf(m: Row) {
    return {
      id: String(m.id),
      who: writerName(String(m.sender_id || app.me)),
      at: m.created_at,
      text: String(m.body ?? ''),
    }
  }
  function renderMsg(m: Row): ReactNode {
    if (m.scenario_code === 'SC12' && m.state === 'open')
      return (
        <>
          <Say>
            <strong>{phoneWords().ringLate}</strong>
            <span className="sub">{phoneWords().ringLateWhy}</span>
            <div className="btn-row">
              <button className="btn pri" onClick={() => answer(m, { label: '고치기', action: 'open_phone_settings' })}>
                {phoneWords().ringOn}
              </button>
              <button className="btn" onClick={() => answer(m, { label: '나중에', action: 'close_no_record' })}>
                나중에
              </button>
            </div>
            <ReportLink category="alarm" />
          </Say>
          {botTimeOn() && <span className="stamp">{hhmm(String(m.created_at ?? ''))}</span>}
        </>
      )
    // D-030 내가 쓴 말만 오른쪽, 가족·아이가 쓴 말은 왼쪽에 누가 썼는지
    const mine = !m.sender_id || m.sender_id === app.me
    const who = mine ? '' : writerName(String(m.sender_id))
    if (elder && (m.kind === 'memo' || m.kind === 'cheer')) {
      const text = String(m.body)
      return mine ? (
        <Mine at={m.created_at}>{text}</Mine>
      ) : (
        <FamilySays who={who} at={m.created_at}>
          {text}
        </FamilySays>
      )
    }
    if (m.kind === 'memo')
      return (
        // B4 v4.14: 보낸 시각은 말풍선 옆 아래(내 말은 왼쪽, 가족 말은 오른쪽)
        <div className={mine ? 'msg-row me' : 'msg-row'}>
          <SaidBubble className={mine ? 'bubble me' : 'bubble'} said={saidOf(m)} hold={memos.hold}>
            {who && <span className="sub">{who}</span>}
            <div>{String(m.body)}</div>
          </SaidBubble>
          <span className="stamp">{hhmm(String(m.created_at ?? ''))}</span>
        </div>
      )
    // 명세 v4.28 2절 · B4 v4.24 C2: 사용자 입력 기록 줄은 가운데 알약 줄(다른 사람이 적었으면 '엄마가 대신 적음')
    if (placeAsk && lineKindOf(m) === 'place_set')
      return <PlaceSet msg={m} edit={denied || elder ? undefined : () => props.go('places')} />
    const health = healthNote(m)
    if (lineKindOf(m) || health)
      return (
        <p className="pill-note" data-testid="C2-record-line">
          {at12(health ?? String(m.body ?? ''))}
          {lineBy(m, app.person, relationName)}
        </p>
      )
    if (m.kind === 'recorded_line')
      return (
        <div className="line">
          {!m.body || m.body === 'recorded_by_guardian' ? '대신 적어서 닫혔어요' : at12(String(m.body))}
        </div>
      )
    if (!self && elderRisk(m, app.me, subject))
      return (
        <ElderRisk
          news={m}
          onCard={() => openRiskCard(String(m.subject_key).split(':')[2])}
          onSeen={() => void app.store.write('chat_message', { id: m.id, state: 'answered' }).then(app.bump)}
        />
      )
    const risk = String(m.subject_key ?? '').startsWith('alert:risk:')
    const open = m.state === 'open'
    const scenario = Boolean(m.scenario_code)
    const body = isPlaceAsk(m) ? (
      <PlaceAsk msg={m} canAnswer={!denied} />
    ) : (
      <>
        {scenario ? (
          <strong className="sc-q">{at12(String(m.body))}</strong>
        ) : m.kind === 'news' ? (
          <NewsBody body={at12(String(m.body ?? ''))} />
        ) : (
          <div>{at12(String(m.body))}</div>
        )}
        {/* SC15(B4 v4.5): 카드 아래 '12월 7일까지 · 처방 14일분' */}
        {/* SC04(B4 v4.5): '12/5 소아과 약 · 약 3개' · '지난 약은 그 전날 끝나고, 바뀐 날로 남아요' */}
        {m.scenario_code === 'SC04' && String(m.subject_key ?? '').includes('SC04:') && (
          <NewBundleLines
            bundle={roomBundles.find((x) => x.id === String(m.subject_key).split('SC04:')[1])}
            meds={meds}
          />
        )}
        {m.scenario_code === 'SC15' && String(m.subject_key ?? '').startsWith('bundle:') && (
          <EndsLine meds={meds} items={roomItems} bundleId={String(m.subject_key).slice(7)} />
        )}
        {/* I-006 위험 소식: 아픈 곳 이름은 앱 안에서만(푸시·잠금 화면에는 없음) */}
        {risk && <RiskWhere recordId={String(m.subject_key).split(':')[2]} />}
        {risk && (
          <button className="btn small" onClick={() => openRiskCard(String(m.subject_key).split(':')[2])}>
            아플 때 카드
          </button>
        )}
        {props.confirms?.some((id) => m.subject_key === `invite:ack:${id}`) && (
          <button className="btn small" data-testid="C1-invite-ack" onClick={props.openConfirm}>
            확인하기
          </button>
        )}
        {open ? (
          <div className="sc-btns">
            {buttonsOf(m).map((b, i) => (
              <button key={b.label} className={i === 0 ? 'btn s pri' : 'btn s'} onClick={() => answer(m, b)}>
                {b.label}
              </button>
            ))}
          </div>
        ) : m.state === 'closed_silent' ? (
          <span className="sub">대신 적어서 닫혔어요</span>
        ) : null}
      </>
    )
    const stamp = elder ? (
      <Stamp at={m.created_at} />
    ) : (
      <span className="stamp">{hhmm(String(m.created_at ?? ''))}</span>
    )
    return m.sender_kind === 'yeonami' || m.sender_kind === 'system' ? (
      <>
        {/* B4 v4.14: 답한 말풍선은 시각을 오른쪽 옆에, 버튼이 있는 물음 카드는 카드 아래 그대로 */}
        {/* 12/20 희성님: 여남이 말풍선에도 보낸 시각(당분간). 켜고 끄기는 서버 스위치 bot_time(관리자 · 배포 정책) */}
        <Say
          past={!open && scenario}
          ask={open && scenario}
          stamp={scenario ? (!open ? stamp : undefined) : botTimeOn() ? stamp : undefined}
        >
          {body}
        </Say>
        {scenario && open && stamp}
      </>
    ) : (
      // D-695-04 · B4 C1: 사람이 쓴 말(가족 응원 포함)도 말풍선 옆 아래에 보낸 시각(메모 줄과 같은 모양)
      <div className={mine ? 'msg-row me' : 'msg-row'}>
        <SaidBubble className={mine ? 'bubble me' : 'bubble'} said={saidOf(m)} hold={memos.hold}>
          {who && <span className="sub">{who}</span>}
          {body}
          {m.id === thanksFor && (
            <button className="btn small" data-testid="C1-thanks" onClick={() => setThanks(true)}>
              고마움 보내기
            </button>
          )}
        </SaidBubble>
        {stamp}
      </div>
    )
  }

  if (elder)
    return (
      <Screen
        id={ask ? 'E2' : painAsk ? 'E2r' : 'E2b'}
        className="chat-screen elder"
        lead={<Face />}
        title={title}
        right={
          <Listen
            text={
              ask
                ? doseAsk(slotName(ask))
                : painAsk
                  ? painAskText(painAsk.record)
                  : (spoken ?? '몸이 불편하시면 아래 단추를 눌러 주세요')
            }
            testid="E2-listen"
          />
        }
        onBack={props.onBack}
        bottom={foot}
      >
        <div className="chat-flow" data-testid="E2-chat">
          {chat}
          {allDone && <Say>오늘 약을 다 챙겼어요</Say>}
          <div ref={chatEnd} />
        </div>
      </Screen>
    )
  if (memos.pages.length) return <MemoPages memo={memos} canAsk={!denied} />
  const sumNext = next ? `${slotName(next)} ${hhmm(next.movedAt ?? next.plannedAt)}` : ''
  return (
    <Screen
      id={onMemos ? 'FM1' : 'C1'}
      topClass="room"
      className="chat-screen"
      lead={<Face />}
      title={
        <span className="room-title">
          <b>{title}</b>
          <small className="sub">
            오늘 약 {countDone(doses)}
            {self ? ` · 아픈 곳 ${painToday}` : ''}
          </small>
        </span>
      }
      right={
        <>
          {self && !onMemos && (asks || catchItem) && (
            <button className="room-pill" data-testid="C1-symptom" onClick={() => props.go('symptom')}>
              <Icon d={PLUS} small />
              아픈 곳
            </button>
          )}
          <button className="icon-btn" aria-label="대화 설정" onClick={() => props.go('chatKeep')}>
            <CIcon name="gear" className="cic-28" />
          </button>
        </>
      }
      onBack={props.onBack}
      head={
        <>
          <MemoTabs memo={memos} />
          {onMemos ? (
            <MemoSafe memo={memos} />
          ) : (
            <div className="room-head">
              {/* 2차 G8(B4 v4.5 C1): 머리 줄 아래 흰 카드 한 줄 — 다음 · 답 안 한 물음 · 오늘 ▾ */}
              <div className="room-sum" role="status" data-testid="C1-sum">
                <span className="grow">
                  {next ? (
                    <>
                      다음 · <strong>{sumNext}</strong>
                    </>
                  ) : (
                    '오늘 약 끝'
                  )}
                </span>
                {pending.length > 0 && !catchUp && !denied && (
                  <button className="rs-pill" onClick={() => setCatchUp(true)}>
                    답 안 한 물음 {pending.length}
                  </button>
                )}
                <button
                  className="rs-today"
                  aria-expanded={todayOpen}
                  aria-label={`오늘 약 ${countDone(doses)} · 아픈 곳 ${painToday}`}
                  onClick={() => setTodayOpen((v) => !v)}
                >
                  오늘 {!dosesUnknown(doses) && `${countDone(doses)} `}▾
                </button>
              </div>
              {todayOpen && (
                <div className="room-today" data-testid="C1-today">
                  {doses.length === 0 && !dosesUnknown(doses) && <span className="sub">오늘 먹을 약이 없어요</span>}
                  {byPlanned(doses).map((d) => (
                    <span key={d.id} className="row">
                      <span className="grow">
                        {slotName(d)} · {hhmm(d.plannedAt)}
                      </span>
                      <span className="sub">{todayState(d)}</span>
                    </span>
                  ))}
                </div>
              )}
              {prep.length > 0 &&
                (prepOpen ? (
                  // C11 펼친 띠: 할 일 N · 접기 ▴ + 흰 줄(이름 · 설명 · ›)
                  <div className="todo-band open" role="note" aria-label="남은 준비" data-testid="C1-prep">
                    <div className="row">
                      <b data-testid="C1-prep-title">할 일 {prep.length}</b>
                      <span className="grow sub">해 두면 알림과 기록이 제대로 연결돼요</span>
                      <button className="todo-toggle" onClick={() => setPrepOpen(false)}>
                        접기 ▴
                      </button>
                    </div>
                    {prep.map((p) => (
                      <button key={p.key} className="todo-row" onClick={p.run}>
                        <b className="grow">{p.label}</b>
                        <span className="sub">{p.hint}</span>
                        <span className="chev">›</span>
                      </button>
                    ))}
                    <span className="sub">더보기에서도 할 수 있어요</span>
                  </div>
                ) : (
                  // C1 접힌 띠: 할 일 N · 짧은 이름들 · 펼치기 ›
                  <button className="todo-band" data-testid="C1-prep" onClick={() => setPrepOpen(true)}>
                    <b data-testid="C1-prep-title">할 일 {prep.length}</b>
                    <span className="grow sub">{prep.map((p) => p.short).join(' · ')}</span>
                    <span className="todo-toggle">펼치기 ›</span>
                  </button>
                ))}
            </div>
          )}
        </>
      }
      bottom={onMemos ? <MemoFoot memo={memos} /> : foot}
    >
      {onMemos ? (
        <MemoList memo={memos} />
      ) : (
        <div className="chat-flow" data-testid="C1-chat">
          {chat}
          {/* SC17 · SC18 알림 받기 안내(설계 v4.0 3장): 한 번씩, 이 폰 화면에만 */}
          <RoleGuide msgs={allMsgs} changeAlerts={() => props.go('personAlarm')} seePeople={() => props.go('people')} />
          {(soonLeft !== null || tomorrowVisit) && (
            <Say>
              <b>지금 챙길 것</b>
              {soonLeft !== null && (
                <button className="now-row" disabled={denied} onClick={props.addMed}>
                  <span className="now-ico">
                    <CIcon name="pill" className="cic-26" />
                  </span>
                  <span className="grow">
                    <b>약이 {soonLeft}일치 남았어요</b>
                    {!denied && <span className="sub">새로 받은 약을 넣어요</span>}
                  </span>
                  {!denied && <span className="chev">›</span>}
                </button>
              )}
              {tomorrowVisit && (
                <button
                  className="now-row"
                  onClick={() => (props.openSheet ? props.openSheet(String(tomorrowVisit.id)) : props.go('visit'))}
                >
                  <span className="now-ico">
                    <CIcon name="clipboard" className="cic-26" />
                  </span>
                  <span className="grow">
                    <b>내일 {hhmm(String(tomorrowVisit.starts_at))} 진료</b>
                    <span className="sub">보여 줄 한 장을 만들어 둘까요?</span>
                  </span>
                  <span className="chev">›</span>
                </button>
              )}
            </Say>
          )}
          {allDone && (
            <Say>
              <MoodPic mood="cheer" />
              <span>오늘 약을 다 챙겼어요</span>
            </Say>
          )}
          {healthDone && (
            <p className="notice" role="status" data-testid="C5-done">
              {healthDone}
            </p>
          )}
          {health === 'body' && (
            <Say>
              오늘 몸은 어땠어요?
              {bodyNow && (
                <span className="sub" data-testid="S4-today">
                  오늘은 &lsquo;{BODY_WORDS[bodyNow] ?? bodyNow}&rsquo;로 적었어요. 다시 고르면 고쳐요
                </span>
              )}
            </Say>
          )}
          {thanks && (
            <ThanksSheet
              name={(guardians.length === 1 && String(guardians[0].guardian_name ?? '')) || '가족'}
              onClose={() => setThanks(false)}
            />
          )}
          <div ref={chatEnd} />
        </div>
      )}
      <HeldSheet memo={memos} />
      {plus && (
        // C5 ＋ 기능 판(B4 v4.5): × · 2열 큰 타일 8칸 + [가족 부르기](본인이고 가족이 있을 때)
        <Sheet title="더 하기" onClose={() => setPlus(false)} screenId="C5" className="plus-sheet">
          <button className="btn sq pri plus-x" aria-label="닫기" onClick={() => setPlus(false)}>
            ×
          </button>
          <div className="tiles plus-tiles">
            {(
              [
                ['메시지 적기', ICONS.pen, () => setMemo('')],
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
            )
              .filter(([label]) => !denied || READ_TILES.has(label))
              .map(([label, icon, run]) => (
                <button
                  key={label}
                  className="tile plus-item"
                  onClick={() => {
                    setPlus(false)
                    run()
                  }}
                >
                  <span className="tile-ico">
                    <Icon d={icon} />
                  </span>
                  <span className="grow">{label}</span>
                </button>
              ))}
          </div>
          {self && family.length > 0 && (
            <>
              {/* A-19: 가족 부르기 = X7b 누구에게 걸까요(1명이면 시트 없이 바로 전화). S11 '찾아요' 알림은 지움 */}
              {familyPhones.length === 1 ? (
                <a className="btn tel" data-testid="C5-call" href={telHref(familyPhones[0].tel) ?? undefined}>
                  가족 부르기 · {familyPhones[0].name}
                </a>
              ) : (
                <button
                  className="btn"
                  data-testid="C5-call"
                  onClick={() => {
                    setPlus(false)
                    setCallPick(true)
                  }}
                >
                  가족 부르기
                </button>
              )}
              <p className="sub center">급할 때 걸 번호의 가족에게 바로 전화해요</p>
            </>
          )}
        </Sheet>
      )}
      {callPick && app.person && (
        <FamilyCallSheet
          person={app.person}
          onClose={() => setCallPick(false)}
          edit={() => {
            setCallPick(false)
            props.go('phones')
          }}
        />
      )}
      {riskPlace && app.person && <SickCard place={riskPlace} person={app.person} onClose={() => setRiskPlace(null)} />}
      {pauseOpen && app.person && <PauseSheet person={app.person} onClose={() => setPauseOpen(false)} />}
      {health && health !== 'body' && app.person && (
        <HealthSheet kind={health} person={app.person} onKind={setHealth} onDone={healthSaved} />
      )}
      {memo !== null && (
        // C6 메시지 적기: 아래 시트 + 큰 글 상자(4줄, 500자) · 남기기 검정(비면 꺼짐)
        <Sheet title="메시지 적기" onClose={() => setMemo(null)} screenId="C6">
          <textarea
            className="field big"
            aria-label="메시지"
            autoFocus={!memo}
            rows={4}
            maxLength={500}
            placeholder="오늘 있었던 일, 진료 때 물어볼 것"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
          />
          <p className="sub">지난 기록에서 다시 볼 수 있어요</p>
          <button className="btn primary" disabled={!memo.trim()} onClick={() => saveMemo()}>
            남기기
          </button>
        </Sheet>
      )}
      {cheerOpen && app.person && (
        // D-758-05 · B4 F4: 응원 보내기는 대화방 위에 뜨는 아래 시트(문구 고르기·직접 쓰기·취소·보내기)
        <CheerSheet
          kid={app.person}
          kidName={nameOf(app.persons, app.person)}
          onClose={() => setCheerOpen(false)}
          edit={() => {
            setCheerOpen(false)
            props.phrases?.()
          }}
        />
      )}
      {proxy && (
        // D-036 F3b 보호자 '대신 적기': 답 안 한 물음(약·몸)을 하나씩 → 아래에 아픈 곳 대신 적기 · 오늘 정리(D-037 S8g)
        <Sheet
          title={pending.length ? `대신 적기 · ${pending.length}개 남음` : '대신 적기'}
          onClose={() => setProxy(false)}
        >
          {pending.length > 0 ? (
            <>
              <p className="sub">답 안 한 물음부터 하나씩 보여 드려요. 적으면 &lsquo;대신 적음&rsquo;으로 남아요</p>
              {pending[0].dose ? (
                <DoseCard dose={pending[0].dose} />
              ) : (
                <Say>
                  <span className="sub">{hhmm(String(pending[0].msg!.created_at ?? ''))} 물음</span>
                  <div>{String(pending[0].msg!.body)}</div>
                  <div className="sc-btns">
                    {buttonsOf(pending[0].msg!).map((b) => (
                      <button key={b.label} className="btn s" onClick={() => answer(pending[0].msg!, b)}>
                        {b.label}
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
    </Screen>
  )
}

/** 선 아이콘 한 개(24 격자) — 글자 옆 · 버튼 안 */
function Icon(props: { d: string; small?: boolean }) {
  const n = props.small ? 14 : 20
  return (
    <svg
      aria-hidden
      width={n}
      height={n}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={props.d} />
    </svg>
  )
}
const PLUS = 'M12 5v14M5 12h14'
/** C5에서 보기만 보호자도 쓰는 칸 */
const READ_TILES = new Set(['진료 한 장', '달력'])

/** '지금은 괜찮아요?' 물음과 답(답하면 내 말풍선) */
function PainCheck(props: { record: Row; answer: string | null; onAnswer: (a: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const answer = (a: string) => {
    setBusy(true)
    props.onAnswer(a).finally(() => setBusy(false))
  }
  return (
    <>
      <Say>
        <strong className="sc-q">지금은 괜찮아요?</strong>
        <span className="sub">
          {String(props.record.place_name)} · {hhmm(String(props.record.created_at))} 기록
        </span>
        {props.answer === null && (
          <div className="sc-btns">
            {[BETTER, STILL].map((a) => (
              <button key={a} className="btn s" disabled={busy} onClick={() => answer(a)}>
                {a}
              </button>
            ))}
          </div>
        )}
      </Say>
      {props.answer !== null && (
        <div className="bubble me" data-testid="pain-answer">
          {props.answer}
        </div>
      )}
    </>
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
          <div id="c5-sleep" className="chips">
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
          <Next
            label={sleepNow !== null ? '고쳐 적기' : '적기'}
            rawTestid="C5-sleep-save"
            ask
            disabled={sleepPick === null || (sleep === null && sleepNow !== null)}
            why={sleepPick === null ? '몇 시간 잤는지 골라 주세요' : undefined}
            focus="c5-sleep"
            onClick={() => save('sleep', String(sleepPick! * 60))}
          />
        </>
      )}
    </Sheet>
  )
}

/** SC15 카드 아래 처방 줄 — 그 묶음 약이 없으면(지웠거나 아직 안 받음) 안 보임 */
function EndsLine(props: { meds: Row[]; items: Row[]; bundleId: string }) {
  const line = sc15Line(props.meds, props.bundleId, props.items, todayIso())
  return line ? <span className="sub">{line}</span> : null
}

/** 소식(S7 · S5n · N3): 서버가 '첫 줄\n둘째 줄'로 남김 — 둘째 줄(시각 · 어디서)은 작게 */
function NewsBody(props: { body: unknown }) {
  const [main, sub] = newsLines(props.body)
  return (
    <>
      <div>{main}</div>
      {sub && <span className="sub">{sub}</span>}
    </>
  )
}

/** SC04 카드 아래 두 줄 — 묶음이 없으면(지웠음) 안 보임 */
function NewBundleLines(props: { bundle?: Row; meds: Row[] }) {
  if (!props.bundle) return null
  const n = props.meds.filter((x) => x.bundle_id === props.bundle!.id && !x.deleted_at).length
  return (
    <>
      <span className="sub">
        {String(props.bundle.name)} · 약 {n}개
      </span>
      <span className="sub">지난 약은 그 전날 끝나고, 바뀐 날로 남아요</span>
    </>
  )
}
