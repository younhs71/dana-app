import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp, useRows } from '../app/context'
import { josa } from '../app/josa'
import { lastedText } from '../data/lasted'
import { joinDoses } from '../data/twins'
import { addDays, hhmm, isWord3, localToDate, monthDay, notYet, sayTime, sev, WORD3 } from '../app/time'
import { now as nowMs } from '../app/clock'
import type { Row } from '../bridge/core'
import { todayIso } from '../data/store'
import {
  before,
  buckets,
  daySplit,
  daysIn,
  doseSum,
  glance,
  missCells,
  sunday,
  topWhen,
  painCells,
  placeTable,
  rangeText,
  recsIn,
  sevText,
  sortRecs,
  unitOf,
  WHEN,
  WHEN_HOURS,
  whenOf,
  type Bucket,
  type DayDose,
  type PainCell,
  type Range,
} from '../data/history'
import { Sheet } from '../ui/kit'
import { slotName } from './Dose'

/**
 * 지난 기록 · 기간 화면(R1w·R1m·R1v·R1q / R2w·R2m·R2h·R2q / R4w·R4m·R4q) — 화면명세 v4.35, 와이어프레임 B4 v4.28.
 * 순서: 한눈에 → 흐름 그림 → (아픈 곳 탭: 주로 언제 → 아픈 곳마다 표) → 달력 → 기록 목록.
 * 판단하지 않는다: 앞 기간 숫자와 이번 숫자를 나란히 둘 뿐, 풀이 문장 · 좋아짐/나빠짐 색이 없다. 약은 앞 기간과 비교하지 않는다.
 */
export type Tab = 'all' | 'pain' | 'med'

/** 기간 안 날마다 약 회차(시각이 지난 것만 · D-034) */
export function useDayDoses(person: string, r: Range): DayDose[] | null {
  const app = useApp()
  const [out, setOut] = useState<DayDose[] | null>(null)
  useEffect(() => {
    let live = true
    setOut(null)
    ;(async () => {
      const at = nowMs()
      const today = todayIso()
      const days: DayDose[] = []
      for (let d = r.from; d <= r.to && d <= today; d = addDays(d, 1)) {
        const came = (await app.store.doses(d, person)).filter((x) => !notYet(x, at))
        const blank = (x: { status: unknown }) => !x.status || x.status === 'no_record' || x.status === 'postponed'
        const bundles: Record<string, { total: number; none: number }> = {}
        for (const x of came) {
          const o = (bundles[x.bundleId] ??= { total: 0, none: 0 })
          o.total++
          if (blank(x)) o.none++
        }
        // D-1231-03: 묶음별 수는 처방대로, 하루 수는 화면의 회차처럼 같은 시각을 한 번으로
        const once = joinDoses(came)
        days.push({
          bundles,
          date: d,
          total: once.length,
          taken: once.filter((x) => x.status === 'taken').length,
          missing: once
            .filter((x) => !x.status || x.status === 'no_record' || x.status === 'postponed')
            .map((x) => ({ id: x.id, name: slotName(x), time: hhmm(x.plannedAt) })),
        })
      }
      if (live) setOut(days)
    })()
    return () => {
      live = false
    }
  }, [app.store, person, r.from, r.to, app.tick])
  return out
}

/** 한눈에의 '앞 숫자(작게) → 이번 숫자(크게)' */
function Versus(props: { prev?: string | null; cur: string; big?: boolean }) {
  return (
    <span className={props.big ? 'hx-vs big' : 'hx-vs'}>
      {props.prev !== null && props.prev !== undefined && (
        <>
          <span className="was">{props.prev}</span>
          <span className="to" aria-label="에서">
            →
          </span>
        </>
      )}
      <b>{props.cur}</b>
    </span>
  )
}

/** 날짜 나눔 띠: 아픈 날 · 없었어요 · 안 적은 날. note: 두 말의 뜻 한 줄(지난 기록만, X9는 '숫자 읽는 법'에 있음) */
export function DayBand(props: { pain: number; none: number; blank: number; note?: boolean }) {
  const total = Math.max(1, props.pain + props.none + props.blank)
  return (
    <div className="hx-band" data-testid="HX-band">
      <svg viewBox={`0 0 ${total} 1`} preserveAspectRatio="none" aria-hidden>
        <rect className="pain" x={0} y={0} width={props.pain} height={1} />
        <rect className="none" x={props.pain} y={0} width={props.none} height={1} />
        <rect className="blank" x={props.pain + props.none} y={0} width={props.blank} height={1} />
      </svg>
      <div className="keys">
        <span>
          <i className="pain" /> 아픈 날 <b>{props.pain}일</b>
        </span>
        <span>
          <i className="none" /> 없었어요 <b>{props.none}일</b>
        </span>
        <span>
          <i className="blank" /> 안 적은 날 <b>{props.blank}일</b>
        </span>
      </div>
      {props.note && (
        <p className="note" data-testid="HX-band-note">
          <span>없었어요 = 안 아팠다고 적은 날</span> · <span>안 적은 날 = 알 수 없는 날</span>
        </p>
      )}
    </div>
  )
}

