import { useCallback, useEffect, useState } from 'react'
import { getStatus, rerunDrugs, type DrugRun, type Status as S } from '../api/a1'
import { AdminApiError } from '../api/client'
import { circled, dayOnly, headDate, hm, hoursSince, mdhm, money, num, wordOf } from '../data/format'
import { Link } from '../shell/Link'
import { Reason } from '../shell/Reason'
import { SortTable, time } from '../shell/SortTable'

/** ADM-A0 운영 상태판(관리자 와이어프레임 v4.2 A0). 1분마다 새로고침, 숫자를 누르면 그 이력으로 */
export function Status({ go }: { go: (to: string) => void }) {
  const [data, setData] = useState<S | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(() => {
    getStatus()
      .then((d) => {
        setData(d)
        setFailed(false)
      })
      .catch(() => setFailed(true))
  }, [])

  useEffect(() => {
    load()
    const t = setInterval(load, 60_000)
    return () => clearInterval(t)
  }, [load])

  return (
    <>
      <header className="a-head">
        <div className="a-head-text">
          <h1 className="a-h1">운영 상태판</h1>
          {data && (
            <span className="a-sub">{headDate(data.now)} 기준 · 1분마다 새로고침 · 숫자를 누르면 그 이력으로 가요</span>
          )}
        </div>
        {data && <span className="a-tag">가명 데이터</span>}
      </header>
      {failed && !data && (
        <div className="a-card a-deny" role="alert">
          <span className="a-deny-title">상태를 읽지 못했어요</span>
          <span className="a-sub">잠시 뒤 새로고침해 주세요.</span>
        </div>
      )}
      {data && <Cards d={data} go={go} />}
      {data && <Watch d={data} go={go} />}
      {data && <DrugRuns runs={data.drug_runs} reload={load} />}
    </>
  )
}

function Stat({
  label,
  value,
  tone,
  sub,
  foot,
  box,
  to,
  go,
  unit,
  pill,
}: {
  label: string
  value: string
  tone?: 'ok' | 'warn' | 'bad'
  sub: string
  foot?: string
  box?: 'warn' | 'bad'
  to?: string
  go: (to: string) => void
  unit?: string
  pill?: string
}) {
  const body = (
    <>
      <span className="a-stat-label">
        {label} {pill && <span className="a-pill">{pill}</span>}
      </span>
      <span className={`a-stat-num${tone ? ` is-${tone}` : ''}`}>
        {value} {unit && <span className="a-stat-unit">{unit}</span>}
      </span>
      <span className="a-stat-sub">{sub}</span>
      {foot && <span className="a-stat-foot">{foot}</span>}
    </>
  )
  const cls = `a-stat${box ? ` is-${box}` : ''}${to ? ' is-link' : ''}`
  if (to?.startsWith('#'))
    return (
      <a className={cls} href={to}>
        {body}
      </a>
    )
  return to ? (
    <Link className={cls} to={to} go={go}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  )
}

const RESULT_WORD: Record<string, string> = {
  ok: '성공',
  partial: '일부 실패',
  fail: '실패',
  skipped: '건너뜀',
  running: '도는 중',
}

