import { nameOf, useApp, useRows } from '../app/context'
import { addDays, hhmm, localToDate, monthDay, sev } from '../app/time'
import type { Dose, Row } from '../bridge/core'
import { todayIso } from '../data/store'
import { ICONS } from '../ui/kit'
import { now as nowMs } from '../app/clock'
import { countDone, done, slotName, useDoseLine, useDoses } from './Dose'
import type { ScenarioGo } from './ChatRoom'
import { useActivePauses } from './Pause'

/**
 * 2차 G6(다나_2차기준_G6G8G7 1장): 홈 맨 위 진한 첫 카드 하나 · 빠른 칸 한 줄 4칸 · 오늘 카드.
 * B4 v0.81 H1(본인) · G4(보호자) 값 그대로. 다음 약 답은 DEC-017 ①대로 1시간 전부터만.
 */

const at = (d: Dose) => localToDate(d.movedAt ?? d.plannedAt).getTime()

function until(ms: number): string {
  const min = Math.round((ms - nowMs()) / 60_000)
  if (min <= 0) return '지금'
  if (min < 60) return `${min}분 뒤`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h}시간 ${m}분 뒤` : `${h}시간 뒤`
}

/** 본인 홈(H1) 첫 카드: 다음 약 시각 32px + 먹었어요 / 안 먹어요 */
export function SelfFirstCard(props: { addMed: () => void }) {
  const app = useApp()
  const doses = useDoses()
  const tomorrow = useDoses(addDays(todayIso(), 1))
  const next = doses.filter((d) => !done(d)).sort((a, b) => at(a) - at(b))[0]
  const line = useDoseLine(next)
  const pauses = useActivePauses(app.person)
  async function stopPause(p: Row) {
    // M10과 같게: 오늘 시작한 쉬기는 지우고, 지난날부터 쉰 것은 어제로 끝냄
    const today = todayIso()
    if (String(p.starts_date) >= today) await app.store.write('med_pause', { id: p.id }, { delete: true })
    else await app.store.write('med_pause', { id: p.id, ends_date: addDays(today, -1) })
    app.bump()
  }
  async function answer(a: 'taken' | 'not_taken') {
    if (!next) return
    await app.store.answer(next.id, a, { personId: app.person ?? undefined })
    app.bump()
  }
  // D-071: 모든 약 알림 쉬는 중이면 약이 없는 사람처럼 보이지 않게
  const pause = pauses.find((p) => !p.bundle_id && String(p.starts_date) <= todayIso())
  if (doses.length === 0 && pause)
    return (
      <div className="first-card" data-testid="H1-first">
        <div className="fc-top">알림 쉬는 중</div>
        <div className="fc-mid">{monthDay(String(pause.ends_date))}까지</div>
        <div className="fc-sub">쉬는 동안은 약 시간에 묻지 않아요</div>
        <div className="fc-btns">
          <button className="fc-no" data-testid="H1-pause-stop" onClick={() => void stopPause(pause)}>
            그만 쉬기 ›
          </button>
        </div>
      </div>
    )
  if (doses.length === 0 && tomorrow.length === 0)
    return (
      <div className="first-card" data-testid="H1-first">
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
        <div className="fc-top">오늘 약 다 했어요</div>
        <div className="fc-big">{t ? hhmm(t.plannedAt) : '—'}</div>
        <div className="fc-sub">{t ? `다음 약 · 내일 ${slotName(t)}` : '다음 약이 없어요'}</div>
      </div>
    )
  }
  const soon = at(next) - nowMs() <= 3600_000
  return (
    <div className="first-card" data-testid="H1-first">
      <div className="fc-top row">
        <span className="grow">다음 약</span>
        <span>{until(at(next))}</span>
      </div>
      <div className="fc-big">{hhmm(next.movedAt ?? next.plannedAt)}</div>
      <div className="fc-sub">
        {slotName(next)}
        {line ? ` · ${line}` : ''}
      </div>
      {soon ? (
        <div className="fc-btns">
          <button className="fc-yes" data-testid="H1-took" onClick={() => answer('taken')}>
            먹었어요
          </button>
          <button className="fc-no" data-testid="H1-skip" onClick={() => answer('not_taken')}>
            안 먹어요
          </button>
        </div>
      ) : (
        <div className="fc-note">1시간 전부터 적을 수 있어요</div>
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
        약 {countDone(doses)} · 아픈 곳 {recs.length}번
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

function Q(props: { d: string; label: string; onClick: () => void; testid: string }) {
  return (
    <button className="q4" data-testid={props.testid} onClick={props.onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden>
        <path d={props.d} />
      </svg>
      {props.label}
    </button>
  )
}

const CHAT = 'M5 6h14v9H9l-4 3z'
const PLUS = 'M12 5v14M5 12h14'
export const BODY = 'M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17.5 9.5h.01'
const PHONE = 'M8 3h8v18H8zM11 18h2'
const SHEET = 'M6 3h9l3 3v15H6zM9 10h6M9 14h6'

/** 빠른 칸 한 줄 4칸: 본인 [약 추가 · 아픈 곳 · 필요할 때 약 · 지난 기록], 보호자 [대화방 · 지난 기록 · 내 약 · 폰 설정(또는 진료 한 장)] */
export function QuickFour(props: {
  guardian: boolean
  childPhone: boolean
  addMed: () => void
  openRoom: () => void
  meds: () => void
  go: (to: ScenarioGo) => void
}) {
  return (
    <div className="quick4">
      {props.guardian ? (
        <>
          <Q testid="H1-q-room" d={CHAT} label="대화방" onClick={props.openRoom} />
          <Q testid="H1-q-records" d={ICONS.calendar} label="지난 기록" onClick={() => props.go('records')} />
          <Q testid="H1-q-meds" d={ICONS.pill} label="내 약" onClick={props.meds} />
          {props.childPhone ? (
            <Q testid="H1-q-phone" d={PHONE} label="폰 설정" onClick={() => props.go('kidSettings')} />
          ) : (
            <Q testid="H1-q-visit" d={SHEET} label="진료 한 장" onClick={() => props.go('visit')} />
          )}
        </>
      ) : (
        <>
          <Q testid="H1-q-add" d={PLUS} label="약 추가" onClick={props.addMed} />
          <Q testid="H1-q-pain" d={BODY} label="아픈 곳" onClick={() => props.go('symptom')} />
          <Q testid="H1-q-prn" d={ICONS.drop} label="필요할 때 약" onClick={() => props.go('prn')} />
          <Q testid="H1-q-records" d={ICONS.calendar} label="지난 기록" onClick={() => props.go('records')} />
        </>
      )}
    </div>
  )
}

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
    ...doses.map((d) => ({
      key: d.id,
      t: d.movedAt ?? d.plannedAt,
      dot: (done(d) ? 'on' : d.id === next?.id ? 'next' : 'left') as Line['dot'],
      name: slotName(d),
      right:
        d.status === 'taken'
          ? '먹었어요'
          : d.status === 'not_taken'
            ? '안 먹어요'
            : d.id === next?.id
              ? '다음'
              : d.status === 'postponed'
                ? '미룸'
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
        <span className="tc-head grow">오늘 약 {countDone(doses)}</span>
        <button className="tc-link" onClick={props.openRoom}>
          {props.guardian ? `${nameOf(app.persons, person)} 방 ›` : '대화로 보기 ›'}
        </button>
      </div>
      {lines.length === 0 && <p className="sub">오늘 먹을 약이 없어요</p>}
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

/** 보호자 홈 아래 '응원 보내기' 카드(안내 면) */
export function CheerCard(props: { onClick: () => void }) {
  const app = useApp()
  return (
    <button className="card cheer-card" data-testid="H1-cheer" onClick={props.onClick}>
      <strong>응원 보내기</strong>
      <span className="sub">{nameOf(app.persons, app.person)}에게 한마디 · 가족 방에서 보내요 ›</span>
    </button>
  )
}
