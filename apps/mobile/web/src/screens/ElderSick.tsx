import { useRef, useState, type ReactNode } from 'react'
import { useApp, useRows } from '../app/context'
import { josa } from '../app/josa'
import { howMuch } from '../app/placeWords'
import { placePickOn } from '../app/switches'
import { hhmm, sev } from '../app/time'
import { ampmLabel } from '../app/timePick'
import { nowDate } from '../app/clock'
import type { Row } from '../bridge/core'
import { SHORT_MIN } from '../data/lasted'
import { isRisky, riskSent, useFamily, useSendRisk } from '../data/riskNews'
import { inOrder } from '../data/places'
import { shown } from '../data/rows'
import { setting } from '../data/settings'
import { newId, todayIso } from '../data/store'
import { useBack } from '../ui/back'
import { ICONS, Screen } from '../ui/kit'
import { Listen } from '../ui/Listen'
import { WORDS } from './Body'
import { CallFamily } from './ElderHome'
import { againText } from './ElderRoom'
import { LineSvg } from './HomeCards'
import { useFitFirst } from './Places'
import { SickCard } from './SickCard'
import { CIcon } from '../ui/colorIcons'

const LEVELS = WORDS.adult5.map((w) => ({ ...w, label: w.label.replace(/^\d\s*/, '') }))
const TITLE = '몸 상태 기록'
const WARN = 'M12 4L3 20h18zM12 10v5M12 17.5v.1'
const TALK = 'M5 5h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7l-4 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z'

/**
 * 어르신 화면의 아픈 곳 기록(명세 E3 · E3w · E4 · E5 · E5m · E7): 어디 → 얼마나, 두 번 누르면 바로 저장된다.
 * still: 다시 여쭤보기에 '아직 아파요'라고 한 처음 기록 — 그 곳의 E4부터 새 기록을 적는다.
 * 시작은 지금으로 적고, 저장 뒤 [고치기]는 같은 기록의 세기를 바꾼다
 */
export function ElderSick(props: {
  still?: Row | null
  onBack: () => void
  onHome: () => void
  phones: () => void
  editList: () => void
}) {
  const app = useApp()
  const me = app.me!
  const all = useRows('symptom_place', { person_id: me }, 'sort_order')
  const fit = useFitFirst(me)
  const places = !fit.ready ? [] : (placePickOn() ? inOrder(all) : all).filter(shown)
  const [picked, setPlace] = useState<Row | null>(null)
  const { still } = props
  const place =
    picked ??
    (still && (all.find((p) => p.id === still.place_id) ?? { id: String(still.place_id), name: still.place_name }))
  const [recordId, setRecordId] = useState<string | null>(null)
  const [fixing, setFixing] = useState(false)
  const [fail, setFail] = useState(false)
  const busy = useRef(false)

  async function pick(level: (typeof LEVELS)[number]) {
    // 빠르게 두 번 눌러도 기록은 하나
    if (busy.current || !place) return
    busy.current = true
    setFail(false)
    const now = nowDate()
    const said = { severity: level.n, severity_word: level.value }
    try {
      if (recordId) await app.store.write('symptom_record', { id: recordId, ...said })
      else {
        const id = newId()
        await app.store.write('symptom_record', {
          id,
          person_id: me,
          place_id: place.id,
          place_name: String(place.name),
          ...said,
          started_at: now.toISOString(),
          timer_started_at: null,
          duration_min: SHORT_MIN,
          duration_unknown: false,
          local_date: todayIso(now),
          entered_by: me,
          entered_via: 'self',
          created_at: now.toISOString(),
        })
        setRecordId(id)
      }
      setFixing(false)
      app.bump()
    } catch {
      setFail(true)
    } finally {
      busy.current = false
    }
  }

  const call = (primary?: boolean) => <CallFamily person={me} edit={props.phones} testid="E3-call" primary={primary} />
  if (!place)
    return <Where places={places} onPick={setPlace} onBack={props.onBack} editList={props.editList} call={call()} />
  if (!recordId || fixing)
    return (
      <HowMuch
        place={place}
        fail={fail}
        onPick={pick}
        onBack={() => (fixing ? setFixing(false) : still ? props.onBack() : setPlace(null))}
        call={call()}
      />
    )
  return <Saved recordId={recordId} place={place} onFix={() => setFixing(true)} onHome={props.onHome} call={call} />
}

