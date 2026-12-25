import { useEffect, useState } from 'react'
import { getEvent, type EventView } from '../api/a1'
import { circled, hm } from '../data/format'
import { Link } from '../shell/Link'

const STATE_WORD = { ok: '확인됨', break: '끊김', unknown: '미확인' } as const

/** ADM-F1-2 실행 이력: 사건 한 건 따라가기(관리자 와이어프레임 v4.2 ①-2) */
export function EventTrace({
  id,
  from,
  go,
}: {
  id: string
  from: 'status' | 'household' | 'history'
  go: (to: string) => void
}) {
  const [ev, setEv] = useState<EventView | null>(null)
  const [state, setState] = useState<'loading' | 'error' | 'ok'>('loading')

  useEffect(() => {
    let live = true
    getEvent(id, from)
      .then((v) => {
        if (!live) return
        setEv(v)
        setState('ok')
      })
      .catch(() => live && setState('error'))
    return () => {
      live = false
    }
  }, [id, from])

  if (state !== 'ok' || !ev)
    return (
      <>
        <header className="a-head">
          <div className="a-head-text">
            <h1 className="a-h1">실행 이력</h1>
          </div>
        </header>
        {state === 'error' && (
          <div className="a-card a-deny" role="alert">
            <span className="a-deny-title">사건을 찾지 못했어요</span>
            <span className="a-sub">사건 ID를 확인해 주세요.</span>
          </div>
        )}
      </>
    )

  const actTo = ev.device_id ? `/audit/devices/${ev.device_id}?event=${encodeURIComponent(ev.event_id)}` : null
  return (
    <>
      <header className="a-head-col">
        {ev.household && (
          <Link className="a-back" to="/history" go={go}>
            ‹ 실행 이력 · 가구 {ev.household}
          </Link>
        )}
        <div className="a-title-row">
          <h1 className="a-h1">사건 {ev.alias_word ?? ev.alias}</h1>
          <span className="a-sub">
            {[
              `${ev.date} ${ev.slot_word ? `${ev.slot_word} 약 회차` : (ev.kind_word ?? '')}`,
              ev.person ? `환자 ${ev.person}` : '',
              ev.scenario ? `시나리오 ${ev.scenario_word ?? ev.scenario}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
        <div className="a-chips">
          <span className="a-chip is-ok">확인됨 {ev.counts.ok}</span>
          <span className="a-chip is-bad">끊김 {ev.counts.break}</span>
          <span className="a-chip is-mute">미확인 {ev.counts.unknown} (폰 단계, 지금 수집 안 함)</span>
        </div>
      </header>
      <div className="a-split">
        <section className="a-steps" aria-label="단계">
          {ev.steps.map((s, i) => (
            <div className="a-step" key={i}>
              <span className="a-step-time">{s.at ? hm(s.at) : '—'}</span>
              <span aria-hidden="true" className={`a-dot is-${s.state}`} />
              <div className="a-step-text">
                <span className="a-step-title">
                  {circled(i + 1)} {s.title}
                  {s.note ? `(${s.note})` : ''}
                </span>
                <span className="a-step-sub">{s.sub}</span>
              </div>
              <span className={`a-badge is-${s.state}`}>{STATE_WORD[s.state]}</span>
            </div>
          ))}
        </section>
        <aside className="a-aside">
          <section className="a-card a-card-8">
            <h2 className="a-h2-sm">판단</h2>
            <p className="a-p">{ev.judgement}</p>
            {ev.causes.length > 0 && (
              <>
                <h3 className="a-h3">원인 후보</h3>
                <ol className="a-ol">
                  {ev.causes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ol>
              </>
            )}
          </section>
          <section className="a-card a-card-8">
            <h2 className="a-h2-sm">이어진 것</h2>
            <span className="a-p">
              가족 제보 <span className="a-mute-text">(파일럿 전에는 문의번호로)</span>
            </span>
            {actTo && (
              <Link className="a-btn-primary a-btn-block" to={actTo} go={go}>
                조치하기 ›
              </Link>
            )}
          </section>
        </aside>
      </div>
    </>
  )
}
