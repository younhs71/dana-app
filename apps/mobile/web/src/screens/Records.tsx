import { useState } from 'react'
import { useRows } from '../app/context'
import { addDays, monthDay } from '../app/time'
import { todayIso } from '../data/store'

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
