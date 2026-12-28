import { useEffect, type ReactNode } from 'react'
import { nowDate } from '../app/clock'
import { releaseBehind } from '../app/alarmGate'
import { useApp, useRows } from '../app/context'
import { wasHurt } from '../app/placeWords'
import { sev } from '../app/time'
import type { Dose, Row } from '../bridge/core'
import { BETTER, STILL, answerElder, elderAnswers, elderAsk } from '../data/elderCheck'
import { againOf, useLocalPref } from '../data/localPrefs'
import { madeAt } from '../data/painCheck'
import { minutesLabel } from '../data/settings'
import { useBack } from '../ui/back'
import { ICONS } from '../ui/kit'
import { LockWait } from '../ui/LockWait'
import { MoodPic } from '../ui/yeonami'
import { useDoseAnswer, useDoseMedText } from './Dose'
import { clock, useDoseTitle, useNow } from './ElderHome'
import { LineSvg } from './HomeCards'

const DAY = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })

/** 잠금 화면 위 어두운 화면의 틀: 큰 시각 · 날짜 · 여남이 · 물음 · 큰 단추(명세 E2L · E2rL) */
function LockScreen(props: {
  id: string
  label: string
  title: ReactNode
  children: ReactNode
  buttons: ReactNode
  onClose: () => void
}) {
  const now = new Date(useNow())
  const { onClose } = props
  // 폰 뒤로 버튼: 답하지 않고 닫는다(물음은 홈 · 대화방에 남아 있음)
  useBack(() => {
    onClose()
    return true
  })
  return (
    <div
      className="screen no-tabs n2-screen eld-lock"
      data-testid={`screen-${props.id}`}
      role="dialog"
      aria-label={props.label}
    >
      <main className="body n2-body">
        <p className="eld-lock-time">{clock(now.toISOString()).split(' ')[1]}</p>
        <p className="eld-day">{DAY.format(now)}</p>
        <MoodPic mood="cheer" />
        <h1>{props.title}</h1>
        {props.children}
      </main>
      <div className="eld-lock-foot">
        {props.buttons}
        <p>잠금을 풀지 않고 답해요</p>
      </div>
    </div>
  )
}

/** E2L 약 알람. 답하면 닫힌다 */
export function ElderAlarm(props: { dose: Dose; onClose: () => void }) {
  const { dose, onClose } = props
  const act = useDoseAnswer(dose, nowDate())
  const title = useDoseTitle(dose)
  const meds = useDoseMedText(dose)
  const [again] = useLocalPref('again_min')
  const minutes = againOf(again)
  return (
    <LockScreen
      id="E2L"
      label="약 시간 알람"
      title={`${title} 드실 시간이에요`}
      onClose={onClose}
      buttons={
        <>
          <button className="btn eld-btn primary" data-testid="E2L-taken" onClick={act.taken}>
            먹었어요
          </button>
          <button className="btn eld-btn" data-testid="E2L-later" onClick={() => act.laterBy(minutes)}>
            <LineSvg d={ICONS.clock} />
            {minutesLabel(minutes)} 뒤에 알려 줘요
          </button>
          <button className="btn eld-btn" data-testid="E2L-skip" onClick={act.skip}>
            안 먹어요
          </button>
          {act.sheets}
        </>
      }
    >
      {meds && <b className="eld-lock-meds">{meds}</b>}
    </LockScreen>
  )
}

/** E2rL 다시 여쭤보기. 나아졌어요 → 남은 물음 끝, 아직 아파요 → E4(정도 다시 고르기) */
export function ElderPainAlarm(props: { id: string; onClose: () => void; onStill: (record: Row) => void }) {
  const app = useApp()
  const { onClose } = props
  const now = useNow()
  const [, recordId, turn] = props.id.split(':')
  const rung = useRows('symptom_record', { id: recordId })[0]
  const recent = useRows('symptom_record', { person_id: app.me }, 'created_at desc', 20)
  const msgs = useRows('chat_message', { person_id: app.me }, 'created_at desc', 200)
  // D-1226-74: 화면이 떠 있는 사이 더 새로운 물음이 오면 그 물음으로 바꾼다(대화방처럼 가장 최근 기록 하나만)
  const ask = rung ? elderAsk(app.me!, recent, msgs, now) : null
  const newer =
    ask && (ask.record.id === recordId ? ask.k > Number(turn) : madeAt(ask.record) > madeAt(rung)) ? ask : null
  const record = newer?.record ?? rung
  const k = newer?.k ?? Number(turn)
  // 다른 자리(대화방)에서 이미 나아졌다고 했으면 묻지 않고 닫는다
  const done = Boolean(record) && elderAnswers(record, msgs).some((a) => a.answer === BETTER)
  useEffect(() => {
    if (done) onClose()
  }, [done, onClose])
  const shown = Boolean(record)
  useEffect(() => {
    if (shown) releaseBehind()
  }, [shown])
  if (done) return null
  if (!record) return <LockWait onClose={onClose} />
  const answer = async (better: boolean) => {
    await answerElder(app.store, { record, me: app.me!, k, better })
    app.bump()
    onClose()
    if (!better) props.onStill(record)
  }
  return (
    <LockScreen
      id="E2rL"
      label="다시 여쭤보기"
      title={
        <>
          {wasHurt(String(record.place_name))}
          <br />
          지금은 좀 어떠세요?
        </>
      }
      onClose={onClose}
      buttons={
        <>
          <button className="btn eld-btn primary" data-testid="E2rL-better" onClick={() => void answer(true)}>
            {BETTER}
          </button>
          <button className="btn eld-btn" data-testid="E2rL-still" onClick={() => void answer(false)}>
            {STILL}
          </button>
        </>
      }
    >
      <p className="eld-day">
        {clock(String(record.started_at))} · {String(record.place_name)} · {sev(record)}
      </p>
    </LockScreen>
  )
}
