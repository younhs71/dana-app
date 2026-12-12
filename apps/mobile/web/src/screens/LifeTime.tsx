import { useState } from 'react'
import { ro } from '../app/josa'
import { hhmm } from '../app/time'
import { useApp, useRows } from '../app/context'
import { DEFAULT_LIFE_TIME, SLOT_LABEL, type Slot } from '../data/planner'
import { newId } from '../data/store'
import { Screen } from '../ui/kit'

/** MR1 생활 시간: 아침·점심·저녁·자기 전 + 일하는/학교 시간(그 시간의 약은 조용한 알림). 칸에 걸린 약은 따라 움직인다(R6) */
export function LifeTime(props: { onBack: () => void }) {
  const app = useApp()
  const person = app.person!
  const life = useRows('life_time', { person_id: person })
  const busy = useRows('busy_window', { person_id: person })
  const [saved, setSaved] = useState('')
  const slots: Slot[] = ['morning', 'lunch', 'dinner', 'bedtime']

  const [weekendOpen, setWeekendOpen] = useState(() => life.some((l) => l.weekend_time))
  const hasWeekend = weekendOpen || life.some((l) => l.weekend_time)

  async function setTime(slot: Slot, at: string, weekend = false) {
    const row = life.find((l) => l.slot === slot)
    const col = weekend ? 'weekend_time' : 'at_time'
    await app.store.write(
      'life_time',
      row
        ? { id: row.id, [col]: at || null }
        : { id: newId(), person_id: person, slot, at_time: DEFAULT_LIFE_TIME[slot], [col]: at || null },
    )
    const when = weekend ? '주말 ' : ''
    setSaved(
      at
        ? `${when}${SLOT_LABEL[slot]} ${ro(hhmm(at))} 바꿨어요. 이 칸에 걸린 약 알림도 같이 옮겨요`
        : `주말 ${SLOT_LABEL[slot]}은 평일과 같아요`,
    )
    app.bump()
  }
  const work = busy[0]
  async function setWork(start: string, end: string) {
    if (work) await app.store.write('busy_window', { id: work.id, start_time: start, end_time: end })
    else
      await app.store.write('busy_window', {
        id: newId(),
        person_id: person,
        kind: 'work',
        weekdays: 31,
        start_time: start,
        end_time: end,
      })
    app.bump()
  }
  return (
    <Screen id="MR1" title="생활 시간" onBack={props.onBack}>
      <p className="why">한 번 정하면 다음에 약을 넣을 때 이 시각이 기본으로 들어가요.</p>
      <div className="group">
        {slots.map((s) => (
          <label key={s} className="row place-row">
            <strong className="grow">{SLOT_LABEL[s]}</strong>
            <input
              className="field time"
              type="time"
              aria-label={SLOT_LABEL[s]}
              data-testid={`MR1-time-${s}`}
              value={String(life.find((l) => l.slot === s)?.at_time ?? DEFAULT_LIFE_TIME[s])}
              onChange={(e) => e.target.value && setTime(s, e.target.value)}
            />
          </label>
        ))}
      </div>
      {hasWeekend ? (
        <>
          <p className="section">주말(토·일) · 비우면 평일과 같아요</p>
          <div className="group">
            {slots.map((s) => {
              const row = life.find((l) => l.slot === s)
              return (
                <label key={s} className="row place-row">
                  <strong className="grow">주말 {SLOT_LABEL[s]}</strong>
                  <input
                    className="field time"
                    type="time"
                    aria-label={`주말 ${SLOT_LABEL[s]}`}
                    data-testid={`MR1-weekend-${s}`}
                    value={String(row?.weekend_time ?? '')}
                    onChange={(e) => setTime(s, e.target.value, true)}
                  />
                </label>
              )
            })}
          </div>
        </>
      ) : (
        <button className="btn" data-testid="MR1-weekend" onClick={() => setWeekendOpen(true)}>
          주말엔 시간이 달라요
        </button>
      )}
      <div className="card">
        <strong>일하는 시간 · 학교 시간</strong>
        <p className="sub">월~금 이 시간엔 소리 알람 대신 조용한 알림</p>
        {work ? (
          <div className="row">
            <input
              className="field"
              type="time"
              aria-label="시작"
              data-testid="MR1-work-start"
              value={String(work.start_time)}
              onChange={(e) => setWork(e.target.value, String(work.end_time))}
            />
            <span>~</span>
            <input
              className="field"
              type="time"
              aria-label="끝"
              data-testid="MR1-work-end"
              value={String(work.end_time)}
              onChange={(e) => setWork(String(work.start_time), e.target.value)}
            />
          </div>
        ) : (
          <button className="btn small" data-testid="MR1-work" onClick={() => setWork('09:00', '18:00')}>
            정하기
          </button>
        )}
      </div>
      {saved && <p className="notice">{saved}</p>}
    </Screen>
  )
}