function Cards({ d, go }: { d: S; go: (to: string) => void }) {
  const lag = d.sync_lag
  const close = d.consistency
  const tk = d.tickets
  const c = d.cost
  const drugsWord = d.drugs.result === 'partial' ? `일부 실패 ${d.drugs.failed}` : d.drugs.result ? '성공' : '기록 없음'
  const drugFirst = d.drugs.first
  const lagSub = lag.first
    ? `가구 ${lag.first.household ?? '—'} · ${lag.first.role_word}${lag.upgrade_wait ? ` · 업데이트 대기 ${lag.upgrade_wait}대 따로` : ''} ›`
    : lag.upgrade_wait
      ? `업데이트 대기(426) ${lag.upgrade_wait}대 따로`
      : '없음'
  const credit = c.credit
    ? `크레딧 남음 ${money(c.credit.amount, 'USD')} (수동, ${dayOnly(c.credit.on)})`
    : '크레딧 수동 입력 전'
  return (
    <section className="a-grid4" aria-label="지금 상태">
      <Stat
        label="서버 dana"
        value={d.server.ok ? '정상' : '응답 없음'}
        tone={d.server.ok ? 'ok' : 'bad'}
        sub={`최근 24시간 오류 ${d.server.errors_24h}건 (5xx)${d.er14_24h ? ` · 약 검색 오류(ER-14) ${d.er14_24h}건` : ''} ›`}
        to="/history#errors"
        go={go}
      />
      <Stat
        label="정기 점검(tick) · 20분마다"
        value={d.tick ? `${hm(d.tick.at)} ${wordOf(RESULT_WORD, d.tick.result)}` : '기록 없음'}
        tone={d.tick && d.tick.result !== 'ok' ? 'bad' : undefined}
        sub={
          d.tick
            ? `보호자 알림 ${d.tick.no_record} · 이틀째 기록 없음(SC03) ${d.tick.sc03} · 초대 안 열림(SC13) ${d.tick.sc13} ›`
            : '—'
        }
        to="/history#jobs"
        go={go}
      />
      <Stat
        label="약 데이터 배치 (23~07시)"
        value={drugsWord}
        tone={d.drugs.result === 'partial' ? 'warn' : undefined}
        sub={
          drugFirst
            ? `${drugFirst.source_word} ${drugFirst.stopped_at ?? ''}~${drugFirst.last ?? ''}쪽 · 아래 표 ›`
            : '아래 표 ›'
        }
        to="#drug-runs"
        go={go}
      />
      <Stat
        label="푸시 실패 (24시간)"
        value={`${d.push.failed} / ${d.push.total}`}
        sub="구글 푸시(FCM) 접수 기준 ›"
        to="/history#push"
        go={go}
      />
      <Stat
        label="동기화 지연 기기 (2시간 넘게)"
        value={`${lag.count}대`}
        tone={lag.count ? 'bad' : undefined}
        box={lag.count ? 'bad' : undefined}
        sub={lagSub}
        to={lag.count && lag.first?.household ? `/family/${lag.first.household}` : undefined}
        go={go}
      />
      <Stat
        label="정합성 점검: 닫힌 물음이 상대 폰에 안 감"
        value={`${close.count}건`}
        tone={close.count ? 'bad' : undefined}
        box={close.count ? 'bad' : undefined}
        sub={close.first ? `대리 기록 ${hm(close.first.closed_at)} · 30분 넘게 미반영 ›` : '없음'}
        to={close.first ? `/history/events/${close.first.event_id}?from=status` : undefined}
        go={go}
      />
      <Stat
        label="미처리 문의"
        pill="P0"
        value={`${tk.open}건`}
        tone={tk.open ? 'warn' : undefined}
        box={tk.open ? 'warn' : undefined}
        sub={tk.first ? `${tk.first.ref_no} · ${tk.first.category_word} ›` : '없음'}
        to={tk.open ? '/support' : undefined}
        go={go}
      />
      <Stat
        label="Azure 이번 달"
        value={c.state === 'ok' ? money(c.actual, c.currency) : c.state === 'fail' ? '읽기 실패' : '연결 전'}
        unit={c.state === 'ok' ? '실제' : undefined}
        tone={c.state === 'fail' ? 'bad' : undefined}
        sub={c.state === 'ok' ? `월말 추정 ${money(c.forecast, c.currency)} · ${credit}` : credit}
        foot={c.state === 'ok' ? `실제값 · ${dayOnly(c.asof)}까지 반영(8~24시간 늦음)` : undefined}
        go={go}
      />
    </section>
  )
}

function Watch({ d, go }: { d: S; go: (to: string) => void }) {
  const items: { tone: 'bad' | 'warn'; text: string; link: string; to: string }[] = []
  const close = d.consistency.first
  if (close)
    items.push({
      tone: 'bad',
      text: `가구 ${close.household ?? '—'} · 보호자가 ${hm(close.closed_at)}에 대신 적었는데 환자 폰이 ${hoursSince(close.closed_at, d.now)}시간째 받아 가지 않았어요`,
      link: '가구 보기 ›',
      to: `/family/${close.household ?? ''}`,
    })
  const tk = d.tickets.first
  if (tk)
    items.push({
      tone: 'warn',
      text: `문의 ${tk.ref_no} · ${tk.category_word}${tk.photos ? ` · 사진 ${tk.photos}장 첨부` : ''}`,
      link: '문의 보기 ›',
      to: '/support',
    })
  return (
    <section className="a-panel" aria-label="지금 볼 것">
      <h2 className="a-h2">지금 볼 것</h2>
      {items.length === 0 && <span className="a-sub">지금 볼 것이 없어요</span>}
      {items.map((it, i) => (
        <Link key={it.to + i} className="a-watch" to={it.to} go={go}>
          <span>
            <b className={`a-watch-no is-${it.tone}`}>{circled(i + 1)}</b> {it.text}
          </span>
          <span className="a-link-sm">{it.link}</span>
        </Link>
      ))}
    </section>
  )
}

