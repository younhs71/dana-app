import { useEffect, useState } from 'react'
import { useApp, useRows } from '../app/context'
import { addDays, monthDay, notYet } from '../app/time'
import { now as nowMs } from '../app/clock'
import type { Row } from '../bridge/core'
import { todayIso } from '../data/store'
import { isWord3, topText } from '../data/visitSheet'
import { Chips } from '../ui/kit'

/**
 * R2 지난 기록 · 추이 (B5-4): 기간 7·30·90일·진료 사이 / 아픈 곳별 횟수·평균 세기·주로 언제 / 약 기록 'N/M번'.
 * 넣지 않음: 원인·연관 문구, 좋아짐·나빠짐 색, 연속 일수. 숫자는 나란히, 판단하지 않는다.
 */
export function Trend(props: { person: string }) {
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
  const weeks: { start: string; n: number }[] = []
  for (let d = from; d <= today; d = addDays(d, 7)) {
    const end = addDays(d, 6)
    weeks.push({ start: d, n: recs.filter((r) => String(r.local_date) >= d && String(r.local_date) <= end).length })
  }
  const weekMax = Math.max(1, ...weeks.map((w) => w.n))

  return (
    <>
      <Chips
        options={[
          { value: 7, label: '7일' },
          { value: 30, label: '30일' },
          { value: 90, label: '90일' },
          ...(lastVisit ? [{ value: 0, label: '진료 사이' }] : []),
        ]}
        value={span}
        onChange={setSpan}
      />
      <p className="sub">
        {monthDay(from)} ~ {monthDay(today)} · {days}일
      </p>
      <p className="section">아픈 곳</p>
      {places.length === 0 && <p className="sub">이 기간에 적은 아픈 곳이 없어요</p>}
      {recs.length > 0 && days > 7 && (
        // R2 주별 횟수(B5-4): 숫자만 나란히, 좋아짐·나빠짐 색 없음
        <div className="card">
          <strong>주별 횟수</strong>
          <div className="bars" aria-label="주별 아픈 곳 횟수">
            {weeks.map((w) => (
              <div key={w.start} className="bar">
                <i style={{ height: `${(w.n / weekMax) * 100}%` }} />
                <small>
                  {monthDay(w.start)} {w.n}
                </small>
              </div>
            ))}
          </div>
        </div>
      )}
      {places.map(([name, rs]) => {
        // 세기 모름(중요 증상 · null)은 평균에서 뺌
        const known = rs.filter((r) => r.severity !== null && r.severity !== undefined)
        const avg = known.length ? known.reduce((s, r) => s + Number(r.severity), 0) / known.length : 0
        const top = rs.reduce((a, r) => (Number(r.severity) > Number(a.severity) ? r : a), rs[0])
        const when = [0, 0, 0, 0]
        for (const r of rs) {
          const h = new Date(String(r.started_at)).getHours()
          when[h >= 5 && h < 11 ? 0 : h >= 11 && h < 17 ? 1 : h >= 17 && h < 22 ? 2 : 3]++
        }
        const max = Math.max(...when, 1)
        return (
          <div key={name} className="card">
            <div className="row">
              <strong className="grow">{name}</strong>
              <span>{rs.length}번</span>
            </div>
            <p className="sub">
              {!known.length
                ? '세기 모름'
                : known.some((r) => isWord3(r.severity_word))
                  ? // D-086: 아이 · 어르신 3단계는 말로(평균은 숫자라 뺌) — 한 장 topText와 같은 기준
                    `가장 셀 때 ${topText({ top: Number(top.severity), topWord: String(top.severity_word ?? '') })} · ${monthDay(String(top.local_date))}`
                  : `세기 평균 ${avg.toFixed(1)}/5 · 가장 셌던 날 ${monthDay(String(top.local_date))} (${Number(top.severity)}/5)`}
            </p>
            <div className="bars" aria-label="주로 언제">
              {['아침', '낮', '저녁', '밤'].map((l, i) => (
                <div key={l} className="bar">
                  <i style={{ height: `${(when[i] / max) * 100}%` }} />
                  <small>
                    {l} {when[i]}
                  </small>
                </div>
              ))}
            </div>
          </div>
        )
      })}
      <p className="sub">
        아픈 곳 없었어요 {noneDays}일 · 아픈 곳을 적은 날 {recDays}일
      </p>
      <p className="section">약</p>
      <div className="card">
        {dose ? (
          <strong>
            약 기록 {dose.taken}/{dose.total}번
          </strong>
        ) : (
          <span className="sub">세는 중…</span>
        )}
        {dose && dose.later > 0 && <span className="sub">오늘 남음 {dose.later}번(아직 시각 전이라 세지 않아요)</span>}
        <span className="sub">기록이 없는 회차는 세지 않고 빈칸으로 둬요</span>
      </div>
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
