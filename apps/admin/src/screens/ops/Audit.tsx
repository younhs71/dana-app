import { useEffect, useState } from 'react'
import { getAudit, type AuditList } from '../../api/a6'
import { mdhm } from '../../data/format'
import { Link } from '../../shell/Link'
import { Head } from '../Head'
import { SortTable, time } from '../../shell/SortTable'

const DAYS = [1, 7, 30, 90]

/**
 * ADM-AUDIT 감사 이력(와이어프레임에 없는 새 화면, A6 제안 1 · 희성님 12/13 '모두 적용').
 * 관리자 조치(admin_audit: 누가 · 무엇 · 대상 · 이유 · 결과) + 들어옴 기록(admin_access_log). 대상이 기기 · 사건이면 바로 이동.
 */
export function Audit({ go }: { go: (to: string) => void }) {
  const [days, setDays] = useState(7)
  const [action, setAction] = useState('')
  const [admin, setAdmin] = useState('')
  const [data, setData] = useState<AuditList | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    getAudit({ days, action, admin })
      .then((r) => live && setData(r))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [days, action, admin])
  return (
    <>
      <Head
        back={{ label: '문서 판 · 다시 동의', path: '/audit' }}
        title="감사 이력"
        note="10번 감사·동의 · 누가 · 언제 · 무엇을 · 왜 · 결과 (고치거나 지울 수 없음)"
        go={go}
      />
      <div className="a-filters" role="group" aria-label="거르기">
        <label className="a-field a-field-row">
          기간
          <select className="a-select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                최근 {d}일
              </option>
            ))}
          </select>
        </label>
        <label className="a-field a-field-row">
          조치
          <select className="a-select" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">모두</option>
            {Object.entries(data?.filters.actions ?? {}).map(([k, w]) => (
              <option key={k} value={k}>
                {w}
              </option>
            ))}
          </select>
        </label>
        <label className="a-field a-field-row">
          관리자
          <select className="a-select" value={admin} onChange={(e) => setAdmin(e.target.value)}>
            <option value="">모두</option>
            {(data?.filters.admins ?? []).map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
      </div>
      {failed && <p className="a-error">감사 이력을 받지 못했어요</p>}
      <section className="a-panel" aria-label="관리자 조치">
        <h2 className="a-h2">관리자 조치 · {data?.items.length ?? 0}건</h2>
        <SortTable
          rows={data?.items}
          cols={[
            { label: '때', by: (a) => time(a.at) },
            { label: '관리자', by: (a) => a.admin },
            { label: '조치', by: (a) => a.action_word },
            { label: '대상', by: (a) => a.target_word },
            { label: '이유', by: (a) => a.reason_word },
            { label: '결과', by: (a) => a.result },
          ]}
          status={(a) => (a.result === 'ok' ? '됨' : '실패')}
          empty="이 기간에 조치가 없어요"
          emptyClass="a-empty"
        >
          {(a, i, no) => (
            <tr key={`${a.at}-${i}`} className={a.result === 'ok' ? undefined : 'is-bad-row'}>
              {no}
              <td>{mdhm(a.at)}</td>
              <td>{a.admin}</td>
              <td>{a.action_word}</td>
              <td className="a-mono">
                {a.link ? (
                  <Link className="a-link" to={a.link} go={go}>
                    {a.target_word}
                  </Link>
                ) : (
                  (a.target_word ?? '—')
                )}
              </td>
              <td>{a.reason_word}</td>
              <td>{a.result === 'ok' ? '됨' : '실패'}</td>
            </tr>
          )}
        </SortTable>
      </section>
      <section className="a-panel" aria-label="들어옴 기록">
        <h2 className="a-h2">들어옴 · 열람 기록 · 최근 50</h2>
        <SortTable
          rows={data?.access}
          cols={[
            { label: '때', by: (a) => time(a.at) },
            { label: '무엇', by: (a) => a.action_word },
            { label: '누가 · 대상', by: (a) => a.target },
          ]}
        >
          {(a, i, no) => (
            <tr key={`${a.at}-${i}`}>
              {no}
              <td>{mdhm(a.at)}</td>
              <td>{a.action_word}</td>
              <td>{a.target ?? '—'}</td>
            </tr>
          )}
        </SortTable>
      </section>
    </>
  )
}