function Step(props: { n: string; q: string }) {
  return (
    <div className="eld-step">
      <small>{props.n}</small>
      <h2>{props.q}</h2>
    </div>
  )
}

/** E3 어른 S1처럼 글자만 있는 두 칸 목록을 크게(명세 v4.147). 글자 150%(E3w)에서는 ui/elder.css가 한 줄에 하나로 바꾼다 */
function Where(props: {
  places: Row[]
  onPick: (p: Row) => void
  onBack: () => void
  editList: () => void
  call: ReactNode
}) {
  const q = '어디가 불편하세요?'
  return (
    <Screen
      id="E3"
      className="elder"
      title={TITLE}
      onBack={props.onBack}
      right={<Listen text={`${q} ${props.places.map((p) => String(p.name)).join(', ')}`} testid="E3-listen" />}
      bottom={
        <div className="room-foot eld-foot">
          {props.places.length > 4 && <p className="eld-more">아래로 밀면 더 있어요</p>}
          {props.call}
        </div>
      }
    >
      <Step n="1 / 2" q={q} />
      <div className="eld-places">
        {props.places.map((p) => (
          <button key={p.id} className="eld-card" data-testid="E3-place" onClick={() => props.onPick(p)}>
            <b>{String(p.name)}</b>
          </button>
        ))}
      </div>
      <button className="btn eld-btn eld-edit" data-testid="E3-edit" onClick={props.editList}>
        <CIcon name="pencil" className="cic-32" />
        아픈 곳 목록 고치기
      </button>
    </Screen>
  )
}

function HowMuch(props: {
  place: Row
  fail: boolean
  onPick: (l: (typeof LEVELS)[number]) => void
  onBack: () => void
  call: ReactNode
}) {
  const app = useApp()
  const { alerts } = useFamily(app.me)
  const q = howMuch(String(props.place.name))
  const note = !alerts
    ? '누르면 바로 기록돼요'
    : props.place.important
      ? `누르면 바로 기록되고 ${alerts}에게 알려요`
      : `누르면 바로 기록돼요 · ${setting('risk_adult_from')}부터 ${alerts}에게 알려요`
  return (
    <Screen
      id="E4"
      className="elder"
      title={TITLE}
      onBack={props.onBack}
      right={<Listen text={`${q} ${LEVELS.map((l) => `${l.n} ${l.label}`).join(', ')}. ${note}`} testid="E4-listen" />}
      bottom={<div className="room-foot eld-foot">{props.call}</div>}
    >
      <Step n="2 / 2" q={q} />
      {LEVELS.map((l) => (
        <button key={l.n} className="eld-card eld-level" data-testid={`E4-${l.n}`} onClick={() => props.onPick(l)}>
          <i>{l.n}</i>
          <b className="grow">{l.label}</b>
          <span className="eld-bars" aria-hidden>
            {LEVELS.map((x) => (
              <u key={x.n} className={x.n <= l.n ? 'on' : undefined} />
            ))}
          </span>
        </button>
      ))}
      {props.fail && (
        <p className="notice" role="alert" data-testid="E4-fail">
          저장하지 못했어요 · 폰 저장 공간을 확인하고 다시 눌러 주세요
        </p>
      )}
      <p className="eld-note">
        {alerts && <CIcon name="bell" className="cic-36" />}
        {note}
      </p>
    </Screen>
  )
}

