import { useEffect, useState } from 'react'
import { getEvent, type EventView } from '../api/a1'
import { AdminApiError } from '../api/client'
import { getHouseholds, retestSc10, type Retest, type TestHousehold } from '../api/studio'
import { Link } from '../shell/Link'
import { Reason } from '../shell/Reason'

const POLL_MS = 5000
const POLL_MAX = 60 // 5분

/**
 * ADM-F1-4 시나리오 SC10 양쪽 화면 재시험(관리자 와이어프레임 v4.2 ①-4): 시험 가구의 오늘 남은 약 회차에 환자 폰 열린 물음을
 * 열고, 보호자 폰(에뮬레이터)에서 그 약을 '대신 적기' 하면 서버가 조용히 닫고 SC10 한 줄을 남기는지 사건 단계로 본다.
 * 서버 단계는 자동 확인, 폰 알람 취소는 에뮬레이터 로그(폰 단계 수집은 P1)로 사람이 본다.
 */
export function ScenarioTest({ go }: { go: (to: string) => void }) {
  const [houses, setHouses] = useState<TestHousehold[]>([])
  const [label, setLabel] = useState('')
  const [reason, setReason] = useState('')
  const [run, setRun] = useState<Retest | null>(null)
  const [ev, setEv] = useState<EventView | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getHouseholds()
      .then((r) => {
        setHouses(r.items)
        setLabel(r.items[0]?.label ?? '')
      })
      .catch(() => setHouses([]))
  }, [])

  // 물음을 연 뒤 5초마다 사건 단계를 다시 읽는다(닫힘 · 받아 감이 보이면 멈춤, 최대 5분)
  useEffect(() => {
    if (!run) return
    let n = 0
    let live = true
    const tick = () =>
      getEvent(run.event_id, 'history')
        .then((v) => {
          if (!live) return
          setEv(v)
          const done = v.steps.some((s) => s.title.includes('조용히 닫음')) && pulledAfterClose(v)
          if (!done && ++n < POLL_MAX) timer = window.setTimeout(tick, POLL_MS)
        })
        .catch(() => live && ++n < POLL_MAX && (timer = window.setTimeout(tick, POLL_MS)))
    let timer = window.setTimeout(tick, 0)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [run])

  const start = () => {
    setBusy(true)
    setErr('')
    setEv(null)
    retestSc10(label, reason)
      .then(setRun)
      .catch((e: unknown) => setErr(e instanceof AdminApiError ? e.info.message : '물음을 열지 못했어요'))
      .finally(() => setBusy(false))
  }

  const steps = ev?.steps ?? []
  const has = (t: string) => steps.find((s) => s.title.includes(t))
  const saved = has('보호자 대신 적기 저장')
  const closed = has('조용히 닫음')
  const pulled = closed && pulledAfterClose(ev)
  const stage = !run ? 0 : saved ? (pulled ? 3 : 2) : 1
  return (
    <>
      <header className="a-head">
        <div className="a-head-text">
          <Link className="a-back" to="/history" go={go}>
            ‹ 실행 이력
          </Link>
          <div className="a-title-row">
            <h1 className="a-h1">가족이 대신 적어서 닫힘(SC10)</h1>
            <span className="a-chip">검증 중</span>
          </div>
          <span className="a-sub">
            계산 위치 서버(기록 저장 뒤 바로 · after_write) · 문구 판 b5-1.0 · 조용한 시간 예외 아님
          </span>
        </div>
        <span className="s-later">초안 만들기 · 파일럿 전</span>
      </header>
      <div className="a-split">
        <section className="a-panel a-side">
          <h2 className="a-h2-sm">한눈에</h2>
          <ol className="a-ol">
            <li>
              <strong>사건</strong> 보호자가 열린 약 물음에 대신 적음
            </li>
            <li>
              <strong>누구에게</strong> 환자 폰(본인 · 아이)
            </li>
            <li>
              <strong>언제</strong> 기록 저장 즉시, 알림음 없음
            </li>
            <li>
              <strong>물음 · 버튼</strong> 없음 · 한 줄 &quot;가족이 대신 적어서 닫혔어요&quot;
            </li>
            <li>
              <strong>응답 → 기록</strong> 보호자가 대신 적은 복용 기록(dose_occurrence · guardian)
            </li>
            <li>
              <strong>상대 폰 변화</strong> 열린 물음 조용히 닫힘(closed_silent), 예약 알람 취소, 다시 묻기 없음
            </li>
            <li>
              <strong>끝남</strong> 환자 폰이 받아 가면 끝
            </li>
          </ol>
          <span className="a-note">
            공통 규칙: 동시 응답이면 먼저 온 기록 유지 · 같은 일은 한 번만(last_key) · 하루 3개에 세지 않음
          </span>
          <span className="a-note">바꾸려면: 문구는 데이터 · 닫는 규칙은 서버 배포 · 알람 취소는 APK</span>
        </section>
        <section className="a-panel a-col">
          <div className="a-panel-head">
            <h2 className="a-h2-sm">
              양쪽 화면 시험 · {label ? `시험 가구 ${label}` : '시험 가구 없음'} (에뮬레이터 2대)
            </h2>
          </div>
          <div className="s-seg" aria-label="단계">
            {['1 물음 열림', '2 보호자 대신 적기', '3 환자 폰 받아 감'].map((t, i) => (
              <span key={t} className={`s-seg-item${stage === i + 1 ? ' is-on' : ''}`}>
                {t}
              </span>
            ))}
          </div>
          {!run && (
            <div className="a-reason">
              <label className="a-field a-field-row">
                시험 가구
                <select className="a-select" value={label} onChange={(e) => setLabel(e.target.value)}>
                  {houses.map((h) => (
                    <option key={h.label} value={h.label}>
                      {h.label} · {h.household}
                    </option>
                  ))}
                  {!houses.length && <option value="">없음 — 시뮬레이터에서 지정</option>}
                </select>
              </label>
              <Reason
                value={reason}
                set={setReason}
                row
                chips={['대신 적어서 닫힘(SC10) 양쪽 화면 재시험', '결함 재시험']}
              />
              <button className="a-btn-primary a-cta" disabled={!label || !reason.trim() || busy} onClick={start}>
                1 환자 폰에 시험 물음 열기
              </button>
              {err && <p className="a-error">{err}</p>}
            </div>
          )}
          <div className="s-phones">
            <div className="s-phone is-patient">
              <span className="s-phone-head">환자 폰 (아이 · K2)</span>
              {run && (
                <span className={`s-bubble${closed ? ' is-closed' : ''}`}>
                  <strong>
                    {run.slot_word} 약{closed ? ' · 가족이 대신 적어서 닫혔어요' : ' 먹었어요? (시험)'}
                  </strong>
                  <br />
                  {run.planned} 물음 · 소리 없음
                </span>
              )}
              {pulled && <span className="s-ok-line">받아 감 · 예약 알람 취소는 에뮬레이터 로그로</span>}
            </div>
            <div className="s-phone">
              <span className="s-phone-head">보호자 폰 (F3b)</span>
              {run && !saved && (
                <span className="s-bubble">대신 적기 → {run.slot_word} 약 → 먹였어요 를 눌러 주세요</span>
              )}
              {saved && <span className="s-bubble">먹였어요 · 대신 적음</span>}
            </div>
          </div>
          {run && (
            <div className="a-grid2">
              <Check ok={!!saved} text="대리 기록 저장 (순번 seq 남음)" />
              <Check ok={!!closed} text="환자 쪽 물음 조용히 닫힘(closed_silent) + 대신 적음 한 줄(SC10)" />
              <Check ok={!!pulled} text="환자 폰 받아 감" />
              <span className="s-ok-line is-wait">○ 예약 알람 취소 (에뮬레이터 로그 · 폰 단계 수집은 P1)</span>
            </div>
          )}
          {run && (
            <div className="a-panel-head">
              <span className="a-sub">
                {pulled ? '통과(서버 단계)' : '기다리는 중'} · 사건 {ev?.alias_word ?? '여는 중'} · 결과는 사건
                이력(실행 이력)에 그대로 남아요
              </span>
              <Link className="a-btn-primary a-cta" to={`/history/events/${encodeURIComponent(run.event_id)}`} go={go}>
                사건 보기 ›
              </Link>
            </div>
          )}
        </section>
      </div>
    </>
  )
}

function pulledAfterClose(v: EventView | null): boolean {
  if (!v) return false
  const i = v.steps.findIndex((s) => s.title.includes('조용히 닫음'))
  return i >= 0 && v.steps.slice(i + 1).some((s) => s.title.includes('받아 감') && s.state === 'ok')
}

function Check({ ok, text }: { ok: boolean; text: string }) {
  return (
    <span className={`s-ok-line${ok ? '' : ' is-wait'}`}>
      {ok ? '✓' : '○'} {text}
    </span>
  )
}
