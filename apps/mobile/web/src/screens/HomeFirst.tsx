import { useState, type ReactNode } from 'react'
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
import { CIcon } from '../ui/colorIcons'
import pillBig from '../assets/icons-lg/pill.webp'

/**
 * 2차 G6(다나_2차기준_G6G8G7 1장): 홈 맨 위 첫 카드 하나(옅은 강조 면 · 큰 시각 · 큰 약 그림 · 오늘 약 막대, 희성님 1/1 확정) · 오늘 약. 빠른 칸 4개는 B6에서 뺌(화면명세 v4.8 H1 · H3).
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

/** 오늘 약 n/m: 회차마다 한 칸(먹음 = 찬 칸, 다음 = 테두리, 나머지 = 빈 칸) */
function DoseBar(props: { doses: Dose[]; next?: Dose }) {
  if (props.doses.length === 0) return null
  return (
    <div className="fc-bar">
      <span className="fc-segs" aria-hidden>
        {props.doses.map((d) => (
          <i key={d.id} className={d.status === 'taken' ? 'is-on' : d.id === props.next?.id ? 'is-next' : undefined} />
        ))}
      </span>
      <b>오늘 약 {countDone(props.doses)}</b>
    </div>
  )
}

/** 첫 카드 뼈대: 작은 제목 · 큰 글 · 설명 · 오른쪽 약 그림 */
function Hero(props: {
  top?: ReactNode
  label: string
  big?: string
  mid?: string
  sub: string
  children?: ReactNode
}) {
  return (
    <div className="first-card" data-testid="H1-first">
      {props.top}
      <div className="fc-head">
        <div className="grow">
          <div className="fc-top">{props.label}</div>
          {props.big && <div className="fc-big">{props.big}</div>}
          {props.mid && <div className="fc-mid">{props.mid}</div>}
          <div className="fc-sub">{props.sub}</div>
        </div>
        <img className="fc-pill" src={pillBig} alt="" aria-hidden draggable={false} />
      </div>
      {props.children}
    </div>
  )
}

/** 본인 홈(H1) 첫 카드: 다음 약 시각 크게 + 먹었어요 / 안 먹어요 + 오늘 약 막대 */
export function SelfFirstCard(props: { addMed: () => void; top?: ReactNode }) {
  return <FirstCard {...props} />
}

/** 보호자 홈(G4) 첫 카드: 그 사람의 다음 약 · 오늘 약 막대(답하는 버튼 없음). 아픈 곳은 아래 PainToday */
export function GuardianFirstCard() {
  const app = useApp()
  return <FirstCard who={nameOf(app.persons, app.person)} />
}

function FirstCard(props: { addMed?: () => void; top?: ReactNode; who?: string }) {
  const app = useApp()
  const doses = useDoses()
  const tomorrow = useDoses(addDays(todayIso(), 1))
  const next = doses.filter((d) => !done(d)).sort((a, b) => at(a) - at(b))[0]
  const line = useDoseLine(next, false)
  const pauses = useActivePauses(app.person)
  const bundles = useRows('med_bundle', app.person ? { person_id: app.person } : null)
  const self = props.who === undefined
  const of = (label: string) => (props.who ? `${props.who} · ${label}` : label)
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
      <Hero
        top={props.top}
        label={of(allPause ? '알림 쉬는 중' : `${pauseName(pause, bundles)} 알림 쉬는 중`)}
        mid={`${monthDay(String(pause.ends_date))}까지`}
        sub="쉬는 동안은 약 시간에 묻지 않아요"
      >
        {self && (
          <div className="fc-btns">
            <button className="fc-no" data-testid="H1-pause-stop" onClick={() => void stopPause(pause)}>
              그만 쉬기 ›
            </button>
          </div>
        )}
      </Hero>
    )
  // 아직 못 읽었거나 이어 쓴 기록을 받는 중이면 약이 없는 것이 아니다
  if (!next && (dosesUnknown(doses) || dosesUnknown(tomorrow) || !pauses)) return null
  if (doses.length === 0 && tomorrow.length === 0)
    return self ? (
      <Hero top={props.top} label="다음 약" mid="먹는 약을 적어 주세요" sub="약을 적으면 먹을 시간에 알려 드려요">
        <div className="fc-btns">
          <button className="fc-yes" onClick={props.addMed}>
            약 추가
          </button>
        </div>
      </Hero>
    ) : (
      <Hero label={of('다음 약')} mid="오늘 먹을 약이 없어요" sub="다음 약이 없어요" />
    )
  if (!next) {
    const t = tomorrow[0]
    return (
      <Hero
        top={props.top}
        // D-1226-50: 오늘 먹을 약이 없는 날(0/0)은 다 한 것이 아니다
        label={of(doses.length ? '오늘 약 다 했어요' : '오늘 먹을 약이 없어요')}
        big={t ? hhmm(t.plannedAt) : '—'}
        sub={t ? `다음 약 · 내일 ${slotName(t)}` : '다음 약이 없어요'}
      >
        <DoseBar doses={doses} />
      </Hero>
    )
  }
  const soon = at(next) - nowMs() <= earlyMs()
  return (
    <Hero
      top={props.top}
      label={of(`다음 약 · ${until(at(next))}`)}
      big={hhmm(next.movedAt ?? next.plannedAt)}
      sub={`${slotName(next)}${line ? ` · ${line}` : ''}`}
    >
      {self && soon && (
        <>
          <div className="fc-btns">
            <button className="fc-yes" data-testid="H1-took" onClick={() => answer('taken')}>
              먹었어요
            </button>
            <button className="fc-no" data-testid="H1-skip" onClick={() => answer('not_taken')}>
              안 먹어요
            </button>
          </div>
          {app.person && <PartialButton link dose={next} personId={app.person} label="일부만 먹었어요 ›" />}
        </>
      )}
      <DoseBar doses={doses} next={next} />
      {self && !soon && <div className="fc-note">{fillText('{early_hours}시간 전부터 적을 수 있어요')}</div>}
    </Hero>
  )
}

