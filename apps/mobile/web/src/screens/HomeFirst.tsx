import type { ReactNode } from 'react'
import { nameOf, useApp, useRows } from '../app/context'
import { addDays, hhmm, localToDate, monthDay, sev } from '../app/time'
import type { Dose } from '../bridge/core'
import { todayIso } from '../data/store'
import { answerAll } from '../data/twins'
import { earlyMs, fillText } from '../data/settings'
import { now as nowMs } from '../app/clock'
import { countDone, done, dosesUnknown, slotName, todayState, useDoseLine, useDoses } from './Dose'
import { endPause, pauseName, type Pause } from '../data/pauses'
import { useActivePauses } from './Pause'
import { PartialButton } from './Partial'

/**
 * 2차 G6(다나_2차기준_G6G8G7 1장): 홈 맨 위 진한 첫 카드 하나 · 오늘 카드. 빠른 칸 4개는 B6에서 뺌(화면명세 v4.8 H1 · H3).
 * B4 v0.81 H1(본인) · G4(보호자) 값 그대로. 다음 약 답은 DEC-017 ①대로 1시간 전부터만.
 */

export const at = (d: Dose) => localToDate(d.movedAt ?? d.plannedAt).getTime()

function until(ms: number): string {
  const min = Math.round((ms - nowMs()) / 60_000)
  if (min <= 0) return '지금'
  if (min < 60) return `${min}분 뒤`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h}시간 ${m}분 뒤` : `${h}시간 뒤`
}

/** 본인 홈(H1) 첫 카드: 다음 약 시각 32px + 먹었어요 / 안 먹어요 */
export function SelfFirstCard(props: { addMed: () => void; top?: ReactNode }) {
  const app = useApp()
  const doses = useDoses()
  const tomorrow = useDoses(addDays(todayIso(), 1))
  const next = doses.filter((d) => !done(d)).sort((a, b) => at(a) - at(b))[0]
  const line = useDoseLine(next, false)
  const pauses = useActivePauses(app.person)
  const bundles = useRows('med_bundle', app.person ? { person_id: app.person } : null)
  async function stopPause(p: Pause) {
    await endPause(app.store, p, todayIso())
    app.bump()
  }
  async function answer(a: 'taken' | 'not_taken') {
    if (!next) return
    await answerAll(app.store, next, a, { personId: app.person ?? undefined })
    app.bump()
  }
  // D-071: 모든 약 알림 쉬는 중이면 약이 없는 사람처럼 보이지 않게
  // 묶음만 쉬어도 오늘 · 내일 회차가 하나도 없으면 같은 까닭으로 이 카드(이름을 붙여)
  const resting = (pauses ?? []).filter((p) => String(p.starts_date) <= todayIso())
  const allPause = resting.find((p) => p.table === 'med_pause' && !p.bundle_id)
  const pause = allPause ?? (tomorrow.length === 0 ? resting[0] : undefined)
  if (doses.length === 0 && pause)
    return (
      <div className="first-card" data-testid="H1-first">
        {props.top}
        <div className="fc-top">{allPause ? '알림 쉬는 중' : `${pauseName(pause, bundles)} 알림 쉬는 중`}</div>
        <div className="fc-mid">{monthDay(String(pause.ends_date))}까지</div>
        <div className="fc-sub">쉬는 동안은 약 시간에 묻지 않아요</div>
        <div className="fc-btns">
          <button className="fc-no" data-testid="H1-pause-stop" onClick={() => void stopPause(pause)}>
            그만 쉬기 ›
          </button>
        </div>
      </div>
    )
  // 아직 못 읽었거나 이어 쓴 기록을 받는 중이면 약이 없는 것이 아니다
  if (!next && (dosesUnknown(doses) || dosesUnknown(tomorrow) || !pauses)) return null
  if (doses.length === 0 && tomorrow.length === 0)
    return (
      <div className="first-card" data-testid="H1-first">
        {props.top}
        <div className="fc-top">먹는 약을 적어 주세요</div>
        <div className="fc-sub">약을 적으면 먹을 시간에 알려 드려요</div>
        <div className="fc-btns">
          <button className="fc-yes" onClick={props.addMed}>
            약 추가
          </button>
        </div>
      </div>
    )
  if (!next) {
    const t = tomorrow[0]
    return (
      <div className="first-card" data-testid="H1-first">
        {props.top}
        {/* D-1226-50: 오늘 먹을 약이 없는 날(0/0)은 다 한 것이 아니다 */}
        <div className="fc-top">{doses.length ? '오늘 약 다 했어요' : '오늘 먹을 약이 없어요'}</div>
        <div className="fc-big">{t ? hhmm(t.plannedAt) : '—'}</div>
        <div className="fc-sub">{t ? `다음 약 · 내일 ${slotName(t)}` : '다음 약이 없어요'}</div>
      </div>
    )
  }
  const soon = at(next) - nowMs() <= earlyMs()
  return (
    <div className="first-card" data-testid="H1-first">
      {props.top}
      <div className="fc-top row">
        <span className="grow">다음 약</span>
        <span>{until(at(next))}</span>
      </div>
      <div className="fc-time">
        <div className="fc-big">{hhmm(next.movedAt ?? next.plannedAt)}</div>
        <div className="fc-sub">
          {slotName(next)}
          {line ? ` · ${line}` : ''}
        </div>
      </div>
      {soon ? (
        <>
          <div className="fc-btns">
            <button className="fc-yes" data-testid="H1-took" onClick={() => answer('taken')}>
              먹었어요
            </button>
            <button className="fc-no" data-testid="H1-skip" onClick={() => answer('not_taken')}>
              안 먹어요
            </button>
          </div>
          {app.person && <PartialButton link dose={next} personId={app.person} label="일부만 먹었어요" />}
        </>
      ) : (
        <div className="fc-note">{fillText('{early_hours}시간 전부터 적을 수 있어요')}</div>
      )}
    </div>
  )
}

/** 보호자 홈(G4) 첫 카드: 오늘 상태 한 줄 · 약 n/m · 아픈 곳 n번 · 마지막 아픈 곳 */
export function GuardianFirstCard() {
  const app = useApp()
  const doses = useDoses()
  const person = app.person
  const recs = useRows('symptom_record', person ? { person_id: person, local_date: todayIso() } : null).filter(
    (r) => !r.deleted_at,
  )
  const places = useRows('symptom_place', person ? { person_id: person } : null)
  const last = [...recs].sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)))[0]
  const important = last && places.find((p) => p.id === last.place_id)?.important
  return (
    <div className="first-card" data-testid="H1-first">
      <div className="fc-top">{nameOf(app.persons, person)} · 오늘 상태 한 줄</div>
      <div className="fc-mid">
        {!dosesUnknown(doses) && `약 ${countDone(doses)} · `}아픈 곳 {recs.length}번
      </div>
      <div className="fc-sub">
        {last
          ? `${String(last.place_name)} ${sev(last)} · ${hhmm(String(last.started_at))} · ${
              important ? '중요 증상' : '중요 증상 아님'
            }`
          : '오늘 아픈 곳 기록이 없어요'}
      </div>
    </div>
  )
}

export const BODY = 'M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17.5 9.5h.01'

/** 오늘 카드: 시간 줄(시각 42 · 점 · 이름 · 오른쪽 상태). 보호자는 약과 아픈 곳을 한 시간 줄에 */
export function TodayCard(props: { guardian: boolean; openRoom: () => void }) {
  const app = useApp()
  const doses = useDoses()
  const person = app.person
  const recs = useRows('symptom_record', person ? { person_id: person, local_date: todayIso() } : null).filter(
    (r) => props.guardian && !r.deleted_at,
  )
  const next = doses.filter((d) => !done(d)).sort((a, b) => at(a) - at(b))[0]
  type Line = { key: string; t: string; dot: 'on' | 'next' | 'left' | 'pain'; name: string; right: string }
  const lines: Line[] = [
    // D-617-03: 시간 줄은 약 시각(미룬 시각은 오른쪽 상태 'h:mm에 다시') — 대화방 오늘 펼침과 같게
    ...doses.map((d) => ({
      key: d.id,
      t: d.plannedAt,
      dot: (done(d) ? 'on' : d.id === next?.id ? 'next' : 'left') as Line['dot'],
      name: slotName(d),
      right:
        d.status === 'taken'
          ? '먹었어요'
          : d.status === 'not_taken'
            ? '안 먹어요'
            : d.status === 'postponed' && d.movedAt
              ? todayState(d)
              : d.id === next?.id
                ? '다음'
                : '남음',
    })),
    ...recs.map((r) => ({
      key: String(r.id),
      t: String(r.started_at),
      dot: 'pain' as const,
      name: `${String(r.place_name)} ${sev(r)}`,
      right: '아픈 곳',
    })),
  ].sort((a, b) => localToDate(a.t).getTime() - localToDate(b.t).getTime())
  return (
    <div className="card today-card" data-testid="H1-today">
      <div className="row">
        <span className="tc-head grow">오늘 약{!dosesUnknown(doses) && ` ${countDone(doses)}`}</span>
        <button className="tc-link" onClick={props.openRoom}>
          {props.guardian ? `${nameOf(app.persons, person)} 방 ›` : '대화로 보기 ›'}
        </button>
      </div>
      {lines.length === 0 && !dosesUnknown(doses) && <p className="sub">오늘 먹을 약이 없어요</p>}
      {lines.map((l) => (
        <div key={l.key} className="tc-row">
          <span className="tc-time">{hhmm(l.t)}</span>
          <i className={`tc-dot is-${l.dot}`} aria-hidden />
          <span className="grow">{l.name}</span>
          <span className="tc-right">{l.right}</span>
        </div>
      ))}
    </div>
  )
}
