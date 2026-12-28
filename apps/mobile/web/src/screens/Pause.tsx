import { shortDay, writeLine } from '../data/recordLines'
import { useEffect, useMemo, useState } from 'react'
import { rowsUnread, useApp, useRows } from '../app/context'
import type { Row } from '../bridge/core'
import { addDays, localToDate, monthDay } from '../app/time'
import { now as nowMs } from '../app/clock'
import { cellKey, cellName, endPause, liveCells, pauseName, type Cell, type Pause } from '../data/pauses'
import { newId, todayIso } from '../data/store'
import { Sheet } from '../ui/kit'

/** 쉬는 이유 칩(B5 M10 '왜'). 직접 적기도 됨. reason은 E 열(서버에서 암호화) */
const REASONS = ['검사 전 금식', '의료진이 멈추라고 함', '외출·여행'] // 와이어프레임 B4 v4.5 M10
const LENGTHS: [string, number][] = [['내일 아침까지', 0]]

/**
 * 시간 묶음 쉬기 줄. 화면은 먼저 새로워지고 앱(APK)은 나중일 수 있다 — 이 표를 모르는 옛 앱이면 null
 * (그때 M10은 예전처럼 처방 묶음으로 고른다. 저장해도 옛 앱의 알람은 시간 묶음을 몰라 그대로 울리기 때문)
 */
const UNREAD_TIMES: Row[] = []
export function useTimePauses(person: string | null): Row[] | null {
  const { store, tick } = useApp()
  const [rows, setRows] = useState<Row[] | null>(UNREAD_TIMES)
  useEffect(() => {
    if (!person) return
    let live = true
    store
      .select('med_pause_time', { person_id: person })
      .then((r) => live && setRows(r))
      .catch(() => live && setRows(null))
    return () => {
      live = false
    }
  }, [store, person, tick])
  return rows
}

const UNREAD_PAUSES: Pause[] = []
/** 쉬기 줄 전부(모든 약 · 처방 묶음 · 시간 묶음) */
export function usePauses(person: string | null): Pause[] {
  const byBundle = useRows('med_pause', person ? { person_id: person } : null)
  const byTime = useTimePauses(person)
  return useMemo(
    () =>
      rowsUnread(byBundle) || byTime === UNREAD_TIMES
        ? UNREAD_PAUSES
        : [
            ...byBundle.map((r) => ({ ...r, table: 'med_pause' as const })),
            ...(byTime ?? []).map((r) => ({ ...r, table: 'med_pause_time' as const })),
          ],
    [byBundle, byTime],
  )
}

/** 지금 쉬는 중이거나 앞으로 쉴 줄(끝난 것 빼고). null이면 아직 못 읽음 */
export function useActivePauses(person: string | null): Pause[] | null {
  const today = todayIso()
  const all = usePauses(person)
  if (person && all === UNREAD_PAUSES) return null
  return all.filter((r) => !r.deleted_at && String(r.ends_date) >= today)
}

/**
 * M10 '어떤 약' 칩 글자(R-657-01): 같은 날 직접 넣은 묶음은 이름이 모두 '12/19 받은 약'이라 겹친다.
 * 이름이 겹치는 묶음만 첫 약 이름을 붙인다(예: '12/19 받은 약 · A약 외 1'). 안 겹치면 묶음 이름 그대로
 */
export function bundleLabels(bundles: Row[], meds: Row[]): Map<string, string> {
  const count = new Map<string, number>()
  for (const b of bundles) count.set(String(b.name), (count.get(String(b.name)) ?? 0) + 1)
  const out = new Map<string, string>()
  for (const b of bundles) {
    const name = String(b.name)
    const mine = meds.filter((m) => m.bundle_id === b.id && !m.deleted_at).map((m) => String(m.name))
    out.set(
      String(b.id),
      (count.get(name) ?? 0) > 1 && mine.length
        ? `${name} · ${mine[0]}${mine.length > 1 ? ` 외 ${mine.length - 1}` : ''}`
        : name,
    )
  }
  return out
}

