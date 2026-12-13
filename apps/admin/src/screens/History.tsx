import { useEffect, useMemo, useState } from 'react'
import { getHistory, type HistoryView } from '../api/a1'
import { hm, mdhm } from '../data/format'
import { Link } from '../shell/Link'

const JOB_WORD: Record<string, string> = { tick: 'tick', drugs: '약 배치' }
const RESULT_WORD: Record<string, string> = {
  ok: '성공',
  partial: '일부 실패',
  fail: '실패',
  skipped: '건너뜀',
  running: '도는 중',
}
const SOURCE_WORD: Record<string, string> = { item: '허가 목록', pill: '낱알식별', easy: 'e약은요' }

/**
 * ADM-F1-2 앞 화면: 실행 이력 목록(희성님 12/13 개선 ① · ②, 와이어프레임에 없는 화면).
 * 최근 7일 사건(끊김 먼저) + 사건 찾기, 작업 실행 · 푸시 실패 · 서버 오류(시간별). 상태판 카드 › 가 여기 칸으로 온다.
 */
export function History({ go }: { go: (to: string) => void }) {
  const [data, setData] = useState<HistoryView | null>(null)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState('')

  useEffect(() => {
    getHistory()
      .then(setData)
      .catch(() => setFailed(true))
  }, [])

  useEffect(() => {
    // 상태판에서 #errors · #jobs · #push로 왔으면 그 칸으로
    const id = window.location.hash.slice(1)
    if (data && id) document.getElementById(id)?.scrollIntoView()
  }, [data])

  const events = useMemo(() => {
    const t = q.trim().toUpperCase()
    if (!data) return []
    return t ? data.events.filter((e) => `${e.alias} ${e.household ?? ''}`.toUpperCase().includes(t)) : data.events
  }, [data, q])

  return (
    <>
      <header className="a-head">
        <div className="a-head-text">
          <h1 className="a-h1">실행 이력</h1>
          {data && <span className="a-sub">최근 7일 · 끊긴 사건이 맨 위 · 사건을 누르면 단계를 따라가요</span>}
        </div>
      </header>
      {failed && (
        <div className="a-card a-deny" role="alert">
          <span className="a-deny-title">이력을 읽지 못했어요</span>
          <span className="a-sub">잠시 뒤 새로고침해 주세요.</span>
        </div>
      )}
      {data && (
        <>
          <section className="a-panel" aria-label="사건">
            <div className="a-panel-head">
              <h2 className="a-h2">사건</h2>
              <label className="a-field a-field-row">
                사건 · 가구 찾기
                <input
                  className="a-input"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="dose:O-5521 · H-7Q2"
                />
              </label>
            </div>
            <table className="a-table">
              <thead>
                <tr>
                  <th>사건</th>
                  <th>가구</th>
                  <th>처음</th>
                  <th>마지막</th>
                  <th>서버 단계</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {events.length === 0 && (
                  <tr>
                    <td colSpan={6}>{q ? '찾는 사건이 없어요' : '최근 7일 동안 사건이 없어요'}</td>
                  </tr>
                )}
                {events.map((e) => (
                  <tr key={e.event_id}>
                    <td>
                      <Link className="a-link" to={`/history/events/${e.event_id}`} go={go}>
                        {e.alias}
                      </Link>
                    </td>
                    <td>{e.household ?? '—'}</td>
                    <td>{mdhm(e.first_at)}</td>
                    <td>{mdhm(e.last_at)}</td>
                    <td>{e.steps}</td>
                    <td className={`a-res ${e.broken ? 'is-fail' : 'is-ok'}`}>{e.broken ? '끊김' : '확인됨'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="a-panel" id="jobs" aria-label="작업 실행">
            <h2 className="a-h2">작업 실행 · 최근 20</h2>
            <table className="a-table">
              <thead>
                <tr>
                  <th>시작</th>
                  <th>작업</th>
                  <th>결과</th>
                  <th>요약</th>
                </tr>
              </thead>
              <tbody>
                {data.jobs.length === 0 && (
                  <tr>
                    <td colSpan={4}>아직 실행 기록이 없어요</td>
                  </tr>
                )}
                {data.jobs.map((j) => (
                  <tr key={j.id}>
                    <td>{mdhm(j.started_at)}</td>
                    <td>
                      {JOB_WORD[j.job] ?? j.job}
                      {j.source ? ` · ${SOURCE_WORD[j.source] ?? j.source}` : ''}
                      {j.run_by === 'admin' ? ' · 관리자' : ''}
                    </td>
                    <td className={`a-res is-${j.result}`}>{RESULT_WORD[j.result] ?? j.result}</td>
                    <td>
                      {j.job === 'tick'
                        ? `보호자 알림 ${j.summary.no_record ?? 0} · SC03 ${j.summary.sc03 ?? 0} · SC13 ${j.summary.sc13 ?? 0}`
                        : (j.error ?? '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <div className="a-grid2">
            <section className="a-panel" id="push" aria-label="푸시 실패">
              <h2 className="a-h2">푸시 실패 · 24시간</h2>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>시각</th>
                    <th>기기</th>
                    <th>종류</th>
                    <th>FCM 사유</th>
                  </tr>
                </thead>
                <tbody>
                  {data.push_failures.length === 0 && (
                    <tr>
                      <td colSpan={4}>실패가 없어요</td>
                    </tr>
                  )}
                  {data.push_failures.map((p, i) => (
                    <tr key={i}>
                      <td>{hm(p.at)}</td>
                      <td>{p.device}</td>
                      <td>{p.kind}</td>
                      <td>{p.reason ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="a-panel" id="errors" aria-label="서버 오류">
              <h2 className="a-h2">서버 오류(5xx) · 24시간</h2>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>시간</th>
                    <th>코드</th>
                    <th>경로</th>
                    <th>건수</th>
                  </tr>
                </thead>
                <tbody>
                  {data.errors.length === 0 && (
                    <tr>
                      <td colSpan={4}>오류가 없어요</td>
                    </tr>
                  )}
                  {data.errors.map((e, i) => (
                    <tr key={i}>
                      <td>{hm(e.hour)}</td>
                      <td>{e.code}</td>
                      <td>{e.route}</td>
                      <td>{e.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      )}
    </>
  )
}