function DrugRuns({ runs, reload }: { runs: DrugRun[]; reload: () => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const send = (r: DrugRun) => {
    if (!reason.trim() || !r.source) return
    setBusy(true)
    rerunDrugs(r.source, reason.trim())
      .then((x) =>
        setMsg(x.ok ? '다시 돌렸어요 · 감사 이력에 남았어요' : '다시 돌렸지만 끝내지 못했어요 · 감사 이력에 남았어요'),
      )
      .catch((e: unknown) =>
        setMsg(
          e instanceof AdminApiError && e.info.code === 'ADM0004'
            ? '같은 구간을 오늘 이미 다시 돌렸어요'
            : '다시 돌리지 못했어요',
        ),
      )
      .finally(() => {
        setBusy(false)
        setOpen(null)
        setReason('')
        reload()
      })
  }

  return (
    <section className="a-panel" id="drug-runs" aria-label="약 데이터 배치 실행 이력">
      <div className="a-panel-head">
        <h2 className="a-h2">약 데이터 배치 · 최근 실행</h2>
        <span className="a-note">작업 실행(job_run) · 실패 구간과 영향 범위를 본 뒤 그 구간만 다시 돌려요</span>
      </div>
      <SortTable
        rows={runs}
        cols={[
          { label: '시작', by: (r) => time(r.started_at) },
          { label: '원천', by: (r) => r.source_word },
          { label: '처리 범위', by: (r) => r.range_from },
          { label: '반영 건수', by: (r) => r.rows },
          { label: '결과', by: (r) => wordOf(RESULT_WORD, r.result) },
          { label: '영향', by: (r) => r.error_word },
          { label: <span className="a-sr">조치</span> },
        ]}
        status={(r) => wordOf(RESULT_WORD, r.result)}
        empty="아직 실행 기록이 없어요"
      >
        {(r, _i, no) => {
          const span = r.stopped_at ? `${r.stopped_at}~${r.last ?? ''}쪽` : ''
          const effect =
            r.result === 'partial' || r.result === 'fail'
              ? `${span}이 하루 전 값 그대로${r.error ? ` · ${r.error_word}` : ''}`
              : r.result === 'skipped'
                ? (r.error_word ?? '—')
                : r.run_by === 'admin'
                  ? '관리자가 다시 돌림'
                  : '—'
          return [
            <tr key={r.id}>
              {no}
              <td>{mdhm(r.started_at)}</td>
              <td>{r.source_word}</td>
              <td>{r.range_from !== null ? `${r.range_from}~${r.range_to ?? r.range_from}쪽` : '—'}</td>
              <td>{num(r.rows)}</td>
              <td className={`a-res is-${r.result}`}>{wordOf(RESULT_WORD, r.result)}</td>
              <td>{effect}</td>
              <td>
                {r.can_rerun && (
                  <button type="button" className="a-btn" onClick={() => setOpen(open === r.id ? null : r.id)}>
                    {span}만 다시
                  </button>
                )}
              </td>
            </tr>,
            open === r.id && (
              <tr key={`${r.id}-why`}>
                <td colSpan={8}>
                  <div className="a-inline-form">
                    <Reason
                      value={reason}
                      set={setReason}
                      chips={[`${r.source_word} ${span} 받지 못함`, '원천 연결 끊김', '원천 오류 코드']}
                      row
                    />
                    <button type="button" className="a-btn" disabled={!reason.trim() || busy} onClick={() => send(r)}>
                      다시 돌리기
                    </button>
                  </div>
                </td>
              </tr>
            ),
          ]
        }}
      </SortTable>
      {msg && (
        <span className="a-note" role="status">
          {msg}
        </span>
      )}
      <span className="a-note">
        다시 돌리기는 같은 구간의 중복 실행을 막는 키(원천·쪽·날짜)로 한 번만 돌고, 이유를 적어야 눌려요 → 감사 이력
      </span>
    </section>
  )
}
