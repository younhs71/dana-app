import { useCallback, useEffect, useState } from 'react'
import { AdminApiError } from '../../api/client'
import {
  getDay,
  getHouseholds,
  getScenarios,
  markHousehold,
  testRun,
  type Day,
  type RunResult,
  type Scenario,
  type TestHousehold,
} from '../../api/studio'
import { Link } from '../../shell/Link'
import { Reason } from '../../shell/Reason'
import { G, StudioHead, StudioTabs, stateWord, today } from './StudioHead'

/**
 * ADM-S3 시뮬레이터(결정 D-A3 '시험 가구 실제 실행만', 희성님 12/13): 시험 가구에 시나리오를 실제로 한 번 보내고
 * 그 가구의 오늘 처리 기록을 본다. 가상 하루(시각 돌리기 · 사건 넣기)는 P1. 시험 가구 지정도 여기서(희성님 12/13 카드).
 */
export function Simulator({ code, go }: { code: string | null; go: (to: string) => void }) {
  const [houses, setHouses] = useState<TestHousehold[] | null>(null)
  const [label, setLabel] = useState('')
  const [list, setList] = useState<Scenario[]>([])
  const [pick, setPick] = useState(code ?? 'SC01')
  const [reason, setReason] = useState('')
  const [day, setDay] = useState<Day | null>(null)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<RunResult | null>(null)
  const [err, setErr] = useState('')

  const loadHouses = useCallback(
    () =>
      getHouseholds()
        .then((r) => {
          setHouses(r.items)
          setLabel((l) => l || r.items[0]?.label || '')
        })
        .catch(() => setHouses([])),
    [],
  )
  useEffect(() => {
    loadHouses()
    getScenarios()
      .then((r) => setList(r.scenarios))
      .catch(() => setList([]))
  }, [loadHouses])
  const loadDay = useCallback(() => {
    if (label)
      getDay(label, today())
        .then(setDay)
        .catch(() => setDay(null))
  }, [label])
  useEffect(loadDay, [loadDay])

  const run = () => {
    setBusy(true)
    setErr('')
    testRun(pick, label, reason)
      .then((r) => {
        setRes(r)
        loadDay()
      })
      .catch((e: unknown) => setErr(e instanceof AdminApiError ? e.info.message : '보내지 못했어요'))
      .finally(() => setBusy(false))
  }
  const now = list.find((s) => s.code === pick)
  const items = day?.items ?? []
  const c = day?.checks
  return (
    <>
      <StudioHead
        back={code ? { label: `${code} 시나리오 한 장`, path: `/studio/scenarios/${code}` } : undefined}
        title="시뮬레이터 · 시험 가구에서 실제로"
        sub={`지금 정책(앱 2.4) · ${label ? `시험 가구 ${label}${day ? ` (${day.household})` : ''}` : '시험 가구 없음'} · ${today()} · 가상 하루는 P1`}
        right={
          <button className="a-btn-primary a-cta" disabled={!label || !reason.trim() || busy} onClick={run}>
            {label ? `시험 가구 ${label}에서 실제로 돌리기` : '시험 가구를 먼저 지정'}
          </button>
        }
        go={go}
      />
      <StudioTabs on="sim" go={go} />
      <section className="a-panel a-panel-8">
        <div className="s-bar">
          <div className="a-btns">
            <label className="a-field a-field-row">
              시험 가구
              <select className="a-select" value={label} onChange={(e) => setLabel(e.target.value)}>
                {(houses ?? []).map((h) => (
                  <option key={h.label} value={h.label}>
                    {h.label} · {h.household}
                  </option>
                ))}
                {houses?.length === 0 && <option value="">없음</option>}
              </select>
            </label>
            <label className="a-field a-field-row">
              시나리오
              <select className="a-select" value={pick} onChange={(e) => setPick(e.target.value)}>
                {list.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.title}({s.code})
                  </option>
                ))}
              </select>
            </label>
            {now && <G g={now.grade} />}
            <span className="s-tab-off">
              넣은 사건 · 볼 시각 <span className="s-tier">P1</span>
            </span>
          </div>
        </div>
        <Reason value={reason} set={setReason} row chips={['시나리오 문구 확인', '양쪽 화면 확인', '결함 재시험']} />
        <span className="a-note">
          조건 계산 없이 그 가구 방에 한 번 보내요 · 문구 앞에 &lsquo;(시험)&rsquo; · 하루 상한에 세지 않음 · 감사에
          남음
        </span>
        {err && <p className="a-error">{err}</p>}
        {res && (
          <p className="a-done">
            보냈어요 · 순번 {res.seq} · 폰 신호{' '}
            {res.pushes.length
              ? res.pushes.map((p) => `${p.device} ${p.ok ? '접수' : (p.reason_word ?? '실패')}`).join(', ')
              : '보낼 폰 없음'}{' '}
            ·{' '}
            <Link className="a-link" to={`/history/events/${encodeURIComponent(res.event_id)}`} go={go}>
              사건 따라가기 ›
            </Link>
          </p>
        )}
      </section>
      <div className="a-split">
        <div className="s-phones a-col">
          <Phone title="환자 폰 · 본인 · 아이 방" patient items={items.filter((i) => i.lane === 'patient')} />
          <Phone title="보호자 폰 · 같은 방" items={items.filter((i) => i.lane === 'guardian')} />
        </div>
        <section className="a-panel a-col">
          <div className="a-panel-head is-base">
            <h2 className="a-h2-sm">처리 기록 · 오늘 전체</h2>
            <span className="a-note">물음(chat_message) 상태: 열림 → 답 · 대신 닫힘 · 만료</span>
          </div>
          <div className="s-log">
            {items.map((i, n) => (
              <Row key={`${i.at}-${n}`} i={i} go={go} />
            ))}
          </div>
          {!items.length && <p className="a-empty">오늘 기록이 아직 없어요</p>}
          {c && (
            <div className="s-checks">
              <span className={`s-check${c.quiet_violations ? ' is-bad' : ''}`}>
                조용한 시간 위반 {c.quiet_violations}
              </span>
              <span className={`s-check${c.daily_counted > c.daily_limit ? ' is-warn' : ''}`}>
                하루 상한(C 확인 · D 안내 · E 돌아보기) {c.daily_counted}/{c.daily_limit}
              </span>
              <span className="s-check is-warn">조용한 시간 쌓기 {c.quiet_held}</span>
              <span className="s-check">대리 기록 뒤 정상 종료 {c.proxy_closed}</span>
            </div>
          )}
        </section>
      </div>
      <Mark onDone={loadHouses} />
    </>
  )
}

