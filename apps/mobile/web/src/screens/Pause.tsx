import { useState } from 'react'
import { useApp, useRows } from '../app/context'
import { addDays, monthDay } from '../app/time'
import { newId, todayIso } from '../data/store'
import { Sheet } from '../ui/kit'

/** 쉬는 이유 칩(B5 M10 '왜'). 직접 적기도 됨. reason은 E 열(서버에서 암호화) */
const REASONS = ['여행', '입원', '의사가 쉬라고 했어요', '약이 떨어졌어요']
const LENGTHS: [string, number][] = [
  ['오늘만', 0],
  ['3일', 2],
  ['1주', 6],
  ['2주', 13],
]

/** 지금 쉬는 중이거나 앞으로 쉴 줄(끝난 것 빼고) */
export function useActivePauses(person: string | null) {
  const rows = useRows('med_pause', person ? { person_id: person } : null)
  const today = todayIso()
  return rows.filter((r) => !r.deleted_at && String(r.ends_date) >= today)
}

/** M10 알림 쉬기: 어떤 약 · 왜 · 언제까지 → 쉬기 시작. 쉬는 동안 그 약은 회차·알림·'기록 없음' 알림이 없다 */
export function PauseSheet(props: { person: string; onClose: () => void }) {
  const app = useApp()
  const bundles = useRows('med_bundle', { person_id: props.person }).filter((b) => b.status === 'active')
  const [bundle, setBundle] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [days, setDays] = useState<number | null>(null)
  const today = todayIso()
  async function start() {
    if (days === null) return
    await app.store.write('med_pause', {
      id: newId(),
      person_id: props.person,
      bundle_id: bundle,
      starts_date: today,
      ends_date: addDays(today, days),
      reason: reason.trim() || null,
    })
    app.bump()
    props.onClose()
  }
  return (
    <Sheet title="알림 쉬기" onClose={props.onClose}>
      <p className="section">어떤 약</p>
      <div className="chips">
        <button
          className={bundle === null ? 'chip on' : 'chip'}
          aria-pressed={bundle === null}
          onClick={() => setBundle(null)}
        >
          모든 약
        </button>
        {bundles.map((b) => (
          <button
            key={b.id}
            className={bundle === b.id ? 'chip on' : 'chip'}
            aria-pressed={bundle === b.id}
            onClick={() => setBundle(String(b.id))}
          >
            {String(b.name)}
          </button>
        ))}
      </div>
      <p className="section">왜</p>
      <div className="chips">
        {REASONS.map((r) => (
          <button
            key={r}
            className={reason === r ? 'chip on' : 'chip'}
            aria-pressed={reason === r}
            onClick={() => setReason(r)}
          >
            {r}
          </button>
        ))}
      </div>
      <input
        className="field"
        aria-label="직접 적기"
        placeholder="직접 적기"
        maxLength={100}
        value={REASONS.includes(reason) ? '' : reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <p className="section">언제까지</p>
      <div className="chips">
        {LENGTHS.map(([label, n]) => (
          <button
            key={label}
            className={days === n ? 'chip on' : 'chip'}
            aria-pressed={days === n}
            onClick={() => setDays(n)}
          >
            {label}
          </button>
        ))}
      </div>
      {days !== null && (
        <p className="sub">{monthDay(addDays(today, days))}까지 알림이 오지 않아요. 기록은 그대로 적을 수 있어요</p>
      )}
      <button className="btn primary" disabled={days === null} onClick={start}>
        쉬기 시작
      </button>
      <button className="btn text" onClick={props.onClose}>
        취소
      </button>
      <p className="sub">쉰 기간과 이유는 진료 한 장에 남아요</p>
    </Sheet>
  )
}

/** 내 약 위 한 줄: 쉬는 중 · 그만 쉬기 */
export function PauseBand(props: { person: string | null }) {
  const app = useApp()
  const bundles = useRows('med_bundle', props.person ? { person_id: props.person } : null)
  const pauses = useActivePauses(props.person)
  const today = todayIso()
  if (pauses.length === 0) return null
  return (
    <>
      {pauses.map((p) => {
        const name = p.bundle_id ? String(bundles.find((b) => b.id === p.bundle_id)?.name ?? '약') : '모든 약'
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
                // 오늘 시작한 쉬기는 지우고, 지난날부터 쉰 것은 어제로 끝냄(쉰 기록은 진료 한 장에 남음)
                if (String(p.starts_date) >= today) await app.store.write('med_pause', { id: p.id }, { delete: true })
                else await app.store.write('med_pause', { id: p.id, ends_date: addDays(today, -1) })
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