/** M10 알림 쉬기: 어떤 약 · 왜 · 언제까지 → 쉬기 시작. 쉬는 동안 그 약은 회차·알림·'기록 없음' 알림이 없다 */
export function PauseSheet(props: { person: string; onClose: () => void }) {
  const app = useApp()
  const bundles = useRows('med_bundle', { person_id: props.person }).filter((b) => b.status === 'active')
  const labels = bundleLabels(bundles, useRows('medication', { person_id: props.person }))
  const byTime = useTimePauses(props.person) !== null
  const life = useRows('life_time', { person_id: props.person })
  const cells = liveCells(
    useRows('dose_schedule', { person_id: props.person }),
    new Set(bundles.map((b) => String(b.id))),
    todayIso(),
    life,
  )
  const [bundle, setBundle] = useState<string | null>(null)
  const [cell, setCell] = useState<Cell | null>(null)
  const [reason, setReason] = useState('')
  const [days, setDays] = useState<number | null>(0)
  const [own, setOwn] = useState(false)
  const [pick, setPick] = useState(false)
  const today = todayIso()
  // '내일 아침까지': 오늘 시각이 지난 아침 묶음을 고르면 쉴 것은 내일 아침 회차다(검사 전 금식).
  // 이미 지난 낮 · 저녁 묶음이면 내일 아침까지 쉴 회차가 없으니 날짜를 고르게 한다.
  const cellAt = cell && (cell.fixed_time ?? String(life.find((l) => l.slot === cell.slot)?.at_time ?? '').slice(0, 5))
  const gone = Boolean(cellAt) && localToDate(`${today}T${cellAt}:00`).getTime() <= nowMs()
  const untilMorning = !pick && days === 0
  const nothing = untilMorning && gone && String(cellAt) >= '12:00'
  const last = days === null ? null : addDays(today, untilMorning && gone && !nothing ? 1 : days)
  async function start() {
    if (last === null || nothing) return
    const row = {
      id: newId(),
      person_id: props.person,
      starts_date: today,
      ends_date: last,
      reason: reason.trim() || null,
    }
    if (cell) await app.store.write('med_pause_time', { ...row, ...cell })
    else await app.store.write('med_pause', { ...row, bundle_id: bundle })
    // 명세 v4.28 #8: 'A약 12/20부터 쉬어요'
    await writeLine(app.store, {
      person: props.person,
      me: app.me,
      kind: 'med_pause',
      vals: { what: cell ? cellName(cell) : bundle ? (labels.get(bundle) ?? '약') : '모든 약', after: shortDay(today) },
    })
    app.bump()
    props.onClose()
  }
  return (
    <Sheet title="알림을 잠깐 쉬어요" onClose={props.onClose} screenId="M10" className="pause-sheet">
      <p className="label">어떤 약</p>
      <div className="chips fill">
        <button
          className={bundle === null && !cell ? 'chip on' : 'chip'}
          aria-pressed={bundle === null && !cell}
          onClick={() => {
            setBundle(null)
            setCell(null)
          }}
        >
          모든 약
        </button>
        {byTime
          ? cells.map((c) => {
              const on = cell !== null && cellKey(cell) === cellKey(c)
              return (
                <button
                  key={cellKey(c)}
                  className={on ? 'chip on' : 'chip'}
                  aria-pressed={on}
                  data-testid="M10-cell"
                  onClick={() => setCell(c)}
                >
                  {cellName(c)}
                </button>
              )
            })
          : bundles.map((b) => (
              <button
                key={b.id}
                className={bundle === b.id ? 'chip on' : 'chip'}
                aria-pressed={bundle === b.id}
                onClick={() => setBundle(String(b.id))}
              >
                {labels.get(String(b.id))}
              </button>
            ))}
      </div>
      <p className="label">
        왜 <small>(진료 한 장에 함께 남아요)</small>
      </p>
      <div className="chips">
        {REASONS.map((r) => (
          <button
            key={r}
            className={reason === r ? 'chip on' : 'chip'}
            aria-pressed={reason === r}
            onClick={() => {
              setReason(r)
              setOwn(false)
            }}
          >
            {r}
          </button>
        ))}
        <button className={own ? 'chip on' : 'chip'} aria-pressed={own} onClick={() => setOwn(true)}>
          직접 적기
        </button>
      </div>
      {own && (
        <input
          className="field"
          aria-label="직접 적기"
          placeholder="직접 적기"
          maxLength={100}
          value={REASONS.includes(reason) ? '' : reason}
          onChange={(e) => setReason(e.target.value)}
        />
      )}
      <p className="label">언제까지</p>
      <div className="chips fill">
        {LENGTHS.map(([label, n]) => (
          <button
            key={label}
            className={!pick && days === n ? 'chip on' : 'chip'}
            aria-pressed={!pick && days === n}
            onClick={() => {
              setPick(false)
              setDays(n)
            }}
          >
            {label}
          </button>
        ))}
        <label className={pick ? 'chip on m8-direct' : 'chip m8-direct'}>
          {pick && days !== null ? `${monthDay(addDays(today, days))}까지` : '날짜 고르기'}
          <input
            type="date"
            aria-label="쉬는 마지막 날"
            min={today}
            onChange={(e) => {
              if (!e.target.value) return
              setPick(true)
              setDays(Math.round((Date.parse(e.target.value) - Date.parse(today)) / 86_400_000))
            }}
          />
        </label>
      </div>
      {nothing ? (
        <p className="sub" role="status" data-testid="M10-nothing">
          오늘 {cellName(cell!)} 시간은 지났어요. 언제까지 쉴지 날짜를 골라 주세요
        </p>
      ) : (
        last !== null && <p className="sub">{monthDay(last)}까지 알림이 오지 않아요. 기록은 그대로 적을 수 있어요</p>
      )}
      <div className="btn-row">
        <button className="btn l" onClick={props.onClose}>
          취소
        </button>
        <button className="btn l primary" disabled={last === null || nothing} onClick={start}>
          쉬기 시작
        </button>
      </div>
    </Sheet>
  )
}

/** 내 약 위 한 줄: 쉬는 중 · 그만 쉬기 */
export function PauseBand(props: { person: string | null }) {
  const app = useApp()
  const bundles = useRows('med_bundle', props.person ? { person_id: props.person } : null)
  const pauses = useActivePauses(props.person) ?? []
  const today = todayIso()
  if (pauses.length === 0) return null
  return (
    <>
      {pauses.map((p) => {
        const name = pauseName(p, bundles)
        const future = String(p.starts_date) > today
        return (
          <div key={p.id} className="notice row">
            <span className="grow">
              {name} 알림 {future ? `${monthDay(String(p.starts_date))}부터` : '쉬는 중'} ·{' '}
              {monthDay(String(p.ends_date))}
              까지
            </span>
            <button
              className="btn text"
              onClick={async () => {
                await endPause(app.store, p, today)
                await writeLine(app.store, {
                  person: props.person,
                  me: app.me,
                  kind: 'med_resume',
                  vals: { what: name },
                })
                app.bump()
              }}
            >
              그만 쉬기
            </button>
          </div>
        )
      })}
    </>
  )
}
