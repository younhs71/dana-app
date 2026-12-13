import { useEffect, useState } from 'react'
import { getPolicyDocs, type PolicyDocs } from '../../api/a6'
import { Link } from '../../shell/Link'
import { Head } from '../Head'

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
        note="10번 감사·동의 · 문서 판 게시 P0 · 다시 동의 대상 P1 (AQ-11)"
        go={go}
      />
      <Link className="a-link a-link-top" to="/audit/log" go={go}>
        감사 이력 ›
      </Link>
      {failed && <p className="a-error">문서 판을 받지 못했어요</p>}
      <section className="a-panel" aria-label="문서 판">
        <h2 className="a-h2">문서 판 (조회)</h2>
        <table className="a-table">
          <thead>
            <tr>
              <th>문서</th>
              <th>판</th>
              <th>시행일</th>
              <th>상태</th>
              <th>바뀐 부분 요약</th>
              <th>다시 동의</th>
            </tr>
          </thead>
          <tbody>
            {data?.docs.map((d) => (
              <tr key={`${d.kind}-${d.version}`}>
                <td>{d.kind_word}</td>
                <td>{d.version}</td>
                <td>{d.effective || '—'}</td>
                <td>{STATE_WORD[d.state]}</td>
                <td>{d.changes || '—'}</td>
                <td>
                  {d.reconsent_required ? (
                    <>
                      필요 <span className="s-tier">P1</span>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
            {data?.consent.map((c) => (
              <tr key={`consent-${c.version}`}>
                <td>동의 문구</td>
                <td>{c.version}</td>
                <td>—</td>
                <td>동의 {c.people}명</td>
                <td>민감정보 · 국외 이전 · 가족 나누기</td>
                <td>—</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="a-note">
        판 번호는 한 체계로(수정 리스트 F-07): consent.text_version이 이 판을 가리켜야 다시 동의 대상을 셀 수 있어요. 그
        전까지 이 화면은 조회만.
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
              <td>앱 X14c에서 동의함</td>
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
        앱: 다음 실행 때 X14c 바뀐 부분만 보여 줌 · 한 번 7일 미룸 · 그 뒤 동의 전까지 서버 저장 멈춤(희성님 결정 12/12)
      </p>
    </>
  )
}
