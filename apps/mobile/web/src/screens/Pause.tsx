import { shortDay, writeLine } from '../data/recordLines'
import { useState } from 'react'
import { useApp, useRows } from '../app/context'
import type { Row } from '../bridge/core'
import { addDays, monthDay } from '../app/time'
import { newId, todayIso } from '../data/store'
import { Sheet } from '../ui/kit'

/** 쉬는 이유 칩(B5 M10 '왜'). 직접 적기도 됨. reason은 E 열(서버에서 암호화) */
const REASONS = ['검사 전 금식', '의료진이 멈추라고 함', '외출·여행'] // 와이어프레임 B4 v4.5 M10
const LENGTHS: [string, number][] = [['내일 아침까지', 0]]

/** 지금 쉬는 중이거나 앞으로 쉴 줄(끝난 것 빼고) */
export function useActivePauses(person: string | null) {
  const rows = useRows('med_pause', person ? { person_id: person } : null)
  const today = todayIso()
  return rows.filter((r) => !r.deleted_at && String(r.ends_date) >= today)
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
  const [bundle, setBundle] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [days, setDays] = useState<number | null>(0)
  const [own, setOwn] = useState(false)
  const [pick, setPick] = useState(false)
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
    // 명세 v4.28 #8: 'A약 12/20부터 쉬어요'
    await writeLine(app.store, {
      person: props.person,
      me: app.me,
      kind: 'med_pause',
      vals: { what: bundle ? (labels.get(bundle) ?? '약') : '모든 약', after: shortDay(today) },
    })
    app.bump()
    props.onClose()
  }
  return (
    <Sheet title="알림을 잠깐 쉬어요" onClose={props.onClose} screenId="M10" className="pause-sheet">
      <p className="label">어떤 약</p>
      <div className="chips fill">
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
      {days !== null && (
        <p className="sub">{monthDay(addDays(today, days))}까지 알림이 오지 않아요. 기록은 그대로 적을 수 있어요</p>
      )}
      <div className="btn-row">
        <button className="btn l" onClick={props.onClose}>
          취소
        </button>
        <button className="btn l primary" disabled={days === null} onClick={start}>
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
