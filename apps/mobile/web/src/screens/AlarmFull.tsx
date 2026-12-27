import { useEffect } from 'react'
import { useRows } from '../app/context'
import { useElder } from '../app/useElder'
import { nowDate } from '../app/clock'
import { hhmm } from '../app/time'
import type { Dose } from '../bridge/core'
import { MoodPic } from '../ui/yeonami'
import { ElderAlarm } from './ElderAlarm'
import { slotName, useDoseAnswer, useDoseLine, useDoses } from './Dose'

/**
 * N2 전체화면 알람(와이어프레임 B4 v4.5): 잠금 화면 위로 뜬 약 알림을 누르면 이 화면.
 * 먹었어요 · 안 먹어요 · 조금 있다가(C9) · 일부만 먹었어요(약 2가지 이상) · 끄기(대화방에서 답함).
 */
export function AlarmFull(props: { occurrenceId: string; onClose: () => void }) {
  const doses = useDoses()
  const dose = doses.find((d) => d.id === props.occurrenceId)
  const { elder } = useElder()
  if (!dose) return null
  return <AlarmFor elder={elder} dose={dose} onClose={props.onClose} />
}

function AlarmFor(props: { dose: Dose; elder: boolean; onClose: () => void }) {
  const { dose } = props
  const now = nowDate()
  const act = useDoseAnswer(dose, now)
  const line = useDoseLine(dose)
  const sch = useRows('dose_schedule', { id: dose.scheduleId })[0]
  const meal = sch?.meal === 'after' ? '식후' : sch?.meal === 'before' ? '식전' : sch?.meal === 'between' ? '식간' : ''
  const answered = dose.status === 'taken' || dose.status === 'not_taken' || dose.status === 'postponed'
  const { onClose } = props
  useEffect(() => {
    if (answered) onClose()
  }, [answered, onClose])
  if (answered) return null
  if (props.elder) return <ElderAlarm dose={dose} onClose={onClose} />
  return (
    <div className="screen no-tabs n2-screen" data-testid="screen-N2" role="dialog" aria-label="약 시간 알람">
      <main className="body n2-body">
        <p className="n2-time">{hhmm(now.toISOString())}</p>
        <MoodPic mood="cheer" />
        <h1 className="n2-title">{slotName(dose)} 시간이에요</h1>
        <p className="n2-line">{[line, meal].filter(Boolean).join(' · ')}</p>
      </main>
      <div className="next n2-actions">
        <button className="btn primary" data-testid="N2-taken" onClick={act.taken}>
          {act.yes}
        </button>
        <div className="btn-row">
          <button className="btn l" data-testid="N2-skip" onClick={act.skip}>
            안 먹어요
          </button>
          <button className="btn l" data-testid="N2-later" onClick={act.later}>
            {act.laterLabel}
          </button>
        </div>
        {act.multi && (
          <button className="link" data-testid="N2-partial" onClick={act.partial}>
            일부만 먹었어요
          </button>
        )}
        <button className="n2-off" data-testid="N2-off" onClick={props.onClose}>
          끄기 (대화방에서 답할게요)
        </button>
      </div>
      {act.sheets}
    </div>
  )
}