/** 보호자 홈: 오늘 아픈 곳 n번 · 마지막 아픈 곳. 누르면 지난 기록(오늘 것이 맨 위) */
export function PainToday(props: { open: () => void }) {
  const app = useApp()
  const person = app.person
  const recs = useRows('symptom_record', person ? { person_id: person, local_date: todayIso() } : null).filter(
    (r) => !r.deleted_at,
  )
  const places = useRows('symptom_place', person ? { person_id: person } : null)
  const last = [...recs].sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)))[0]
  const important = last && places.find((p) => p.id === last.place_id)?.important
  return (
    <button className="pain-today" data-testid="H1-pain" onClick={props.open}>
      <CIcon name="sick" />
      <span className="grow">
        <strong>오늘 아픈 곳 {recs.length}번</strong>
        <small>
          {last
            ? `${important ? '중요 증상' : '마지막'} · ${String(last.place_name)} ${sev(last)} · ${hhmm(String(last.started_at))}`
            : '아직 기록이 없어요'}
        </small>
      </span>
      <span className="chev" aria-hidden>
        ›
      </span>
    </button>
  )
}

export const BODY = 'M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17.5 9.5h.01'

const CHECK = (
  <svg
    viewBox="0 0 24 24"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="3"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
)

/** 오늘 약: 시간 줄(시각 · 점 · 이름 · 오른쪽 상태). 맨 앞에서 잇달아 먹은 회차는 한 줄로 접고, 누르면 펼친다 */
export function TodayCard(props: { guardian: boolean; openRoom: () => void }) {
  const app = useApp()
  const [open, setOpen] = useState(false)
  // D-617-03: 시간 줄은 약 시각(미룬 시각은 오른쪽 상태 'h:mm에 다시') — 대화방 오늘 펼침과 같게
  const got = useDoses()
  const doses = [...got].sort((a, b) => localToDate(a.plannedAt).getTime() - localToDate(b.plannedAt).getTime())
  const next = doses.filter((d) => !done(d)).sort((a, b) => at(a) - at(b))[0]
  const firstLeft = doses.findIndex((d) => d.status !== 'taken')
  const eaten = doses.slice(0, firstLeft < 0 ? doses.length : firstLeft)
  const fold = eaten.length > 1 && !open
  const right = (d: Dose) =>
    d.status === 'taken'
      ? '먹었어요'
      : d.status === 'not_taken'
        ? '안 먹어요'
        : d.status === 'postponed' && d.movedAt
          ? todayState(d)
          : d.id === next?.id
            ? '다음'
            : '남음'
  return (
    <div className="card today-card" data-testid="H1-today">
      <div className="row">
        <h2 className="tc-head grow">오늘 약</h2>
        <button className="tc-link" onClick={props.openRoom}>
          {props.guardian ? `${nameOf(app.persons, app.person)} 방 ›` : '대화로 보기 ›'}
        </button>
      </div>
      {doses.length === 0 && !dosesUnknown(got) && <p className="sub">오늘 먹을 약이 없어요</p>}
      {fold && (
        <button className="tc-row tc-fold" data-testid="H1-eaten" aria-expanded={false} onClick={() => setOpen(true)}>
          <span className="tc-time">{hhmm(eaten[0].plannedAt)}~</span>
          <i className="tc-dot is-on" aria-hidden />
          <span className="grow">{[...new Set(eaten.map((d) => slotName(d).replace(/ 약$/, '')))].join(' · ')}</span>
          <span className="tc-right is-on">
            {CHECK}
            {eaten.length}번 먹음
          </span>
        </button>
      )}
      {(fold ? doses.slice(eaten.length) : doses).map((d) => {
        const kind = d.status === 'taken' ? 'on' : d.id === next?.id ? 'next' : done(d) ? 'done' : 'left'
        return (
          <div key={d.id} className={kind === 'next' ? 'tc-row is-next' : 'tc-row'}>
            <span className="tc-time">{hhmm(d.plannedAt)}</span>
            <i className={`tc-dot is-${kind === 'done' ? 'on' : kind}`} aria-hidden />
            <span className="grow">{slotName(d)}</span>
            <span className={`tc-right is-${kind}`}>
              {kind === 'on' && CHECK}
              {right(d)}
            </span>
          </div>
        )
      })}
    </div>
  )
}
