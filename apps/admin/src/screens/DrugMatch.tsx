import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { getDict, getOverview, type DrugOverview } from '../api/a5'
import { listTickets } from '../api/support'
import { mdhm, md } from '../data/format'
import { Matcher, type Trace } from '../data/drugMatch'
import { Link } from '../shell/Link'
import { SortTable, time } from '../shell/SortTable'

export type DrugTab = 'sync' | 'match' | 'fix'

const TABS: { key: DrugTab | null; label: string; path?: string; tier?: string }[] = [
  { key: 'sync', label: '수집 이력', path: '/drugs/sync' },
  { key: 'match', label: '약 찾기 시험', path: '/drugs' },
  { key: 'fix', label: '교정표 · 전후 비교', path: '/drugs/fix' },
  { key: null, label: '사용 지표', tier: '파일럿 전' },
]

/** 약·OCR 탭(와이어프레임 v4.2 ②-2 머리). 사용 지표(ocr_done)는 파일럿 전(설계안 4번) — 글자만 흐리게 */
export function DrugTabs({ on, go }: { on: DrugTab; go: (to: string) => void }) {
  return (
    <div className="a-tabs" role="tablist">
      {TABS.map((t) =>
        t.path ? (
          <a
            key={t.label}
            role="tab"
            aria-selected={t.key === on}
            className="a-tab"
            href={t.path}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
              e.preventDefault()
              go(t.path!)
            }}
          >
            {t.label}
          </a>
        ) : (
          <span key={t.label} role="tab" aria-selected={false} className="s-tab-off" aria-disabled="true">
            {t.label} <span className="s-tier">{t.tier}</span>
          </span>
        ),
      )}
    </div>
  )
}

type TicketRef = { ref: string; id: string }

