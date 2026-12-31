/**
 * C1y 어제 안 적은 약을 다음 날 대화방에서 한 번 묻기(명세 v4.136, 희성님 2027-01-01 07:01 카드 '대화방에서 한 번 묻기').
 * 자정이 지나면 어제 약 물음이 방에서 사라져 홈 › 어제에 들어가야만 빠진 것을 알 수 있었다. 어제 하루치만, 이른 것부터 하나씩.
 */
import { useState } from 'react'
import { useApp, useRows } from '../app/context'
import { addDays, hhmm, localToDate } from '../app/time'
import type { Dose } from '../bridge/core'
import { shortDay, writeLine } from '../data/recordLines'
import { todayIso } from '../data/store'
import { answerAll, partsOf } from '../data/twins'
import { Say } from '../ui/yeonami'
import { byPlanned, done, dueAt, madeAtOf, slotName, takenAt, TakenTimeSheet, useDoses } from './Dose'

/** 답 없이 지난 어제 회차 중 가장 이른 것. 약 시각 뒤에 만든 일정과 아직 울리지 않은 미룬 약은 묻지 않는다 */
export function yesterdayMissed(doses: Dose[], madeAt: Record<string, number>, nowMs: number): Dose | undefined {
  return byPlanned(doses).find(
    (d) =>
      !done(d) &&
      dueAt(d) <= nowMs &&
      partsOf(d).some((x) => (madeAt[x.scheduleId] ?? 0) <= localToDate(d.plannedAt).getTime()),
  )
}

/** [on]이 false면 묻지 않는다(어르신 화면 · 폰을 가진 어른의 보호자 방 · 보기만 보호자) */
export function useYesterdayAsk(on: boolean, nowMs: number): Dose | undefined {
  const { person } = useApp()
  const doses = useDoses(addDays(todayIso(), -1))
  const plans = useRows('dose_schedule', person ? { person_id: person } : null)
  return on ? yesterdayMissed(doses, madeAtOf(plans), nowMs) : undefined
}

export function YesterdayAsk(props: { dose: Dose }) {
  const app = useApp()
  const { dose } = props
  const person = app.person!
  const who = app.persons.find((p) => p.id === person)
  const self = person === app.me
  const child = !self && who?.relation === 'child'
  const yes = child ? '먹였어요' : '먹었어요'
  const [time, setTime] = useState(false)
  const [busy, setBusy] = useState(false)

  // 어제 자리에 답이 남고, 오늘 자리에는 홈 어제와 같은 기록 줄이 남는다
  async function save(said: string, work: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    try {
      await work()
      await writeLine(app.store, {
        person,
        me: app.me,
        kind: 'past_fix',
        vals: { what: `${shortDay(dose.plannedAt.slice(0, 10))} ${slotName(dose)} ${said}` },
      })
    } finally {
      setBusy(false)
      setTime(false)
      app.bump()
    }
  }
  return (
    <>
      <Say ask label="어제 약 물음">
        <strong className="sc-q" data-testid="C1y-ask">
          {!self && who ? `${who.display_name} · ` : ''}어제 {hhmm(dose.plannedAt)} {slotName(dose)} 기록이 아직 없어요.{' '}
          {child ? '먹었어요?' : '드셨어요?'}
        </strong>
        <div className="sc-btns">
          <button
            className="btn s pri"
            aria-label={`어제 ${slotName(dose)} ${yes}`}
            disabled={busy}
            onClick={() => setTime(true)}
          >
            {yes}
          </button>
          <button
            className="btn s"
            aria-label={`어제 ${slotName(dose)} 안 먹었어요`}
            disabled={busy}
            onClick={() =>
              save('안 먹었어요', () => answerAll(app.store, dose, 'not_taken', { personId: person, dose, me: app.me }))
            }
          >
            안 먹었어요
          </button>
        </div>
      </Say>
      {time && (
        <TakenTimeSheet
          dose={dose}
          onClose={() => setTime(false)}
          onPick={(iso) => save(`먹었어요 ${hhmm(iso)}`, () => takenAt(app.store, dose, iso, person, app.me))}
        />
      )}
    </>
  )
}
