import { useEffect, useMemo, useState } from 'react'
import { getHistory, type HistoryView } from '../api/a1'
import { hm, mdhm, nameOf, wordOf } from '../data/format'
import { Link } from '../shell/Link'
import { SortTable, time } from '../shell/SortTable'

const RESULT_WORD: Record<string, string> = {
  ok: '성공',
  partial: '일부 실패',
  fail: '실패',
  skipped: '건너뜀',
  running: '도는 중',
}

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
    return t
      ? data.events.filter((e) => `${e.alias} ${e.alias_word} ${e.household ?? ''}`.toUpperCase().includes(t))
      : data.events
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
                  placeholder="O-5521 · H-7Q2"
                />
              </label>
            </div>
            <SortTable
              rows={events}
              cols={[
                { label: '사건', by: (e) => e.alias_word },
                { label: '가구', by: (e) => e.household },
                { label: '처음', by: (e) => time(e.first_at) },
                { label: '마지막', by: (e) => time(e.last_at) },
                { label: '서버 단계', by: (e) => e.steps },
                { label: '상태', by: (e) => e.broken },
              ]}
              status={(e) => (e.broken ? '끊김' : '확인됨')}
              empty={q ? '찾는 사건이 없어요' : '최근 7일 동안 사건이 없어요'}
            >
              {(e, _i, no) => (
                <tr key={e.event_id}>
                  {no}
                  <td>
                    <Link className="a-link" to={`/history/events/${e.event_id}`} go={go}>
                      {e.alias_word}
                    </Link>
                  </td>
                  <td>{e.household ?? '—'}</td>
                  <td>{mdhm(e.first_at)}</td>
                  <td>{mdhm(e.last_at)}</td>
                  <td>{e.steps}</td>
                  <td className={`a-res ${e.broken ? 'is-fail' : 'is-ok'}`}>{e.broken ? '끊김' : '확인됨'}</td>
                </tr>
              )}
            </SortTable>
          </section>
          <section className="a-panel" id="jobs" aria-label="작업 실행">
            <h2 className="a-h2">작업 실행 · 최근 20</h2>
            <SortTable
              rows={data.jobs}
              cols={[
                { label: '시작', by: (j) => time(j.started_at) },
                { label: '작업 코드', by: (j) => j.job },
                { label: '작업', by: (j) => nameOf(j.job_word, j.job) },
                { label: '결과', by: (j) => wordOf(RESULT_WORD, j.result) },
                { label: '요약', by: (j) => (j.job === 'tick' ? (j.summary.no_record ?? 0) : j.error_word) },
              ]}
              status={(j) => wordOf(RESULT_WORD, j.result)}
              empty="아직 실행 기록이 없어요"
            >
              {(j, _i, no) => (
                <tr key={j.id}>
                  {no}
                  <td>{mdhm(j.started_at)}</td>
                  <td className="a-mono">{[j.job, j.source].filter(Boolean).join(' · ')}</td>
                  <td>
                    {nameOf(j.job_word, j.job)}
                    {j.source_word ? ` · ${nameOf(j.source_word, j.source)}` : ''}
                    {j.run_by === 'admin' ? ' · 관리자' : ''}
                  </td>
                  <td className={`a-res is-${j.result}`}>{wordOf(RESULT_WORD, j.result)}</td>
                  <td>
                    {j.job === 'tick'
                      ? `보호자 알림 ${j.summary.no_record ?? 0} · 이틀째 기록 없음(SC03) ${j.summary.sc03 ?? 0} · 초대 안 열림(SC13) ${j.summary.sc13 ?? 0}`
                      : (j.error_word ?? '—')}
                  </td>
                </tr>
              )}
            </SortTable>
          </section>
          <section className="a-panel" id="push" aria-label="푸시 실패">
            <h2 className="a-h2">푸시 실패 · 24시간</h2>
            <SortTable
              rows={data.push_failures}
              cols={[
                { label: '시각', by: (p) => time(p.at) },
                { label: '기기', by: (p) => p.device },
                { label: '종류 코드', by: (p) => p.kind },
                { label: '종류', by: (p) => nameOf(p.kind_word, p.kind) },
                { label: '사유 코드(FCM)', by: (p) => p.reason },
                { label: '실패 사유', by: (p) => nameOf(p.reason_word, p.reason) },
              ]}
              empty="실패가 없어요"
            >
              {(p, i, no) => (
                <tr key={i}>
                  {no}
                  <td>{hm(p.at)}</td>
                  <td>{p.device}</td>
                  <td className="a-mono">{p.kind}</td>
                  <td>{nameOf(p.kind_word, p.kind)}</td>
                  <td className="a-mono">{p.reason ?? '—'}</td>
                  <td>{nameOf(p.reason_word, p.reason)}</td>
                </tr>
              )}
            </SortTable>
          </section>
          <section className="a-panel" id="errors" aria-label="서버 오류">
            <h2 className="a-h2">서버 오류(5xx) · 24시간</h2>
            <SortTable
              rows={data.errors}
              cols={[
                { label: '시간', by: (e) => time(e.hour) },
                { label: '코드', by: (e) => e.code },
                { label: '오류', by: (e) => nameOf(e.code_word, e.code) },
                { label: '경로', by: (e) => e.route },
                { label: '기능', by: (e) => nameOf(e.route_word, e.route) },
                { label: '건수', by: (e) => e.count },
              ]}
              empty="오류가 없어요"
            >
              {(e, i, no) => (
                <tr key={i}>
                  {no}
                  <td>{hm(e.hour)}</td>
                  <td className="a-mono">{e.code}</td>
                  <td>{nameOf(e.code_word, e.code)}</td>
                  <td className="a-mono">{e.route}</td>
                  <td>{nameOf(e.route_word, e.route)}</td>
                  <td>{e.count}</td>
                </tr>
              )}
            </SortTable>
          </section>
        </>
      )}
    </>
  )
}
