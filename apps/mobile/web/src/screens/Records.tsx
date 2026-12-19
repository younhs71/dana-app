import { useEffect, useState } from 'react'
import { useApp, useRows } from '../app/context'
import { addDays, monthDay, notYet } from '../app/time'
import { now as nowMs } from '../app/clock'
import type { Row } from '../bridge/core'
import { todayIso } from '../data/store'
import { isWord3, topText } from '../data/visitSheet'
import { Chips, Sheet } from '../ui/kit'

/**
 * R2 지난 기록 · 추이 (B5-4): 기간 7·30·90일·진료 사이 / 아픈 곳별 횟수·평균 세기·주로 언제 / 약 기록 'N/M번'.
 * 넣지 않음: 원인·연관 문구, 좋아짐·나빠짐 색, 연속 일수. 숫자는 나란히, 판단하지 않는다.
 */
export function Trend(props: { person: string; visit?: () => void; onDay?: () => void }) {
  const app = useApp()
  const today = todayIso()
  const visits = useRows('visit', { person_id: props.person }, 'starts_at desc', 20)
  const lastVisit = visits.map((v) => todayIso(new Date(String(v.starts_at)))).find((d) => d < today)
  const [span, setSpan] = useState<number>(30)
  const from = span === 0 && lastVisit ? addDays(lastVisit, 1) : addDays(today, -(span || 30) + 1)
  const recs = useRows('symptom_record', { person_id: props.person }, 'local_date desc', 1000).filter(
    (r) => String(r.local_date) >= from,
  )
  // D-084: 아픈 곳을 적은 날은 '없었던 날'로 세지 않음
  const recDates = new Set(recs.map((r) => String(r.local_date)))
  const noneDays = new Set(
    useRows('no_symptom_day', { person_id: props.person }, 'local_date desc', 400)
      .filter((r) => String(r.local_date) >= from && !recDates.has(String(r.local_date)))
      .map((r) => String(r.local_date)),
  ).size
  const [dose, setDose] = useState<{ taken: number; total: number; later: number } | null>(null)
  useEffect(() => {
    let live = true
    setDose(null)
    ;(async () => {
      let taken = 0
      let total = 0
      let later = 0
      const at = nowMs()
      for (let d = from; d <= today; d = addDays(d, 1)) {
        const all = await app.store.doses(d, props.person)
        // D-034: 아직 오지 않은 회차는 분모에서 빼고 '오늘 남음'으로
        const ds = all.filter((x) => !notYet(x, at))
        later += all.length - ds.length
        total += ds.length
        taken += ds.filter((x) => x.status === 'taken').length
      }
      if (live) setDose({ taken, total, later })
    })()
    return () => {
      live = false
    }
  }, [app.store, props.person, from, today, app.tick])

  const byPlace = new Map<string, Row[]>()
  for (const r of recs) byPlace.set(String(r.place_name), [...(byPlace.get(String(r.place_name)) ?? []), r])
  const places = [...byPlace].sort((a, b) => b[1].length - a[1].length)
  const days = Math.round((Date.parse(today) - Date.parse(from)) / 86_400_000) + 1
  const recDays = new Set(recs.map((r) => String(r.local_date))).size
  const [picked, setPicked] = useState<string | null>(null)
  const [pickOpen, setPickOpen] = useState(false)
  const place = places.find(([n]) => n === picked) ?? places[0]
  const rs = place ? place[1] : []
  const weeks: { start: string; n: number; avg: number }[] = []
  for (let d = from; d <= today; d = addDays(d, 7)) {
    const end = addDays(d, 6)
    const inWeek = rs.filter((r) => String(r.local_date) >= d && String(r.local_date) <= end)
    const known = inWeek.filter((r) => r.severity !== null && r.severity !== undefined)
    weeks.push({
      start: d,
      n: inWeek.length,
      avg: known.length ? known.reduce((t, r) => t + Number(r.severity), 0) / known.length : 0,
    })
  }
  const weekMax = Math.max(1, ...weeks.map((w) => w.n))
  const known = rs.filter((r) => r.severity !== null && r.severity !== undefined)
  const avg = known.length ? known.reduce((t, r) => t + Number(r.severity), 0) / known.length : 0
  const top = rs.length ? rs.reduce((a, r) => (Number(r.severity) > Number(a.severity) ? r : a), rs[0]) : null
  // 주로 언제 5칸: 아침 5~11 · 점심 11~14 · 오후 14~18 · 저녁 18~22 · 밤
  const when = [0, 0, 0, 0, 0]
  for (const r of rs) {
    const h = new Date(String(r.started_at)).getHours()
    when[h >= 5 && h < 11 ? 0 : h >= 11 && h < 14 ? 1 : h >= 14 && h < 18 ? 2 : h >= 18 && h < 22 ? 3 : 4]++
  }
  const whenMax = Math.max(...when, 1)
  // 달 달력: 그날 적은 가장 센 세기(짙을수록 셈) · 빈칸은 기록 없음
  const month = today.slice(0, 7)
  const monthFirst = `${month}-01`
  const lead = new Date(`${monthFirst}T00:00`).getDay()
  const monthCells: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let d = monthFirst; d.slice(0, 7) === month; d = addDays(d, 1)) monthCells.push(d)
  const allRecs = useRows('symptom_record', { person_id: props.person }, 'local_date desc', 1000)
  const level = (d: string) => {
    const day = allRecs.filter((r) => String(r.local_date) === d)
    if (!day.length) return 0
    const n = Math.max(...day.map((r) => (r.severity === null || r.severity === undefined ? 2 : Number(r.severity))))
    return n <= 1 ? 1 : n <= 2 ? 2 : n <= 3 ? 3 : 4
  }
  const lv = (n: number) => (n >= 4 ? 4 : n >= 3 ? 3 : n >= 2 ? 2 : n > 0 ? 1 : 0)
  const unwritten = Math.max(0, days - recDays - noneDays)

  return (
    <>
      <Chips
        options={[
          { value: 7, label: '7일' },
          { value: 30, label: '30일' },
          { value: 90, label: '90일' },
          // D-B6-02: 와이어프레임 R2대로 늘 보임. 진료 기록이 아직 없으면 30일로 센다(아래 안내)
          { value: 0, label: '진료 사이' },
        ]}
        value={span}
        onChange={setSpan}
      />
      {span === 0 && !lastVisit && <p className="field-hint">아직 지난 진료가 없어 30일로 보여 드려요</p>}
      <section className="card r2-card">
        <div className="r2-title">
          <span>
            <b>아픈 곳</b>
            {place ? ` · ${place[0]} · 주별 횟수와 세기` : ''}
          </span>
          {places.length > 0 && (
            <button data-testid="R2-other" onClick={() => setPickOpen(true)}>
              다른 곳 ▾ ›
            </button>
          )}
        </div>
        {!place && <p className="sub">이 기간에 적은 아픈 곳이 없어요</p>}
        {place && (
          <>
            <div className="r2-bars" aria-label="주별 아픈 곳 횟수와 세기">
              {weeks.map((w) => (
                <div key={w.start} className="bar">
                  <i
                    className={`lv${w.n ? lv(Math.round(w.avg) || 2) : 0}`}
                    style={{ height: `${(w.n / weekMax) * 100}%` }}
                  />
                  <small>{w.start.slice(5).replace('-', '/').replace(/\/0/, '/').replace(/^0/, '')}</small>
                </div>
              ))}
            </div>
            <p className="r2-sum">
              {span || days}일 {rs.length}회
              {top && known.length
                ? known.some((r) => isWord3(r.severity_word))
                  ? ` · 가장 셀 때 ${topText({ top: Number(top.severity), topWord: String(top.severity_word ?? '') })} · ${monthDay(String(top.local_date))}`
                  : ` · 세기 평균 ${avg.toFixed(1)}/5 · 가장 셌던 날 ${monthDay(String(top.local_date))} (${Number(top.severity)}/5)`
                : ' · 세기 모름'}
            </p>
          </>
        )}
      </section>
      {place && (
        <section className="card r2-card">
          <div className="r2-title">
            <span>
              <b>아픈 곳</b> · 주로 언제
            </span>
          </div>
          <div className="r2-when" aria-label="주로 언제">
            {['아침', '점심', '오후', '저녁', '밤'].map((l, i) => (
              <div key={l} className={`lv${when[i] ? lv(Math.ceil((when[i] / whenMax) * 4)) : 0}`}>
                <small>{l}</small>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="card r2-card">
        <div className="r2-title">
          <span>{Number(month.slice(5))}월 · 아픈 곳 달력</span>
          {props.visit && <button onClick={props.visit}>진료 한 장에 넣기 ›</button>}
        </div>
        <div className="r2-cal" aria-label="아픈 곳 달력">
          {monthCells.map((d, i) =>
            d ? <i key={d} className={`lv${level(d)}`} /> : <i key={`e${i}`} className="gap" />,
          )}
        </div>
        <p className="field-hint">
          짙을수록 그날 적은 세기가 높음 · 아픈 곳 없었어요 {noneDays}일 · 안 적은 날 {unwritten}일
        </p>
      </section>
      <button className="card row r2-dose" data-testid="R2-dose" onClick={props.onDay}>
        {dose ? (
          <span>
            약 기록{' '}
            <b>
              {dose.taken}/{dose.total}회
            </b>{' '}
            · {span || days}일
          </span>
        ) : (
          <span className="sub">세는 중…</span>
        )}
        <span aria-hidden>›</span>
      </button>
      {dose && dose.later > 0 && <p className="field-hint">오늘 남음 {dose.later}번(아직 시각 전이라 세지 않아요)</p>}
      {pickOpen && (
        <Sheet title="어느 곳을 볼까요?" onClose={() => setPickOpen(false)}>
          {places.map(([n, r]) => (
            <button
              key={n}
              className={n === place?.[0] ? 'btn on' : 'btn'}
              onClick={() => {
                setPicked(n)
                setPickOpen(false)
              }}
            >
              {n} · {r.length}번
            </button>
          ))}
        </Sheet>
      )}
    </>
  )
}

/** H5 달력: 점은 기록이 '있었는지'만(검: 약, 주황: 아픈 곳). 좋은 날·나쁜 날 색 없음. 날짜 → 그날 */
export function Calendar(props: { person: string; pick: (date: string) => void }) {
  const today = todayIso()
  const [month, setMonth] = useState(today.slice(0, 7))
  const first = `${month}-01`
  const nextMonth = addDays(first, 32).slice(0, 7)
  const recs = useRows('symptom_record', { person_id: props.person }, 'local_date desc', 1000)
  const occ = useRows('dose_occurrence', { person_id: props.person }, 'local_date desc', 2000)
  const painN = new Map<string, number>()
  for (const r of recs) painN.set(String(r.local_date), (painN.get(String(r.local_date)) ?? 0) + 1)
  const pain = new Set(painN.keys())
  const med = new Set(occ.filter((o) => o.status === 'taken').map((o) => String(o.local_date)))
  const lead = new Date(`${first}T00:00`).getDay()
  const cells: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let d = first; d.slice(0, 7) === month; d = addDays(d, 1)) cells.push(d)
  const [y, m] = month.split('-').map(Number)
  return (
    <>
      <div className="row">
        <button className="btn small" aria-label="이전 달" onClick={() => setMonth(addDays(first, -1).slice(0, 7))}>
          ‹
        </button>
        <strong className="grow" style={{ textAlign: 'center' }}>
          {y}년 {m}월
        </strong>
        <button
          className="btn small"
          aria-label="다음 달"
          disabled={nextMonth > today.slice(0, 7)}
          onClick={() => setMonth(nextMonth)}
        >
          ›
        </button>
      </div>
      <div className="cal">
        {'일월화수목금토'.split('').map((w) => (
          <small key={w} className="sub">
            {w}
          </small>
        ))}
        {cells.map((d, i) =>
          d ? (
            <button
              key={d}
              className={d === today ? 'cal-day today' : 'cal-day'}
              disabled={d > today}
              onClick={() => props.pick(d)}
              aria-label={`${monthDay(d)}${med.has(d) ? ' 약 기록' : ''}${pain.has(d) ? ` 아픈 곳 기록 ${painN.get(d)}번` : ''}`}
            >
              {Number(d.slice(8))}
              <span className="dots" aria-hidden>
                {med.has(d) && <i className="dot med" />}
                {pain.has(d) && <i className={`dot pain n${Math.min(3, painN.get(d) ?? 1)}`} />}
              </span>
            </button>
          ) : (
            <span key={`e${i}`} />
          ),
        )}
      </div>
      <p className="sub">
        <i className="dot med" /> 약 기록이 있는 날 · <i className="dot pain" /> 아픈 곳 기록이 있는 날(여러 번이면
        진하게)
      </p>
    </>
  )
}