function Row({ i, go }: { i: Day['items'][number]; go: (to: string) => void }) {
  return (
    <>
      <span className="s-log-time">{i.hm}</span>
      <span>
        <G g={i.grade} />
      </span>
      <span>
        {i.event_id ? (
          <Link className="a-link" to={`/history/events/${encodeURIComponent(i.event_id)}`} go={go}>
            {i.title}
          </Link>
        ) : (
          i.title
        )}
        {i.lane === 'guardian' ? ' · 보호자' : ''}
      </span>
      <span className={i.state === 'closed_silent' || i.state.startsWith('taken') ? 's-ok-line' : 'a-mute-text'}>
        {stateWord(i.state)}
        {i.quiet ? ' (쌓기)' : ''}
      </span>
    </>
  )
}

function Phone({ title, items, patient }: { title: string; items: Day['items']; patient?: boolean }) {
  return (
    <div className={`s-phone${patient ? ' is-patient' : ''}`}>
      <span className="s-phone-head">{title}</span>
      {items.map((i, n) => (
        <span key={`${i.at}-${n}`} className={`s-bubble${i.state === 'closed_silent' ? ' is-closed' : ''}`}>
          {i.hm} {i.title} · {stateWord(i.state)}
        </span>
      ))}
      {!items.length && <span className="a-note">오늘 간 말 없음</span>}
    </div>
  )
}

/** 시험 가구 지정(희성님 12/13 카드 '시뮬레이터 화면에서 지정'): 가구 가명 → T-nn, 이유 필수 · 감사 */
function Mark({ onDone }: { onDone: () => void }) {
  const [hh, setHh] = useState('')
  const [lab, setLab] = useState('T-01')
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState('')
  return (
    <section className="a-panel a-panel-8">
      <h2 className="a-h2-sm">시험 가구 지정</h2>
      <span className="a-note">
        에뮬레이터 · 실기기 시험 가족의 가구 가명(H-xxx, 실행 이력에서 확인)을 시험 이름에 잇습니다. 실제 가족은
        지정하지 마세요.
      </span>
      <form
        className="a-inline-form"
        onSubmit={(e) => {
          e.preventDefault()
          setMsg('')
          markHousehold(hh, lab, reason)
            .then((r) => {
              setMsg(`${r.household} → ${r.label} 지정했어요`)
              onDone()
            })
            .catch((x: unknown) => setMsg(x instanceof AdminApiError ? x.info.message : '지정하지 못했어요'))
        }}
      >
        <label className="a-field">
          가구 가명
          <input
            className="a-input a-input-short"
            value={hh}
            onChange={(e) => setHh(e.target.value)}
            placeholder="H-xxx"
          />
        </label>
        <label className="a-field">
          시험 이름
          <input className="a-input a-input-short" value={lab} onChange={(e) => setLab(e.target.value)} />
        </label>
        <Reason value={reason} set={setReason} chips={['에뮬레이터 2대 가족', '실기기 시험 가족']} />
        <button className="a-btn" disabled={!hh.trim() || !/^T-\d{2}$/.test(lab) || !reason.trim()}>
          지정
        </button>
      </form>
      {msg && <span className="a-sub">{msg}</span>}
    </section>
  )
}
