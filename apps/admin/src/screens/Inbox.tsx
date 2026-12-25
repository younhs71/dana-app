import { useCallback, useEffect, useState } from 'react'
import { AdminApiError } from '../api/client'
import { listTickets, type TicketRow } from '../api/support'
import { CAT_WORD, STAGE_WORD, statusWord, when } from '../data/support'
import { wordOf } from '../data/format'
import { Head, SUPPORT_TABS } from './Head'
import { TicketDetail } from './TicketDetail'
import { SortTable, time } from '../shell/SortTable'

/**
 * ADM-N7-1 문의함과 답하기(+ ADM-F2-1 오류 신고 대조를 같은 상세에, A4 제안 1).
 * 위: 받은 문의 · 신고(안 끝난 것 먼저, 종류 · 상태 거르기, 번호 찾기). 아래: 고른 문의의 상세.
 */
export function Inbox({ selected, go }: { selected: string | null; go: (path: string) => void }) {
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('open')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<TicketRow[] | null>(null)
  const [waiting, setWaiting] = useState(0)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    listTickets({ kind, status: status === 'all' ? '' : status, q })
      .then((r) => {
        setRows(r.items)
        setWaiting(r.waiting)
        setError('')
      })
      .catch((e: unknown) => setError(e instanceof AdminApiError ? e.info.message : '목록을 받지 못했어요'))
  }, [kind, status, q])

  useEffect(() => {
    load()
  }, [load])

  const open = (id: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    go(`/support/${id}`)
  }

  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="문의함"
        note={`7번 문의·결함 · 번호 R=오류 신고 · Q=묻고 답하기 · 새로 받은 것 ${waiting}건`}
        go={go}
        tabs={SUPPORT_TABS('inbox')}
      />
      <section className="a-panel" aria-label="받은 문의 · 신고">
        <div className="a-panel-head">
          <h2 className="a-h2">받은 문의 · 신고</h2>
          <div className="a-filters">
            <select className="a-select" aria-label="종류" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">모든 종류</option>
              <option value="question">묻고 답하기(Q)</option>
              <option value="bug">오류 신고(R)</option>
            </select>
            <select className="a-select" aria-label="상태" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="open">안 끝난 것</option>
              <option value="all">모두</option>
              <option value="received">받음</option>
              <option value="checking">확인 중</option>
              <option value="answered">답함</option>
              <option value="fixed">고침</option>
              <option value="resolved">해결됨</option>
            </select>
            <input
              className="a-input a-input-short"
              aria-label="번호 찾기"
              placeholder="번호 찾기(R-1207)"
              value={q}
              maxLength={16}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
        {error && (
          <p className="a-error" role="alert">
            {error}
          </p>
        )}
        <SortTable
          rows={rows}
          cols={[
            { label: '번호', by: (t) => t.ref_no },
            { label: '분류', by: (t) => wordOf(CAT_WORD, t.category) },
            { label: '받은 때', by: (t) => time(t.created_at) },
            { label: '앱에 보이는 상태', by: (t) => statusWord(t.status, t.kind) },
            { label: '내부 단계', by: (t) => wordOf(STAGE_WORD, t.stage) },
            { label: '담당', by: (t) => t.assignee },
          ]}
          status={(t) => wordOf(STAGE_WORD, t.stage)}
          empty="보여 줄 문의가 없어요"
          emptyClass="a-empty"
        >
          {(t, _i, no) => (
            <tr key={t.id} aria-selected={t.id === selected}>
              {no}
              <td>
                {t.id === selected ? (
                  <b>{t.ref_no}</b>
                ) : (
                  <a className="a-link" href={`/support/${t.id}`} onClick={open(t.id)}>
                    {t.ref_no}
                  </a>
                )}
              </td>
              <td className={t.urgent ? 'a-urgent' : undefined}>{wordOf(CAT_WORD, t.category)}</td>
              <td>
                {when(t.created_at)} · {t.urgent ? '바로 메일' : '하루 묶음'}
              </td>
              <td>{statusWord(t.status, t.kind)}</td>
              <td>{wordOf(STAGE_WORD, t.stage)}</td>
              <td>{t.assignee ?? '—'}</td>
            </tr>
          )}
        </SortTable>
      </section>
      {selected && <TicketDetail key={selected} id={selected} go={go} onChanged={load} />}
    </>
  )
}