/** '11~14시'. 좁은 화면에서는 ~ 뒤에서 두 줄(가이드 v2.2 11-7) */
const HourRange = ({ v }: { v: string }) => {
  const at = v.indexOf('~') + 1
  return (
    <small className="hours">
      {v.slice(0, at)}
      <wbr />
      {v.slice(at)}
    </small>
  )
}

/** 한눈에(전체 탭 · X9): 약 큰 숫자 + 아픈 횟수 비교 큰 숫자 + 날짜 나눔 띠 */
export function GlanceAll(props: {
  dose: { taken: number; total: number; missing: number } | null
  count: number
  prevCount: number | null
  prevName: string
  split: { pain: number; none: number; blank: number }
  /** 띠 아래에 두 말의 뜻 한 줄 */
  note?: boolean
  /** X9: 띠 아래 칸(아픈 날 · 세기) */
  children?: ReactNode
}) {
  return (
    <section className="card hx-glance" data-testid="HX-glance">
      <div className="hx-heroes">
        <div>
          <small>약 · 먹었어요</small>
          <b className="num" data-testid="HX-dose">
            {props.dose ? `${props.dose.taken}/${props.dose.total}회` : '세는 중…'}
          </b>
          {props.dose && props.dose.missing > 0 && <small>안 적음 {props.dose.missing}회</small>}
        </div>
        <div>
          <small>아픈 횟수{props.prevCount !== null ? ` · ${josa(props.prevName, '와')} 비교` : ''}</small>
          <Versus big prev={props.prevCount !== null ? `${props.prevCount}회` : null} cur={`${props.count}회`} />
        </div>
      </div>
      <DayBand {...props.split} note={props.note} />
      {props.children}
    </section>
  )
}

