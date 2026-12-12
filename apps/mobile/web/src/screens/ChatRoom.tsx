import { useEffect, useState } from 'react'
import { ReportLink } from './Help'
import { nameOf, RECENT, useApp, useRows, useWriterName } from '../app/context'
import { hhmm, localDay, localToDate, monthDay } from '../app/time'
import { BODY_WORDS, healthLine, logHealth, type HealthKind } from '../data/health'
import { runScenarios, scenarioSend, scenarioWhy } from '../data/scenarioRun'
import { newId, todayIso } from '../data/store'
import { markRead } from '../data/reads'
import { supply } from '../data/supply'
import { Badge, ICONS, Screen, Sheet } from '../ui/kit'
import type { Dose, Row } from '../bridge/core'
import { Face, MoodPic, Say } from '../ui/yeonami'
import { PauseSheet } from './Pause'
import { SickCard } from './SickCard'
import { answerable, countDone, done, DoseAnswerBar, DoseCard, nextDose, slotName, useDoses } from './Dose'
import { BODY } from './HomeFirst'
import { now as nowMs, nowDate } from '../app/clock'

const GUARDIAN_CARDS = new Set(['SC03', 'SC06'])
type Pending = { at: number; dose?: Dose; msg?: Row }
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