/** 교정표 초안 · 시험 판의 근거 문의(R-)를 문의함 id로 찾는다(없으면 null) */
export function useTicketRef(ref: string | null | undefined): TicketRef | null {
  const [found, setFound] = useState<TicketRef | null>(null)
  useEffect(() => {
    if (!ref) return
    let live = true
    listTickets({ q: ref })
      .then((r) => {
        const t = r.items.find((x) => x.ref_no === ref)
        if (live && t) setFound({ ref, id: t.id })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [ref])
  return ref && found?.ref === ref ? found : null
}

function DrugHead({ on, ticket, go }: { on: DrugTab; ticket?: TicketRef | null; go: (to: string) => void }) {
  return (
    <>
      <header className="a-head-col">
        {ticket ? (
          <Link className="a-back" to={`/support/${ticket.id}`} go={go}>
            ‹ 문의 {ticket.ref}
          </Link>
        ) : (
          <Link className="a-back" to="/" go={go}>
            ‹ 상태판
          </Link>
        )}
        <h1 className="a-h1">약 데이터 · OCR 품질</h1>
      </header>
      <DrugTabs on={on} go={go} />
    </>
  )
}

const STATE_WORD = { stop: 'is-stop', miss: 'is-miss', skip: 'is-skip', none: 'is-skip' } as const

/** ADM-F2-2 약·OCR 원인 확인(와이어프레임 v4.2 ②-2 · 희성님 12/13 A5 제안 5): 폰의 drugDict.ts를 이 화면에서 그대로 돌린다 */
export function DrugMatch({ go }: { go: (to: string) => void }) {
  const [fix, setFix] = useState<'live' | 'draft'>('live')
  const [file, setFile] = useState<Awaited<ReturnType<typeof getDict>> | null>(null)
  const [failed, setFailed] = useState(false)
  const [text, setText] = useState('')
  const [code, setCode] = useState('')
  const [trace, setTrace] = useState<Trace | null>(null)
  const [ref, setRef] = useState<string | null>(null)
  const ticket = useTicketRef(ref)

  useEffect(() => {
    let live = true
    setFile(null)
    setTrace(null)
    getDict(fix)
      .then((f) => live && setFile(f))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [fix])
  useEffect(() => {
    getOverview()
      .then((o) => setRef(o.fix.draft?.ref_ticket ?? o.fix.test?.ref_ticket ?? null))
      .catch(() => undefined)
  }, [])
  const matcher = useMemo(() => (file ? new Matcher(file) : null), [file])

  const run = (e: FormEvent) => {
    e.preventDefault()
    if (matcher && text.trim()) setTrace(matcher.trace(text.trim(), code.trim()))
  }

  return (
    <>
      <DrugHead on="match" ticket={ticket} go={go} />
      <div className="a-cols">
        <div className="a-col">
          <section className="a-panel" aria-label="약 찾기 시험">
            <form className="a-match-form" onSubmit={run}>
              <label className="a-field a-field-row a-grow">
                읽은 글 넣어 보기
                <input
                  className="a-input a-grow"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="[약 이름]정50mg"
                />
              </label>
              <label className="a-field a-field-row">
                코드
                <input
                  className="a-input a-input-xs"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="9자리"
                />
              </label>
              <button type="submit" className="a-btn-dark" disabled={!matcher || !text.trim()}>
                맞춰 보기
              </button>
            </form>
            <div className="a-panel-head">
              <h2 className="a-h2">맞추는 길 (폰의 drugDict와 같은 순서)</h2>
              <label className="a-field a-field-row">
                교정표
                <select className="a-select" value={fix} onChange={(e) => setFix(e.target.value as 'live' | 'draft')}>
                  <option value="live">지금 판</option>
                  <option value="draft">초안</option>
                </select>
              </label>
            </div>
            {!file && !failed && <span className="a-sub">약 사전을 받는 중이에요(처음 한 번 몇 초)</span>}
            {failed && <p className="a-error">약 사전을 받지 못했어요</p>}
            {file && (
              <span className="a-sub">
                사전 {file.items.length.toLocaleString('ko-KR')}개 · {md(file.updated_at)} 바퀴 · 교정표{' '}
                {file.fix ? `${file.fix.v}판 (${file.fix.items.length}개)` : '없음'}
              </span>
            )}
            <ol className="a-route" aria-label="맞추는 길">
              {(trace?.steps ?? []).map((s) => (
                <li key={s.no} className={`a-route-row ${STATE_WORD[s.state]}`}>
                  <span className="a-route-no">{s.no}</span>
                  <span>{s.word}</span>
                  <span className="a-route-note">{s.note}</span>
                </li>
              ))}
              {!trace && <li className="a-empty">읽은 글을 넣고 맞춰 보기를 누르면 단계마다 결과가 나와요</li>}
            </ol>
          </section>
          {trace && (
            <section className="a-panel" aria-label="함량 형제 품목">
              <h2 className="a-h2">같은 이름의 함량 형제 품목 (허가 목록)</h2>
              <SortTable
                rows={trace.siblings}
                cols={[
                  { label: '품목', by: (s) => s.seq },
                  { label: '이름', by: (s) => s.name },
                  { label: '함량', by: (s) => s.strength },
                  { label: '상태', by: (s) => s.canceled },
                ]}
                status={(s) => (s.canceled ? '만료 · 취하' : '허가')}
                empty="같은 이름(함량 뺀)의 품목이 없어요"
              >
                {(s, _i, no) => (
                  <tr key={s.seq} aria-selected={s.seq === trace.hit?.itemSeq}>
                    {no}
                    <td>{s.seq}</td>
                    <td>{s.name}</td>
                    <td className="a-strong">{s.strength}</td>
                    <td>{s.canceled ? '만료 · 취하' : '허가'}</td>
                  </tr>
                )}
              </SortTable>
            </section>
          )}
        </div>
        <section className="a-panel a-side a-judge" aria-label="판단">
          <h2 className="a-h2">판단</h2>
          {!trace && <span className="a-sub">맞춰 보면 폰이 무엇을 할지 여기 나와요.</span>}
          {trace && (
            <>
              <dl className="a-facts">
                <dt>폰에서 하는 일</dt>
                <dd className={trace.phone.check ? 'a-warn-text' : undefined}>{trace.phone.word}</dd>
                <dt>바꾸는 곳</dt>
                <dd>
                  글자 읽기가 틀렸으면 EnvelopeReader(APK), 맞추기 규칙은 drugDict.ts(화면 묶음), 특정 글 · 품목만이면
                  교정표(데이터, 이 관리자 웹).
                </dd>
              </dl>
              {(trace.fix.misread || trace.fix.mustCheck) && (
                <p className="a-warnbox">교정표 {file?.fix?.v}판 항목이 걸렸어요.</p>
              )}
            </>
          )}
          <Link className="a-btn-primary a-btn-block a-push-down" to="/drugs/fix" go={go}>
            교정표 · 규칙 초안 ›
          </Link>
        </section>
      </div>
    </>
  )
}

/** 수집 이력 탭: 원천 셋의 마지막 한 바퀴 · 받은 줄 · 지금 사전 판(실행 기록은 실행 이력 화면) */
export function DrugSync({ go }: { go: (to: string) => void }) {
  const [o, setO] = useState<DrugOverview | null>(null)
  useEffect(() => {
    getOverview()
      .then(setO)
      .catch(() => undefined)
  }, [])
  return (
    <>
      <DrugHead on="sync" go={go} />
      <section className="a-panel" aria-label="수집 이력">
        <div className="a-panel-head">
          <h2 className="a-h2">식약처 원천 셋 · 마지막 한 바퀴</h2>
          <Link className="a-link-sm" to="/history" go={go}>
            배치 실행 기록 ›
          </Link>
        </div>
        <SortTable
          rows={o?.sources}
          cols={[
            { label: '원천', by: (s) => s.source_word },
            { label: '마지막 바퀴 끝남', by: (s) => time(s.finished_at) },
            { label: '받은 줄', by: (s) => s.rows },
            { label: '오류', by: (s) => s.error },
          ]}
          status={(s) => (s.error ? '오류 있음' : '오류 없음')}
        >
          {(s, _i, no) => (
            <tr key={s.source}>
              {no}
              <td>{s.source_word}</td>
              <td>{mdhm(s.finished_at)}</td>
              <td>{s.rows.toLocaleString('ko-KR')}</td>
              <td className={s.error ? 'a-res is-fail' : 'a-res is-ok'}>{s.error ? '있음' : '없음'}</td>
            </tr>
          )}
        </SortTable>
        {o && (
          <span className="a-sub">
            약 이름 사전 {o.dict.items.toLocaleString('ko-KR')}개(정상 {o.dict.live_items.toLocaleString('ko-KR')}) ·
            지금 판 {o.dict.etag} · 교정표 지금 {o.fix.live?.version ?? 0}판
            {o.fix.test ? ` · 시험 ${o.fix.test.version}판` : ''}
            {o.fix.draft ? ` · 초안 ${o.fix.draft.version}판` : ''}
          </span>
        )}
      </section>
    </>
  )
}