/** 흐름 그림: 아픈 횟수(앞 기간 가는 회색 막대 + 이번 넓은 주황 막대) · 약 안 적음 */
export function FlowChart(props: {
  bks: Bucket[]
  cur: (PainCell | null)[] | null
  prev: (PainCell | null)[] | null
  /** 아직 안 온 날(누를 수 없음) */
  off?: (i: number) => boolean
  miss: number[] | null
  prevName: string
  day?: boolean
  selected?: number
  onPick?: (i: number) => void
  /** X9: 카드 안에 그린다(카드 겹침 없이) */
  inside?: boolean
  /** X9: ▼ 약 바뀐 날(YYYY-MM-DD) */
  marks?: string[]
}) {
  const [metric, setMetric] = useState<'n' | 'sev'>('n')
  const val = (c: PainCell | null | undefined) => (c ? (metric === 'n' ? c.n : c.sev) : 0)
  const max = Math.max(1, ...(props.cur ?? []).map(val), ...(props.prev ?? []).map(val))
  const h = (v: number) => (v <= 0 ? 1 : Math.max(2, Math.round((v / max) * 50)))
  const show = (v: number) => (metric === 'n' ? String(v) : v ? sevText(Math.round(v * 10) / 10) : '0')
  return (
    <section className={props.inside ? 'hx-flow inside' : 'card hx-flow'} data-testid="HX-flow">
      {props.cur && (
        <div className="hx-flow-top">
          <span className="keys">
            {props.prev && (
              <>
                <i className="prev" /> {props.prevName}
              </>
            )}
            <i className="cur" /> 이번
          </span>
          <span className="hx-toggle" role="group" aria-label="막대 값">
            <button aria-pressed={metric === 'n'} onClick={() => setMetric('n')}>
              횟수
            </button>
            <button aria-pressed={metric === 'sev'} onClick={() => setMetric('sev')}>
              세기
            </button>
          </span>
        </div>
      )}
      <div className={props.day ? 'hx-cols daily' : 'hx-cols'}>
        <div className="hx-col head" aria-hidden>
          {!!props.marks?.length && <span className="mark" />}
          {props.cur && <span className="bars">{metric === 'n' ? '아픈 횟수' : '세기'}</span>}
          {props.miss && <span className="miss">약 안 적음</span>}
          <span className="lab" />
        </div>
        {props.bks.map((b, i) => {
          const c = props.cur?.[i]
          const p = props.prev?.[i]
          const m = props.miss?.[i] ?? 0
          const off = props.off?.(i) ?? false
          return (
            <button
              key={b.from}
              className={props.selected === i ? 'hx-col on' : 'hx-col'}
              data-testid={`HX-col-${i}`}
              disabled={off}
              aria-label={`${b.label.replace('\n', ' ')}${props.cur ? ` 아픈 횟수 ${c ? c.n : '안 적음'}` : ''}${props.miss ? ` 약 안 적음 ${m}` : ''}`}
              onClick={() => props.onPick?.(i)}
            >
              {!!props.marks?.length && (
                <span className="mark" aria-hidden>
                  {props.marks.some((d) => d >= b.from && d <= b.to) ? '▼' : ''}
                </span>
              )}
              {props.cur && (
                <span className="bars">
                  {props.prev && p && (
                    <span className="prev">
                      <small>{show(val(p))}</small>
                      <svg viewBox="0 0 10 50" preserveAspectRatio="none" aria-hidden>
                        <rect x={0} y={50 - h(val(p))} width={10} height={h(val(p))} />
                      </svg>
                    </span>
                  )}
                  <span className="cur">
                    {c === null ? (
                      <small>–</small>
                    ) : (
                      <>
                        <small className={val(c) ? 'has' : ''}>{show(val(c))}</small>
                        <svg viewBox="0 0 10 50" preserveAspectRatio="none" aria-hidden>
                          <rect
                            className={val(c) ? '' : 'zero'}
                            x={0}
                            y={50 - h(val(c))}
                            width={10}
                            height={h(val(c))}
                          />
                        </svg>
                      </>
                    )}
                  </span>
                </span>
              )}
              {props.miss && <span className="miss">{off ? null : m > 0 ? <b>{m}</b> : <i />}</span>}
              <span className="lab">{b.label}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** 달력(한 번에 한 달): 전체 = 아픈 날 점 + 약 빠진 날 주황 테두리 · 아픈 곳 = 짙을수록 센 날 · 약 = 빠진 날 주황 테두리(먹은 수/먹을 수) */
function MonthCal(props: {
  mode: Tab
  range: Range
  recs: Row[]
  doses: DayDose[]
  month: string
  setMonth: (m: string) => void
  pickDay: (d: string) => void
}) {
  const today = todayIso()
  const { month, setMonth } = props
  const first = `${month}-01`
  const next = addDays(first, 32).slice(0, 7)
  const prev = addDays(first, -1).slice(0, 7)
  const lead = new Date(`${first}T00:00`).getDay()
  const cells: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let d = first; d.slice(0, 7) === month; d = addDays(d, 1)) cells.push(d)
  const swipe = useRef(0)
  const go = (n: number) => {
    const to = n < 0 ? prev : next
    if (to >= props.range.from.slice(0, 7) && to <= props.range.to.slice(0, 7)) setMonth(to)
  }
  const top = (d: string) => {
    const day = props.recs.filter((r) => String(r.local_date) === d)
    if (!day.length) return 0
    return Math.max(...day.map((r) => (r.severity === null || r.severity === undefined ? 2 : Number(r.severity))))
  }
  const [y, m] = month.split('-').map(Number)
  return (
    <section className="card hx-cal" data-testid="HX-cal">
      <div className="hx-cal-top">
        <b>
          {y}년 {m}월
        </b>
        <span>
          <button aria-label="이전 달" disabled={prev < props.range.from.slice(0, 7)} onClick={() => go(-1)}>
            ‹
          </button>
          <button aria-label="다음 달" disabled={next > props.range.to.slice(0, 7)} onClick={() => go(1)}>
            ›
          </button>
        </span>
      </div>
      <div
        className="hx-cal-grid"
        onTouchStart={(e) => (swipe.current = e.changedTouches[0].clientX)}
        onTouchEnd={(e) => {
          const dx = e.changedTouches[0].clientX - swipe.current
          if (Math.abs(dx) > 60) go(dx > 0 ? -1 : 1)
        }}
      >
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />
          const inside = d >= props.range.from && d <= props.range.to && d <= today
          const dd = props.doses.find((x) => x.date === d)
          const missed = Boolean(dd && dd.missing.length)
          const lvN = top(d)
          const lv = lvN >= 4 ? 4 : lvN >= 3 ? 3 : lvN >= 2 ? 2 : lvN > 0 ? 1 : 0
          const cls = [
            'day',
            !inside && 'out',
            props.mode === 'pain' && inside && `lv${lv}`,
            props.mode !== 'pain' && inside && (missed ? 'missed' : 'full'),
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <button
              key={d}
              className={cls}
              disabled={!inside}
              aria-label={`${monthDay(d)}${lvN ? ' 아픈 곳 기록' : ''}${missed ? ' 약 안 적음' : ''}`}
              onClick={() => props.pickDay(d)}
            >
              {Number(d.slice(8))}
              {props.mode === 'all' && inside && lvN > 0 && <i className="dot" />}
              {props.mode === 'med' && inside && missed && dd && (
                <small>
                  {dd.taken}/{dd.total}
                </small>
              )}
            </button>
          )
        })}
      </div>
      <p className="hx-note">
        {props.mode === 'all' ? (
          <>
            <i className="dot" /> 아픈 곳 · 주황 테두리 = 약 안 적은 날
          </>
        ) : props.mode === 'pain' ? (
          '짙을수록 센 날'
        ) : (
          '주황 테두리 = 안 적은 날(먹은 수/먹을 수)'
        )}
      </p>
    </section>
  )
}

const dayShort = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`

function More(props: { n: number; unit: string; onOpen: () => void }) {
  if (props.n <= 0) return null
  return (
    <button className="card hx-more" onClick={props.onOpen}>
      <span>
        나머지 {props.n}
        {props.unit} 더 보기
      </span>
      <span aria-hidden>▾</span>
    </button>
  )
}

export function PeriodView(props: {
  person: string
  tab: Tab
  range: Range
  /** 견줄 앞 기간(지난 진료 뒤는 지난번 진료 사이). 없으면 같은 길이의 바로 앞 기간 */
  prev?: Range | null
  prevName: string
  /** 한눈에 머리 줄에만 쓰는 긴 이름('지난주 같은 요일까지') */
  prevHead?: string
  /** 막대 칸을 그리는 기간(일별 = 그 주 일~토 전부). 아직 안 온 날 칸은 비워 둔다 */
  frame?: Range
  place: string | null
  setPlace: (p: string | null) => void
  pickRange: (r: Range) => void
  pickDay: (d: string) => void
  visit?: () => void
  /** 지난 진료 뒤: 아래 '이 기간으로 진료 한 장 보기' */
  visitButton?: boolean
  /** 전체 탭 '주로 언제' 줄 → 아픈 곳 탭 */
  openPain: () => void
}) {
  const { tab, range } = props
  const today = todayIso()
  const frame = props.frame ?? range
  const unit = unitOf(frame)
  const long = daysIn(range) > 7
  const prevRange = props.prev === undefined ? before(range) : props.prev
  const prevHead = props.prevHead ?? props.prevName
  const allRecs = useRows('symptom_record', { person_id: props.person }, 'local_date desc', 1000)
  const noSymptom = useRows('no_symptom_day', { person_id: props.person }, 'local_date desc', 400)
  const prnMeds = useRows('medication', { person_id: props.person }).filter((m) => m.is_prn)
  const prn = useRows('prn_dose', { person_id: props.person }, 'taken_at desc', 400).filter((x) => {
    const d = todayIso(new Date(String(x.taken_at)))
    return !x.deleted_at && d >= range.from && d <= range.to
  })
  const doses = useDayDoses(props.person, range)
  const place = tab === 'pain' ? props.place : null
  const recs = recsIn(allRecs, range, place)
  const everyRecs = recsIn(allRecs, range)
  const prevRecs = prevRange ? recsIn(allRecs, prevRange, place) : []
  // 앞 기간 기록이 하나도 없으면 비교를 숨김
  const hasPrev =
    !!prevRange &&
    (recsIn(allRecs, prevRange).length > 0 ||
      noSymptom.some((n) => String(n.local_date) >= prevRange.from && String(n.local_date) <= prevRange.to))
  const bks = buckets(frame, unit, today)
  // 앞 기간 칸은 이번 칸을 같은 만큼 앞으로 민 것(끝은 앞 기간에서 잘림 = 같은 날 수끼리 견줌)
  const back = prevRange ? daysIn({ from: prevRange.from, to: range.from }) - 1 : 0
  const prevBks = bks.map((b, i) => {
    if (!prevRange) return b
    if (!props.frame) return buckets(prevRange, unit)[i]
    const to = addDays(b.to, -back)
    return { from: addDays(b.from, -back), to: to > prevRange.to ? prevRange.to : to, label: '' }
  })
  const noted = new Set([
    ...everyRecs.map((r) => String(r.local_date)),
    ...noSymptom.filter((n) => !n.deleted_at).map((n) => String(n.local_date)),
  ])
  const ahead = (i: number) => bks[i].from > range.to
  const cur: (PainCell | null)[] = painCells(recs, bks).map((c, i) =>
    ahead(i) || (unit === 'day' && !noted.has(bks[i].from)) ? null : c,
  )
  const prevCells = hasPrev
    ? bks.map((_, i) => {
        // R-1227-02: 오늘을 아직 안 적었으면 견줌 막대도 없이 '–'만(연한 막대가 오늘 기록처럼 보였음)
        if (ahead(i) || (unit === 'day' && bks[i].from === today && !noted.has(today))) return null
        return painCells(prevRecs, prevBks[i] ? [prevBks[i]] : [])[0] ?? null
      })
    : null
  const miss = doses ? missCells(doses, bks) : null
  const g = glance(recs)
  const pg = glance(prevRecs)
  // D-086: 아이 · 어르신 3단계 기록은 평균 대신 '가장 셀 때'를 말로
  const word3 = recs.some((r) => isWord3(r.severity_word))
  const topWord = (r: Row) => (isWord3(r.severity_word) ? WORD3[String(r.severity_word)] : String(Number(r.severity)))
  const split = daySplit(recs, place ? [] : noSymptom, range)
  const dose = doses ? doseSum(doses, range) : null
  const pick = (i: number) => {
    const b = bks[i]
    if (ahead(i)) return
    if (unit === 'day') props.pickDay(b.from)
    else if (unit === 'week') {
      // 주 막대 → 그 주의 일별
      const from = sunday(b.from)
      props.pickRange({ from, to: addDays(from, 6) > today ? today : addDays(from, 6) })
    } else props.pickRange({ from: b.from, to: b.to })
  }
  // 전체 탭: 이 기간과 앞 기간에 아픈 곳 기록이 하나도 없으면 빈 막대 줄을 그리지 않는다(약 줄만)
  const noPain = tab === 'all' && recs.length === 0 && !hasPrev
  const [sort, setSort] = useState<'sev' | 'date'>('sev')
  const [open, setOpen] = useState(false)
  const [pickPlace, setPickPlace] = useState(false)
  useEffect(() => setOpen(false), [range.from, range.to, tab, place])
  const cut = <T,>(xs: T[]) => (long && !open ? xs.slice(0, 3) : xs)
  const places = placeTable(everyRecs, prevRange ? recsIn(allRecs, prevRange) : [])
  const when = whenOf(recs)
  const topTimes = topWhen(recs)
  const whenMax = Math.max(1, ...when)
  const lv = (n: number) => (n >= 4 ? 4 : n >= 3 ? 3 : n >= 2 ? 2 : n > 0 ? 1 : 0)
  // 전체 탭 목록: 약이 빠졌거나 아팠던 날(최근부터)
  const mixed = [
    ...recs.map((r) => ({
      key: `p${String(r.id)}`,
      date: String(r.local_date),
      // 아픈 기록의 started_at은 UTC(Z), 약 시각은 폰 시각이라 글자가 아니라 때(ms)로 견준다
      at: Date.parse(String(r.started_at ?? '')) || 0,
      pain: true,
      label: `${String(r.place_name)} · ${sev(r)}`,
      right: sayTime(String(r.started_at)),
    })),
    ...(doses ?? []).flatMap((d) =>
      d.missing.map((x) => ({
        key: `m${x.id}`,
        date: d.date,
        at: localToDate(`${d.date}T${x.time.padStart(5, '0')}`).getTime(),
        pain: false,
        label: x.name,
        right: '기록 없음',
      })),
    ),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)
  // 달력에서 ‹ › 로 달을 고르면 아래 목록도 그 달만. 고르기 전에는 기간 전체
  const [month, setMonth] = useState<string | null>(null)
  useEffect(() => setMonth(null), [range.from, range.to])
  const inMonth = (d: string) => !month || d.startsWith(month)
  const monthName = month ? `${Number(month.slice(5))}월` : null
  const mixedShown = mixed.filter((x) => inMonth(x.date))
  const mixedDays = new Set(mixedShown.map((x) => x.date)).size
  const missing = (doses ?? [])
    .flatMap((d) => d.missing.map((x) => ({ ...x, date: d.date })))
    .filter((x) => inMonth(x.date))
    .reverse()
  const prnShown = prn.filter((x) => inMonth(todayIso(new Date(String(x.taken_at)))))
  const sorted = sortRecs(recs, long ? sort : 'date').filter((r) => inMonth(String(r.local_date)))

  return (
    <>
      {tab === 'pain' && long && places.length > 0 && (
        <div className="hx-place">
          <button className={place ? 'on' : ''} data-testid="HX-place" onClick={() => setPickPlace(true)}>
            아픈 곳: {place ?? '모든 곳'} ▾
          </button>
          {place && (
            <button className="all" onClick={() => props.setPlace(null)}>
              모든 곳 보기 ›
            </button>
          )}
        </div>
      )}
      <div className="hx-sec">
        <b>한눈에{place ? ` · ${place}` : ''}</b>
        {long && props.visit && (tab === 'pain' || (tab === 'all' && unit === 'month')) && (
          <button onClick={props.visit}>진료 한 장에 넣기 ›</button>
        )}
      </div>
      {tab === 'all' && (
        <GlanceAll
          note
          dose={dose}
          count={g.count}
          prevCount={hasPrev ? pg.count : null}
          prevName={prevHead}
          split={split}
        >
          {topTimes && (
            <button className="hx-whenline" data-testid="HX-whenline" onClick={props.openPain}>
              <span>주로 언제: {topTimes}</span>
              <span aria-hidden>›</span>
            </button>
          )}
        </GlanceAll>
      )}
      {tab === 'pain' && (
        <section className="card hx-glance" data-testid="HX-glance">
          <div className="hx-heroes one">
            <div>
              <small>아픈 횟수{hasPrev ? ` · ${josa(prevHead, '와')} 비교` : ''}</small>
              <Versus big prev={hasPrev ? `${pg.count}회` : null} cur={`${g.count}회`} />
            </div>
          </div>
          <div className="hx-cells">
            <div>
              <small>아픈 날</small>
              <Versus prev={hasPrev ? String(pg.days) : null} cur={`${g.days}일`} />
            </div>
            <div>
              <small>{long && !word3 ? '세기 평균' : '가장 셀 때'}</small>
              {long && !word3 ? (
                <Versus
                  prev={hasPrev && pg.avg !== null ? sevText(pg.avg) : null}
                  cur={g.count ? sevText(g.avg) : '–'}
                />
              ) : (
                <Versus
                  prev={hasPrev && pg.top ? topWord(pg.top) : null}
                  cur={g.top ? topWord(g.top) : g.count ? '모름' : '–'}
                />
              )}
            </div>
          </div>
          {long && <DayBand {...split} note={!place} />}
        </section>
      )}
      {tab === 'med' && (
        <section className="card hx-glance" data-testid="HX-glance">
          <div className="hx-cells three">
            <div>
              <small>먹었어요</small>
              <b data-testid="HX-dose">{dose ? `${dose.taken}/${dose.total}회` : '세는 중…'}</b>
            </div>
            <div>
              <small>기록 없음</small>
              <b>{dose ? `${dose.missing}회` : '–'}</b>
            </div>
            <div>
              <small>필요할 때 약</small>
              <b>{prn.length}번</b>
            </div>
          </div>
        </section>
      )}
      <div className="hx-sec">
        <b>
          {unit === 'day'
            ? '날마다 · 누르면 그날'
            : unit === 'week'
              ? '주마다 · 누르면 그 주'
              : '달마다 · 누르면 그 달'}
        </b>
      </div>
      {tab !== 'med' && recs.length === 0 && !hasPrev && tab === 'pain' ? (
        <p className="sub">이 기간에 적은 아픈 곳이 없어요</p>
      ) : (
        <FlowChart
          bks={bks}
          cur={tab === 'med' || noPain ? null : cur}
          prev={tab === 'med' || noPain ? null : prevCells}
          miss={tab === 'pain' ? null : (miss ?? bks.map(() => 0))}
          prevName={props.prevName}
          day={unit === 'day'}
          off={(i) => ahead(i)}
          onPick={pick}
        />
      )}
      {tab === 'pain' && recs.length > 0 && (
        <>
          <div className="hx-sec">
            <b>주로 언제</b>
          </div>
          <section className="card hx-when" aria-label="주로 언제">
            {WHEN.map((l, i) => (
              <div key={l}>
                <b className={`lv${when[i] ? lv(Math.ceil((when[i] / whenMax) * 4)) : 0}`}>{when[i] || ''}</b>
                <small>{l}</small>
                <HourRange v={WHEN_HOURS[i]} />
              </div>
            ))}
          </section>
        </>
      )}
      {tab === 'pain' && long && !place && places.length > 0 && (
        <>
          <div className="hx-sec">
            <b>아픈 곳마다 · 누르면 그곳만</b>
          </div>
          <section className="card hx-table" data-testid="HX-places">
            <div className="head">
              <span>아픈 곳</span>
              {hasPrev && <span>{props.prevName}</span>}
              <span>이번</span>
              <span>평균 세기</span>
            </div>
            {places.map((p) => (
              <button key={p.name} onClick={() => props.setPlace(p.name)}>
                <b>{p.name} ›</b>
                {hasPrev && <span>{p.prev}회</span>}
                <b>{p.cur}회</b>
                <span>{sevText(p.avg)}</span>
              </button>
            ))}
          </section>
        </>
      )}
      {long && doses && (
        <>
          <div className="hx-sec">
            <b>날짜로 · 누르면 그날</b>
          </div>
          <MonthCal
            mode={tab}
            range={range}
            recs={recs}
            doses={doses}
            month={month ?? range.to.slice(0, 7)}
            setMonth={setMonth}
            pickDay={props.pickDay}
          />
        </>
      )}
      {tab === 'all' && (
        <>
          <div className="hx-sec">
            <b>
              약이 빠졌거나 아팠던 날{monthName ? ` · ${monthName}` : ''}
              {long ? ` · ${mixedDays}일` : ''}
            </b>
          </div>
          {mixedShown.length === 0 ? (
            <p className="sub">{monthName ? `${monthName}에는` : '이 기간에'} 빠진 약도 아픈 곳 기록도 없어요</p>
          ) : (
            <section className="card hx-list">
              {cut(mixedShown).map((x) => (
                <button key={x.key} onClick={() => props.pickDay(x.date)}>
                  <span className="d">{dayShort(x.date)}</span>
                  <i className={x.pain ? 'pain' : 'none'} />
                  <span className="grow">{x.label}</span>
                  <small>{x.right}</small>
                </button>
              ))}
            </section>
          )}
          <More n={long && !open ? mixedShown.length - 3 : 0} unit="건" onOpen={() => setOpen(true)} />
        </>
      )}
      {tab === 'pain' && recs.length > 0 && (
        <>
          <div className="hx-sec">
            <b>
              {place ? `${place} 기록` : '기록'}
              {monthName ? ` · ${monthName}` : ''} · {sorted.length}건
            </b>
            {long && (
              <span className="hx-toggle" role="group" aria-label="기록 순서">
                <button aria-pressed={sort === 'sev'} onClick={() => setSort('sev')}>
                  센 순
                </button>
                <button aria-pressed={sort === 'date'} onClick={() => setSort('date')}>
                  일자 순
                </button>
              </span>
            )}
          </div>
          <section className="card hx-list" data-testid="HX-recs">
            {cut(sorted).map((r) => (
              <button key={String(r.id)} onClick={() => props.pickDay(String(r.local_date))}>
                <span className="d">{dayShort(String(r.local_date))}</span>
                <i className="pain" />
                <b className="grow">
                  {String(r.place_name)} · <span>{sev(r)}</span>
                </b>
                <small>
                  <span>{sayTime(String(r.started_at))}</span>
                  {r.duration_min ? (
                    <>
                      {' · '}
                      <span>{lastedText(r.duration_min)}</span>
                    </>
                  ) : null}
                </small>
              </button>
            ))}
          </section>
          <More n={long && !open ? sorted.length - 3 : 0} unit="건" onOpen={() => setOpen(true)} />
        </>
      )}
      {tab === 'med' && (
        <>
          <div className="hx-sec">
            <b>
              기록 없는 회차{monthName ? ` · ${monthName}` : ''} · {missing.length}회
            </b>
            {missing.length > 0 && <span className="hint">누르면 채우기</span>}
          </div>
          {missing.length === 0 ? (
            <p className="sub">{doses ? '기록 없는 회차가 없어요' : '세는 중…'}</p>
          ) : (
            <section className="card hx-list" data-testid="HX-missing">
              {cut(missing).map((x) => (
                <button key={x.id} onClick={() => props.pickDay(x.date)}>
                  <span className="d">{dayShort(x.date)}</span>
                  <i className="none" />
                  <span className="grow">
                    {x.name} · {x.time}
                  </span>
                  <small>기록 없음</small>
                </button>
              ))}
            </section>
          )}
          <More n={long && !open ? missing.length - 3 : 0} unit="회" onOpen={() => setOpen(true)} />
          {prnShown.length > 0 && (
            <>
              <div className="hx-sec">
                <b>필요할 때 약</b>
              </div>
              <section className="card hx-list">
                {cut(prnShown).map((x) => (
                  <button key={String(x.id)} onClick={() => props.pickDay(todayIso(new Date(String(x.taken_at))))}>
                    <span className="d">{dayShort(todayIso(new Date(String(x.taken_at))))}</span>
                    <i className="memo" />
                    <span className="grow">
                      {String(prnMeds.find((m) => m.id === x.medication_id)?.name ?? '필요할 때 약')} ·{' '}
                      {sayTime(String(x.taken_at))}
                    </span>
                  </button>
                ))}
              </section>
            </>
          )}
        </>
      )}
      {props.visitButton && props.visit && (
        <button className="btn primary" data-testid="HX-visit" onClick={props.visit}>
          이 기간으로 진료 한 장 보기
        </button>
      )}
      {pickPlace && (
        <Sheet title="어느 곳을 볼까요?" onClose={() => setPickPlace(false)}>
          <button
            className={!place ? 'btn on' : 'btn'}
            onClick={() => {
              props.setPlace(null)
              setPickPlace(false)
            }}
          >
            모든 곳
          </button>
          {places.map((p) => (
            <button
              key={p.name}
              className={p.name === place ? 'btn on' : 'btn'}
              onClick={() => {
                props.setPlace(p.name)
                setPickPlace(false)
              }}
            >
              {p.name} · {p.cur}번
            </button>
          ))}
        </Sheet>
      )}
    </>
  )
}

/** R5 볼 기간 고르기: 시작 날짜 → 끝 날짜 → '이 기간 보기'. 오늘 뒤는 안 눌림, 같은 날 두 번이면 하루 */
export function RangeSheet(props: { initial: Range; onClose: () => void; onPick: (r: Range) => void }) {
  const today = todayIso()
  const [month, setMonth] = useState(props.initial.to.slice(0, 7))
  const [from, setFrom] = useState<string | null>(null)
  const [to, setTo] = useState<string | null>(null)
  const first = `${month}-01`
  const next = addDays(first, 32).slice(0, 7)
  const lead = new Date(`${first}T00:00`).getDay()
  const cells: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let d = first; d.slice(0, 7) === month; d = addDays(d, 1)) cells.push(d)
  const tap = (d: string) => {
    if (!from || to) {
      setFrom(d)
      setTo(null)
    } else if (d < from) {
      setTo(from)
      setFrom(d)
    } else setTo(d)
  }
  const [y, m] = month.split('-').map(Number)
  return (
    <Sheet title="볼 기간 고르기" onClose={props.onClose} screenId="R5">
      <div className="hx-range-ends">
        <span>
          <small>시작</small>
          <b>{from ? monthDay(from) : '날짜를 눌러요'}</b>
        </span>
        <span>
          <small>끝</small>
          <b>{to ? monthDay(to) : from ? '끝 날짜를 눌러요' : '–'}</b>
        </span>
      </div>
      <div className="hx-cal-top">
        <b>
          {y}년 {m}월
        </b>
        <span>
          <button aria-label="이전 달" onClick={() => setMonth(addDays(first, -1).slice(0, 7))}>
            ‹
          </button>
          <button aria-label="다음 달" disabled={next > today.slice(0, 7)} onClick={() => setMonth(next)}>
            ›
          </button>
        </span>
      </div>
      <div className="hx-cal-grid pick">
        {cells.map((d, i) =>
          d ? (
            <button
              key={d}
              disabled={d > today}
              aria-label={monthDay(d)}
              aria-pressed={d === from || d === to}
              className={d === from || d === to ? 'day on' : from && to && d > from && d < to ? 'day mid' : 'day'}
              onClick={() => tap(d)}
            >
              {Number(d.slice(8))}
            </button>
          ) : (
            <span key={`e${i}`} />
          ),
        )}
      </div>
      <button className="btn primary" disabled={!from || !to} onClick={() => from && to && props.onPick({ from, to })}>
        이 기간 보기
      </button>
    </Sheet>
  )
}

export { rangeText }

/**
 * 진료 한 장(X9) 위쪽: 지난 기록과 같은 숫자 · 그림(한눈에 → ① 아픈 곳: 곳마다 줄 · 흐름 그림 · 약 바뀐 날 → 주로 언제). 누르는 곳은 없다.
 * prev = 견줄 기간(지난번 진료 사이, 없으면 같은 길이의 앞 기간). 그 기간에 적은 것이 하나도 없으면 비교를 숨긴다.
 */
export function SheetGlance(props: {
  person: string
  range: Range
  prev: Range | null
  prevName: string
  /** ① 카드 위: 곳마다 한 줄 */
  lines: ReactNode
  /** 그림 위 ▼ 표시할 날(약 바뀐 날)과 그림 아래 줄 */
  marks: string[]
  notes: ReactNode
}) {
  const { range, prev } = props
  const unit = unitOf(range)
  const allRecs = useRows('symptom_record', { person_id: props.person }, 'local_date desc', 1000)
  const noSymptom = useRows('no_symptom_day', { person_id: props.person }, 'local_date desc', 400)
  const doses = useDayDoses(props.person, range)
  const recs = recsIn(allRecs, range)
  const prevRecs = prev ? recsIn(allRecs, prev) : []
  const bks = buckets(range, unit)
  const prevBks = prev ? buckets(prev, unit) : []
  const noted = new Set([
    ...recs.map((r) => String(r.local_date)),
    ...noSymptom.filter((n) => !n.deleted_at).map((n) => String(n.local_date)),
  ])
  const cur: (PainCell | null)[] = painCells(recs, bks).map((c, i) =>
    unit === 'day' && !noted.has(bks[i].from) ? null : c,
  )
  const prevCells = prev
    ? bks.map((_, i) =>
        unit === 'day' && bks[i].from === todayIso() && !noted.has(bks[i].from)
          ? null
          : (painCells(prevRecs, prevBks.slice(i, i + 1))[0] ?? { n: 0, sev: 0 }),
      )
    : null
  const g = glance(recs)
  const pg = glance(prevRecs)
  const word3 = recs.some((r) => isWord3(r.severity_word))
  const topWord = (r: Row) => (isWord3(r.severity_word) ? WORD3[String(r.severity_word)] : String(Number(r.severity)))
  const when = whenOf(recs)
  const whenMax = Math.max(1, ...when)
  const split = daySplit(recs, noSymptom, range)
  return (
    <>
      <GlanceAll
        dose={doses ? doseSum(doses, range) : null}
        count={g.count}
        prevCount={prev ? pg.count : null}
        prevName={props.prevName}
        split={split}
      >
        <div className="hx-cells" data-testid="X9-cells">
          <div>
            <small>아픈 날</small>
            <Versus prev={prev ? String(pg.days) : null} cur={`${g.days}일`} />
          </div>
          <div>
            <small>{word3 ? '가장 셀 때' : '세기 평균(1~5)'}</small>
            {word3 ? (
              <Versus
                prev={prev && pg.top ? topWord(pg.top) : null}
                cur={g.top ? topWord(g.top) : g.count ? '모름' : '–'}
              />
            ) : (
              <Versus prev={prev && pg.avg !== null ? sevText(pg.avg) : null} cur={g.count ? sevText(g.avg) : '–'} />
            )}
          </div>
        </div>
      </GlanceAll>
      <div className="hx-sec">
        <b>① 아픈 곳</b>
      </div>
      <section className="card x9-lines">
        {props.lines}
        <p className="x9-days">
          아픈 곳 없었어요 {split.none}일 · 안 적은 날 {split.blank}일
        </p>
        <FlowChart
          inside
          bks={bks}
          cur={cur}
          prev={prevCells}
          miss={doses ? missCells(doses, bks) : bks.map(() => 0)}
          prevName={props.prevName}
          day={unit === 'day'}
          marks={props.marks}
        />
        {props.notes}
      </section>
      {recs.length > 0 && (
        <>
          <div className="hx-sec">
            <b>주로 언제(아픈 것이 시작된 때 · 횟수)</b>
          </div>
          <section className="card hx-when" aria-label="주로 언제">
            {WHEN.map((l, i) => (
              <div key={l}>
                <b className={`lv${when[i] ? Math.max(1, Math.ceil((when[i] / whenMax) * 4)) : 0}`}>{when[i] || ''}</b>
                <small>{l}</small>
                <HourRange v={WHEN_HOURS[i]} />
              </div>
            ))}
          </section>
        </>
      )}
    </>
  )
}
