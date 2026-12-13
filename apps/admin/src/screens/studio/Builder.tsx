import { useEffect, useState } from 'react'
import { getScenario, getScenarios, type Scenario, type ScenarioSheet } from '../../api/studio'
import { Link } from '../../shell/Link'
import { G, StudioHead, StudioTabs } from './StudioHead'

const WHERE = { phone: '폰 계산', server: '서버 계산' } as const
const rate = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—')

/** ADM-S2 시나리오 빌더(조회): 목록(SC01~SC16) · 한 장(트리거 → 조건 → 턴 → 답마다 동작). 편집 · 발행은 파일럿 전 */
export function Builder({ code, go }: { code: string | null; go: (to: string) => void }) {
  return code ? <Sheet key={code} code={code} go={go} /> : <List go={go} />
}

function List({ go }: { go: (to: string) => void }) {
  const [items, setItems] = useState<Scenario[] | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    getScenarios()
      .then((r) => setItems(r.scenarios))
      .catch(() => setErr(true))
  }, [])
  return (
    <>
      <StudioHead
        title="대화 스튜디오 · 시나리오 빌더"
        sub="지금 SC01~SC16을 트리거 · 조건 · 턴 · 답 틀로 봐요 · 버튼은 글자가 아니라 동작 이름으로 화면을 잇습니다(F-02) · 편집 · 발행은 파일럿 전"
        go={go}
      />
      <StudioTabs on="builder" go={go} />
      {err && <p className="a-error">시나리오를 읽지 못했어요</p>}
      <section className="a-panel">
        <table className="a-table">
          <thead>
            <tr>
              <th>코드</th>
              <th>등급</th>
              <th>이름</th>
              <th>대상</th>
              <th>계산</th>
              <th>버튼 → 동작 이름</th>
              <th>7일 보냄</th>
              <th>답률</th>
              <th>켜짐</th>
            </tr>
          </thead>
          <tbody>
            {(items ?? []).map((s) => (
              <tr key={s.code}>
                <td>
                  <Link className="a-link" to={`/studio/scenarios/${s.code}`} go={go}>
                    {s.code}
                  </Link>
                </td>
                <td>
                  <G g={s.grade} />
                </td>
                <td>{s.title}</td>
                <td>{s.target === 'guardian' ? '보호자' : '본인 · 아이'}</td>
                <td>{s.where ? WHERE[s.where] : '—'}</td>
                <td>
                  {s.buttons.length ? (
                    s.buttons.map((b) => (
                      <div key={b.label}>
                        {b.label} → <span className="s-code">{b.action}</span>
                      </div>
                    ))
                  ) : (
                    <span className="a-mute-text">버튼 없음</span>
                  )}
                </td>
                <td>{s.week.sent}</td>
                <td>{rate(s.week.answered + s.week.closed_silent, s.week.sent)}</td>
                <td>{s.enabled ? '켬' : <span className="a-warn-text">끔</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}

function Sheet({ code, go }: { code: string; go: (to: string) => void }) {
  const [s, setS] = useState<ScenarioSheet | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    getScenario(code)
      .then(setS)
      .catch(() => setErr(true))
  }, [code])
  if (!s)
    return (
      <>
        <StudioHead back={{ label: '시나리오 빌더', path: '/studio/scenarios' }} title={code} go={go} />
        {err && <p className="a-error">없는 시나리오예요</p>}
      </>
    )
  return (
    <>
      <header className="a-head-col">
        <div className="a-title-row">
          <Link className="a-back" to="/studio/scenarios" go={go}>
            ‹ 시나리오 빌더
          </Link>
          <h1 className="a-h1">
            {s.code} {s.title}
          </h1>
          <G g={s.grade} />
          <span className="a-sub">
            여정: {s.journey ?? '—'} · 문구 판 {s.text_version} · {s.where ? WHERE[s.where] : ''} · 조회만
          </span>
        </div>
      </header>
      <div className="s-three">
        <div className="s-stack">
          <section className="a-panel a-panel-8">
            <h2 className="a-h2-sm">① 트리거</h2>
            <span className="s-fact is-fill">{s.trigger}</span>
            <span className="a-note">
              트리거 종류는 코드에 정해져 있어요(시간 · 기록 저장 · 상태 · 앱 열기 · 운영자)
            </span>
          </section>
          <section className="a-panel a-panel-8">
            <h2 className="a-h2-sm">② 조건 (모두 맞을 때)</h2>
            {s.conditions.map((c) => (
              <span key={c} className="s-fact">
                {c}
              </span>
            ))}
            <span className="s-later">파일럿 전 · P1 규칙 엔진(AQ-12)에서 사실 목록으로 조합</span>
          </section>
          <section className="a-panel a-panel-8">
            <h2 className="a-h2-sm">③ 등급과 노출</h2>
            <span className="a-p">
              등급 {s.grade} {s.grade_word} · {s.counted ? '하루 상한 3개에 셈' : '하루 상한에 세지 않음'}
            </span>
            <span className="a-p">{s.quiet_word}</span>
            <span className="a-p">우선순위 {s.priority} (낮은 숫자 먼저)</span>
            <span className="a-p">받는 사람: {s.target === 'guardian' ? '보호자 쪽' : '본인 · 아이 폰'}</span>
          </section>
        </div>
        <div className="a-panel">
          <div className="s-turn">
            <span className="s-turn-kicker">④ 턴 T1 · 여남이가 하는 말</span>
            <span>
              <span className="s-say">{s.text}</span>
            </span>
            <span className="a-note">
              {'{name}'} 같은 자리는 폰이 그 사람 말로 채워요 · 빠른 답 {s.buttons.length}개 · 켜짐{' '}
              {s.enabled ? '켬' : '끔'}
            </span>
          </div>
          <div className="s-answers">
            {s.buttons.map((b, i) => (
              <div key={b.label} className={`s-answer${i === 0 ? ' is-first' : ''}`}>
                <span className="s-answer-title">{b.label}</span>
                <span>
                  <strong>동작</strong> <span className="s-code">{b.action}</span>
                  {b.arg ? <span className="s-code"> ({b.arg})</span> : null}
                </span>
                <span>
                  <strong>뜻</strong> {b.word}
                </span>
                <span>
                  <strong>기록</strong> {b.record}
                </span>
                <span>
                  <strong>닫힘</strong> 답함
                </span>
              </div>
            ))}
            <div className="s-answer is-must">
              <span className="s-answer-title">무응답 · 필수</span>
              <span>{s.silence}</span>
            </div>
          </div>
          <div className="a-grid2">
            <div className="s-answer">
              <span className="s-answer-title">폰에서 적은 글 (폴백) · 필수</span>
              <span>메모로 저장 → &quot;메모로 남겼어요&quot; → 빠른 답 다시 보이기</span>
            </div>
            <div className="s-answer">
              <span className="s-answer-title">가족이 대신 적음 (시스템) · 고칠 수 없음</span>
              <span>조용히 닫음 + &quot;[가족]이 대신 적어서 닫혔어요&quot; 한 줄(SC10)</span>
              <span className="a-warn-text">예약 알람 취소는 APK 코드</span>
            </div>
          </div>
          <h3 className="a-h3">최근 7일 (내용 없이 건수만)</h3>
          <div className="a-chips">
            <span className="a-chip">보냄 {s.week.sent}</span>
            <span className="a-chip is-ok">답함 {s.week.answered}</span>
            <span className="a-chip is-ok">대신 닫힘 {s.week.closed_silent}</span>
            <span className="a-chip">열림 {s.week.open}</span>
            <span className="a-chip">만료 {s.week.expired}</span>
            <span className="a-chip">답률 {rate(s.week.answered + s.week.closed_silent, s.week.sent)}</span>
          </div>
        </div>
        <div className="s-stack">
          <section className="a-panel a-panel-8">
            <h2 className="a-h2-sm">지금 판</h2>
            <span className="a-p">문구 판 {s.text_version} · 발행됨</span>
            <span className="a-note">데이터 칸만 바꿀 수 있어요 · 코드 배포 없음 · 알림 등급은 승인 필요(AW-17)</span>
          </section>
          <section className="a-panel a-panel-8">
            <div className="a-panel-head">
              <h2 className="a-h2-sm">발행 단계</h2>
              <span className="s-tier">파일럿 전</span>
            </div>
            <Link className="a-btn-outline a-cta" to={`/studio/sim?code=${s.code}`} go={go}>
              1 시험 가구에서 돌리기 ›
            </Link>
            <button className="a-btn-plain" disabled>
              2 초안 만들기
            </button>
            <button className="a-btn-plain" disabled>
              3 승인 요청
            </button>
            <button className="a-btn-plain" disabled>
              4 발행 (승인 뒤 켜짐)
            </button>
            <span className="a-note a-warn-text">편집 · 발행은 파일럿 전 · 가족용은 조회와 시험 가구 실행만</span>
          </section>
        </div>
      </div>
    </>
  )
}