/** E5(1~3단계) · E5m(4단계부터 · 중요 증상) · E7(알림을 보내지 못함) */
function Saved(props: {
  recordId: string
  place: Row
  onFix: () => void
  onHome: () => void
  call: (primary?: boolean) => ReactNode
}) {
  const app = useApp()
  const family = useFamily(app.me)
  const rec = useRows('symptom_record', { id: props.recordId })[0]
  const msgs = useRows('chat_message', { person_id: app.me }, 'created_at desc', 50)
  const recent = useRows('symptom_record', { person_id: app.me }, 'created_at desc', 20)
  const sent = riskSent(msgs, props.recordId)
  const [card, setCard] = useState(false)
  const level = Number(rec?.severity ?? 0)
  // 알린 뒤 세기를 낮춰 고쳐도 가족은 이미 받았으므로 알린 화면 그대로
  const risky = isRisky(level, Boolean(props.place.important)) || sent.to.length > 0
  const told = sent.to.length > 0
  const sending = useSendRisk(risky && family.alerts !== '', told, told && sent.seen.length === sent.to.length)
  // 화면에 '‹'가 없다: 폰 뒤로 버튼은 홈으로
  useBack(() => {
    props.onHome()
    return true
  })
  if (!rec) return null
  const failed = risky && !told && family.alerts !== '' && sending === 'failed'

  const state: { icon: string; head: string; sub?: string } | null = told
    ? sent.seen.length
      ? { icon: ICONS.bell, head: `${josa(family.nameOf(sent.seen), '가')} 확인했어요` }
      : { icon: ICONS.bell, head: `${family.nameOf(sent.to)}에게 알림을 보냈어요`, sub: '아직 확인 전이에요' }
    : failed
      ? { icon: WARN, head: `${family.alerts}에게 알림을 보내지 못했어요`, sub: '인터넷이 연결되면 다시 보낼게요' }
      : risky
        ? family.alerts && sending === 'wait'
          ? { icon: ICONS.bell, head: `${family.alerts}에게 알리고 있어요`, sub: '잠깐만 기다려 주세요' }
          : null
        : family.sees
          ? { icon: TALK, head: `${family.name}도 대화방에서 볼 수 있어요`, sub: '더 아파지면 다시 기록해 주세요' }
          : null
  const head = failed ? '이 폰에 기록했어요' : '기록했어요'
  const what = `${String(rec.place_name)} · ${sev(rec)}`
  const again = failed ? '' : againText(rec, app.me!, recent, msgs)
  const home = (
    <button className={risky ? 'btn eld-btn' : 'btn eld-btn primary'} data-testid="E5-home" onClick={props.onHome}>
      홈으로
    </button>
  )
  return (
    <Screen
      id={failed ? 'E7' : risky ? 'E5m' : 'E5'}
      className="elder"
      title={TITLE}
      right={
        <Listen text={[head, what, state?.head, state?.sub, again].filter(Boolean).join('. ')} testid="E5-listen" />
      }
      bottom={
        risky ? (
          <div className="room-foot eld-foot">
            {props.call(true)}
            <a className="btn eld-btn eld-119" data-testid="E5m-119" href="tel:119">
              119에 전화
            </a>
            {home}
          </div>
        ) : (
          <div className="room-foot eld-foot">
            {home}
            {props.call()}
          </div>
        )
      }
    >
      <p className="eld-done" role="status">
        <span className="eld-ok" aria-hidden>
          ✓
        </span>
        {head}
      </p>
      <div className="eld-card eld-row eld-rec" data-testid="E5-record">
        <span className="grow">
          <b>{what}</b>
          <small>{ampmLabel(hhmm(String(rec.started_at)))}</small>
        </span>
        <button className="btn eld-fix" data-testid="E5-fix" onClick={props.onFix}>
          고치기
        </button>
      </div>
      {state && (
        <div
          className={failed ? 'eld-card eld-row eld-warn' : 'eld-card eld-row'}
          data-testid="E5-family"
          role="status"
        >
          {state.icon === ICONS.bell ? <CIcon name="bell" className="cic-36" /> : <LineSvg d={state.icon} />}
          <span className="grow">
            <b>{state.head}</b>
            {state.sub && <small>{state.sub}</small>}
          </span>
        </div>
      )}
      {again && <p className="eld-hint">{again}</p>}
      {Boolean(props.place.sick_card || props.place.guide) && (
        <button className="btn eld-btn" data-testid="E5-card" onClick={() => setCard(true)}>
          아플 때 카드 보기
        </button>
      )}
      {card && <SickCard place={props.place} person={app.me!} onClose={() => setCard(false)} />}
    </Screen>
  )
}
