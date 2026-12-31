/**
 * 홈에서 어제 · 내일 보기(명세 v4.91 H1y · H1t, 희성님 12/27): 어제는 약 · 아픈 곳을 고치고, 내일은 보기만.
 * 어제에서 적은 것은 대화방에 기록 줄을 남기고 가족 폰 알림은 울리지 않는다(서버).
 */
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { useApp, useRows, useWriteState } from '../app/context'
import { addDays, hhmm, monthDay, sev } from '../app/time'
import { nowDate } from '../app/clock'
import type { Dose, Row } from '../bridge/core'
import { todayIso } from '../data/store'
import { shortDay, writeLine } from '../data/recordLines'
import { lastedText } from '../data/lasted'
import { EDGE_EVENT } from '../ui/edgeBack'
import { DoseFix, RecordEdit, SymptomRecord, wordsOf } from './Body'
import { slotName, useDoses } from './Dose'
import { PartialNote, useDoseMeds } from './Partial'

export type DayOffset = -1 | 0 | 1

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토']
const dayText = (date: string) => `${monthDay(date)} (${WEEKDAY[new Date(`${date}T00:00`).getDay()]})`
/** 앱을 이만큼 벗어났다 돌아오면 오늘로(사진 고르기처럼 잠깐 나갔다 오는 것은 그대로) */
const AWAY_MS = 5 * 60_000

/** 지금 보는 날. 날짜가 바뀌거나 오래 벗어났다 돌아오면 오늘 */
export function useDayOffset(): [DayOffset, (to: DayOffset) => void] {
  const [got, setGot] = useState<{ on: string; offset: DayOffset }>({ on: todayIso(), offset: 0 })
  useEffect(() => {
    let left = 0
    const check = () => {
      if (document.visibilityState === 'hidden') left = nowDate().getTime()
      else if (left && nowDate().getTime() - left >= AWAY_MS) setGot({ on: todayIso(), offset: 0 })
    }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  const offset = got.on === todayIso() ? got.offset : 0
  return [offset, (to) => setGot({ on: todayIso(), offset: to })]
}

/** 좌우로 밀기: 오른쪽으로 밀면 앞 날, 왼쪽으로 밀면 다음 날 */
export function DaySwipe(props: { offset: DayOffset; go: (to: DayOffset) => void; children: ReactNode }) {
  const from = useRef<{ x: number; y: number } | null>(null)
  const start = (e: TouchEvent) => {
    // 아래에서 올라온 창 안의 밀기는 날짜를 바꾸지 않는다
    const inSheet = (e.target as HTMLElement).closest?.('.sheet-bg, [role="dialog"]')
    from.current = inSheet ? null : { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY }
  }
  const end = (e: TouchEvent) => {
    if (!from.current) return
    const dx = e.changedTouches[0].clientX - from.current.x
    const dy = e.changedTouches[0].clientY - from.current.y
    from.current = null
    if (Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 2) return
    const to = props.offset + (dx > 0 ? -1 : 1)
    if (to >= -1 && to <= 1) props.go(to as DayOffset)
  }
  // 아이폰 왼쪽 끝 밀기: 홈에서는 뒤로 갈 곳이 없어 어제로(APP-IOS-05)
  const { offset, go } = props
  useEffect(() => {
    const prev = () => offset > -1 && go((offset - 1) as DayOffset)
    window.addEventListener(EDGE_EVENT, prev)
    return () => window.removeEventListener(EDGE_EVENT, prev)
  }, [offset, go])
  return (
    <div className="day-swipe" data-testid="day-swipe" onTouchStart={start} onTouchEnd={end}>
      {props.children}
    </div>
  )
}

/** ‹ 어제 · 오늘 · 내일 › 날짜 줄. 오늘이 아니면 '오늘로 돌아가기' */
export function DateBar(props: { offset: DayOffset; go: (to: DayOffset) => void }) {
  const { offset, go } = props
  const word = offset < 0 ? '어제' : offset > 0 ? '내일' : '오늘'
  return (
    <>
      <div className={offset ? 'day-bar away' : 'day-bar'} data-testid="H1-daybar">
        <button aria-label="어제" disabled={offset <= -1} onClick={() => go((offset - 1) as DayOffset)}>
          ‹
        </button>
        <p aria-live="polite">
          <b>{word}</b> {dayText(addDays(todayIso(), offset))}
        </p>
        <button aria-label="내일" disabled={offset >= 1} onClick={() => go((offset + 1) as DayOffset)}>
          ›
        </button>
      </div>
      {offset !== 0 && (
        <button className="btn pri" data-testid="H1-to-today" onClick={() => go(0)}>
          오늘로 돌아가기
        </button>
      )}
    </>
  )
}

function DoseRow(props: { dose: Dose; said: string; warn?: boolean; action?: { label: string; run: () => void } }) {
  const meds = useDoseMeds(props.dose)
  const { dose } = props
  return (
    <div className={props.warn ? 'day-row open' : 'day-row'} data-testid="day-dose">
      <span className="day-when">{hhmm(dose.plannedAt)}</span>
      <span className="grow">
        <b>{slotName(dose)}</b>
        <small>{meds.map((m) => m.name).join(' · ')}</small>
        <small className="day-said">{props.said}</small>
        <PartialNote dose={dose} />
      </span>
      {props.action && (
        <button className="btn xs" aria-label={`${slotName(dose)} ${props.action.label}`} onClick={props.action.run}>
          {props.action.label}
        </button>
      )}
    </div>
  )
}

/** H1y 어제: 약 · 아픈 곳을 보고 고친다(대신 적기가 꺼진 보호자는 보기만) */
export function YesterdayHome(props: { who?: string; records: () => void; places: () => void }) {
  const app = useApp()
  const person = app.person!
  const date = addDays(todayIso(), -1)
  const doses = useDoses(date)
  const occ = useRows('dose_occurrence', { person_id: person, local_date: date })
  const recs = [...useRows('symptom_record', { person_id: person, local_date: date })]
    .filter((r) => !r.deleted_at)
    .sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)))
  const denied = useWriteState() === 'no'
  const via = person === app.me ? 'self' : 'guardian'
  const scale = String(app.persons.find((p) => p.id === person)?.severity_scale ?? 'adult5')
  const [fix, setFix] = useState<Dose | null>(null)
  const [edit, setEdit] = useState<Row | null>(null)
  const [add, setAdd] = useState(false)
  const taken = doses.filter((d) => d.status === 'taken').length
  const takenAtOf = (id: string) => {
    const t = occ.find((o) => o.id === id)?.taken_at
    return t ? String(t) : null
  }
  const line = async (what: string) => {
    await writeLine(app.store, {
      person,
      me: app.me,
      kind: 'past_fix',
      vals: { what: `${shortDay(date)} ${what}` },
    })
    app.bump()
  }
  const said = (d: Dose) => {
    const at = takenAtOf(d.id)
    if (d.status === 'taken') return at ? `${hhmm(at)} 먹었어요` : '먹었어요'
    return d.status === 'not_taken' ? '안 먹어요' : '기록이 아직 없어요'
  }
  return (
    <>
      <div className="card" data-testid="H1-yesterday-meds">
        <p className="day-head">
          {props.who ? `${props.who} · ` : ''}어제 약{doses.length ? ` ${taken}/${doses.length}` : ''}
        </p>
        {doses.length === 0 && <p className="sub">어제 먹을 약이 없었어요</p>}
        {doses.map((d) => {
          const answered = d.status === 'taken' || d.status === 'not_taken'
          return (
            <DoseRow
              key={d.id}
              dose={d}
              said={said(d)}
              warn={!answered}
              action={denied ? undefined : { label: answered ? '고치기' : '적기', run: () => setFix(d) }}
            />
          )
        })}
      </div>
      <div className="card" data-testid="H1-yesterday-pain">
        <p className="day-head">어제 아픈 곳 {recs.length}번</p>
        {recs.length === 0 && <p className="sub">어제 아픈 곳 기록이 없어요</p>}
        {recs.map((r) => (
          <div key={r.id} className="day-row">
            <span className="grow">
              <b>
                {String(r.place_name)} {sev(r)}
              </b>
              <small>
                어제 {hhmm(String(r.started_at))}
                {r.duration_min ? ` · ${lastedText(r.duration_min)}` : ''}
              </small>
            </span>
            {!denied && (
              <button className="btn xs" aria-label={`${String(r.place_name)} 고치기`} onClick={() => setEdit(r)}>
                고치기
              </button>
            )}
          </div>
        ))}
        {!denied && (
          <button className="day-add" data-testid="H1-yesterday-add" onClick={() => setAdd(true)}>
            ＋ 어제 아픈 곳 더하기
          </button>
        )}
      </div>
      <button className="day-older" onClick={props.records}>
        그 전 날은 지난 기록에서 ›
      </button>
      {fix && (
        <DoseFix
          dose={fix}
          person={person}
          via={via}
          takenAtNow={takenAtOf(fix.id)}
          onSaved={(what) => void line(`${slotName(fix)} ${what}`)}
          onClose={() => setFix(null)}
        />
      )}
      {edit && (
        <RecordEdit
          rec={edit}
          words={wordsOf(scale)}
          onSaved={(what) => void line(`${String(edit.place_name)} 아픈 기록 ${what}`)}
          onClose={() => setEdit(null)}
        />
      )}
      {add && (
        <SymptomRecord
          day={date}
          onAdded={(place, at) => void line(`${place} 아픔 ${hhmm(at)}`)}
          onBack={() => setAdd(false)}
          onImportant={() => setAdd(false)}
          editList={() => {
            setAdd(false)
            props.places()
          }}
        />
      )}
    </>
  )
}

