import { useEffect, useState } from 'react'
import { useRowsOf } from '../app/context'
import { useElder } from '../app/useElder'
import { releaseBehind } from '../app/alarmGate'
import { nowDate } from '../app/clock'
import { hhmm } from '../app/time'
import type { Dose } from '../bridge/core'
import { partsOf } from '../data/twins'
import { LockWait } from '../ui/LockWait'
import { MoodPic } from '../ui/yeonami'
import { ElderAlarm } from './ElderAlarm'
import { slotName, useDoseAnswer, useDoseLine, useDoses, useRungDose } from './Dose'

/**
 * N2 전체화면 알람(와이어프레임 B4 v4.5): 잠금 화면 위로 뜬 약 알림을 누르면 이 화면.
 * 먹었어요 · 안 먹어요 · 조금 있다가(C9) · 일부만 먹었어요(약 2가지 이상) · 끄기(대화방에서 답함).
 */
export function AlarmFull(props: { occurrenceId: string; onClose: () => void }) {
  const { dose, gone } = useRungDose(props.occurrenceId, useDoses())
  const { elder } = useElder()
  // 알람 화면이 떴으니 뒤 화면도 다시 읽게
  const shown = Boolean(dose)
  useEffect(() => {
    if (shown) releaseBehind()
  }, [shown, props.occurrenceId])
  if (!dose) return <LockWait gone={gone} onClose={props.onClose} />
  return <AlarmFor key={dose.id} elder={elder} dose={dose} onClose={props.onClose} />
}

function AlarmFor(props: { dose: Dose; elder: boolean; onClose: () => void }) {
  const { dose } = props
  const now = nowDate()
  const act = useDoseAnswer(dose, now)
  const line = useDoseLine(dose)
  const meals = new Set(
    useRowsOf(
      'dose_schedule',
      'id',
      partsOf(dose).map((d) => d.scheduleId),
    ).map((r) => r.meal),
  )
  // 같은 시각 두 처방의 식전 · 식후가 다르면 한쪽 말만 적지 않는다(R-1230-02)
  const at = meals.size === 1 ? [...meals][0] : null
  const meal = at === 'after' ? '식후' : at === 'before' ? '식전' : at === 'between' ? '식간' : ''
  // 미룬 약이 다시 울릴 때 상태는 아직 '미룸'이다 → 이 화면에서 새로 미룬 것만 답한 것으로 본다(D-1226-60)
  const [movedAtOpen] = useState(dose.movedAt)
  const putOff =
    dose.status === 'postponed' && dose.movedAt !== movedAtOpen && Date.parse(dose.movedAt ?? '') > now.getTime()
  const answered = dose.status === 'taken' || dose.status === 'not_taken' || putOff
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
