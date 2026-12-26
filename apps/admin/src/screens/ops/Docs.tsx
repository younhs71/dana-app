import { useEffect, useState } from 'react'
import { getPolicyDocs, type PolicyDocs } from '../../api/a6'
import { Link } from '../../shell/Link'
import { Head } from '../Head'
import { SortTable } from '../../shell/SortTable'

const STATE_WORD = { published: '게시', draft: '초안', file: '게시(서버 첫 판)' } as const

/**
 * ADM-N10 감사 · 동의: 문서 판(조회) · 다시 동의 대상(P1) — 관리자 와이어프레임 v4.2 ⑩.
 * 문서 판 게시는 판 체계를 하나로 정할 때까지(F-07) 조회만. 동의 문구 판별 사람 수는 실제로 센다(A6 제안 6).
 */
export function Docs({ go }: { go: (to: string) => void }) {
  const [data, setData] = useState<PolicyDocs | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    getPolicyDocs()
      .then(setData)
      .catch(() => setFailed(true))
  }, [])
  const consented = data?.consent.reduce((n, c) => n + c.people, 0) ?? 0
  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="문서 판 · 다시 동의"
        note="10번 감사·동의 · 문서 판 게시 P0 · 다시 동의 대상 P1"
        go={go}
      />
      <div className="a-link-top a-link-row">
        <Link className="a-link" to="/audit/log" go={go}>
          감사 이력 ›
        </Link>
        <Link className="a-link" to="/audit/erased" go={go}>
          지운 사람 ›
        </Link>
      </div>
      {failed && <p className="a-error">문서 판을 받지 못했어요</p>}
      <section className="a-panel" aria-label="문서 판">
        <h2 className="a-h2">문서 판 (조회)</h2>
        <SortTable
          rows={
            data && [
              ...data.docs.map((d) => ({
                key: `${d.kind}-${d.version}`,
                kind: d.kind_word,
                version: d.version,
                effective: d.effective,
                state: d.state === 'file' ? STATE_WORD.file : `${STATE_WORD[d.state]}(${d.state})`,
                changes: d.changes,
                reconsent: d.reconsent_required,
              })),
              ...data.consent.map((c) => ({
                key: `consent-${c.version}`,
                kind: '동의 문구',
                version: c.version,
                effective: '',
                state: `동의 ${c.people}명`,
                changes: '민감정보 · 국외 이전 · 가족 나누기',
                reconsent: false,
              })),
            ]
          }
          cols={[
            { label: '문서', by: (r) => r.kind },
            { label: '판', by: (r) => r.version },
            { label: '시행일', by: (r) => r.effective },
            { label: '상태', by: (r) => r.state },
            { label: '바뀐 부분 요약', by: (r) => r.changes },
            { label: '다시 동의', by: (r) => r.reconsent },
          ]}
        >
          {(r, _i, no) => (
            <tr key={r.key}>
              {no}
              <td>{r.kind}</td>
              <td>{r.version}</td>
              <td>{r.effective || '—'}</td>
              <td>{r.state}</td>
              <td>{r.changes || '—'}</td>
              <td>
                {r.reconsent ? (
                  <>
                    필요 <span className="s-tier">P1</span>
                  </>
                ) : (
                  '—'
                )}
              </td>
            </tr>
          )}
        </SortTable>
      </section>
      <p className="a-note">
        판 번호는 한 체계로: 동의 기록의 문구 판(consent.text_version)이 이 판을 가리켜야 다시 동의 대상을 셀 수 있어요.
        그 전까지 이 화면은 조회만.
      </p>
      <section className="a-panel" aria-label="다시 동의 대상">
        <h2 className="a-h2">
          다시 동의 대상 · 처리방침 다음 판 <span className="s-tier">파일럿 전</span>
        </h2>
        <table className="a-table">
          <thead>
            <tr>
              <th>대상</th>
              <th className="a-num">수</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>지금 판에 동의한 사람</td>
              <td className="a-num">{data ? consented : '—'}</td>
            </tr>
            <tr>
              <td>앱 다시 동의(X14c)에서 동의함</td>
              <td className="a-num">—</td>
            </tr>
            <tr>
              <td>'나중에'로 한 번 미룸(7일)</td>
              <td className="a-num">—</td>
            </tr>
            <tr>
              <td>7일 지나 가족 나누기 · 동기화 멈춤(폰 안에서만 계속)</td>
              <td className="a-num">—</td>
            </tr>
          </tbody>
        </table>
      </section>
      <p className="a-note">
        앱: 다음 실행 때 다시 동의(X14c)에서 바뀐 부분만 보여 줌 · 한 번 7일 미룸 · 그 뒤 동의 전까지 서버 저장
        멈춤(희성님 결정 12/12)
      </p>
    </>
  )
}