/** H1t 내일: 보기만 */
export function TomorrowHome(props: { who?: string }) {
  const app = useApp()
  const person = app.person!
  const date = addDays(todayIso(), 1)
  const doses = useDoses(date)
  const visits = useRows('visit', { person_id: person }).filter(
    (v) => !v.deleted_at && todayIso(new Date(String(v.starts_at))) === date,
  )
  const pauses = useRows('med_pause', { person_id: person }).filter(
    (p) => !p.deleted_at && String(p.starts_date) <= date && String(p.ends_date) >= date,
  )
  return (
    <>
      <div className="card" data-testid="H1-tomorrow-meds">
        <p className="day-head">
          {props.who ? `${props.who} · ` : ''}내일 약 {doses.length}번
        </p>
        {doses.length === 0 && (
          <p className="sub">
            {pauses.length ? `알림 쉬는 중 · ${monthDay(String(pauses[0].ends_date))}까지` : '내일 먹을 약이 없어요'}
          </p>
        )}
        {doses.map((d) => (
          <DoseRow key={d.id} dose={d} said="예정" />
        ))}
      </div>
      {visits.map((v) => (
        <div key={v.id} className="card" data-testid="H1-tomorrow-visit">
          <p className="day-head">내일 일정</p>
          <b>
            {hhmm(String(v.starts_at))} 진료
            {v.hospital ? ` · ${String(v.hospital)}` : ''}
          </b>
        </div>
      ))}
      <p className="day-note">내일 약은 내일 적을 수 있어요</p>
    </>
  )
}
