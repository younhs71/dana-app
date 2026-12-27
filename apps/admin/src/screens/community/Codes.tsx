import { useEffect, useState } from 'react'
import { getCodes, getLists, setCode, type Codes as CodesOf, type Lists, type RefCode } from '../../api/community'
import { SortTable } from '../../shell/SortTable'
import { Head } from '../Head'
import { Said } from './Said'
import { useAct } from './shared'

const SOURCE = { disease: '질병 코드', rare: '희귀질환' } as const
const GRADE = ['', '첫째', '둘째', '셋째']

/**
 * ADM-CMAC 병 이름과 코드 잇기(관리자 와이어프레임 v4.4 CMAC). 이름이 비슷한 코드는 후보로만 보이고,
 * 잇고 떼는 것은 사람이 누른다. 기준 표는 공공 파일을 스크립트로 싣고 여기서 고치지 않는다.
 */
export function Codes({ id, go }: { id: string | null; go: (to: string) => void }) {
  const [lists, setLists] = useState<Lists | null>(null)
  const [codes, setCodes] = useState<CodesOf | null>(null)
  const [only, setOnly] = useState(true)
  const [failed, setFailed] = useState(false)
  const { busy, msg, error, act, clear } = useAct<CodesOf & { lists: Lists }>((r) => {
    setCodes(r)
    setLists(r.lists)
  })
  useEffect(() => {
    getLists()
      .then(setLists)
      .catch(() => setFailed(true))
  }, [])
  useEffect(() => {
    if (!id) return
    let on = true
    getCodes(id)
      .then((r) => on && setCodes(r))
      .catch(() => on && setFailed(true))
    return () => {
      on = false
    }
  }, [id])
  const pick = (cid: string) => {
    clear()
    setCodes(null)
    go(`/community/codes/${encodeURIComponent(cid)}`)
  }
  const now = lists?.conditions.find((c) => c.id === id)
  // 고른 병은 이은 뒤에도 목록에 남긴다
  const rows = lists?.conditions.filter((c) => !c.merged_into && (!only || !c.codes || c.id === id))
  const grade = (c: { first_by_code: boolean; grade: number | null }) =>
    c.first_by_code ? '첫째 · 코드' : c.grade ? GRADE[c.grade] : '—'
  const row = (c: RefCode, on: boolean) => (
    <tr key={`${c.source}-${c.code}`}>
      <td>{SOURCE[c.source]}</td>
      <td>{c.source === 'rare' ? '—' : c.code}</td>
      <td>{c.gone ? '새 기준 표에 없는 코드예요' : c.name}</td>
      <td>{c.source === 'rare' || c.special ? '첫째' : '—'}</td>
      <td>
        <button
          type="button"
          className="a-link a-link-btn"
          aria-label={`${c.name || c.code} ${on ? '떼기' : '잇기'}`}
          disabled={busy}
          onClick={() => id && act(() => setCode(id, c, !on), on ? '뗐어요.' : '이었어요.')}
        >
          {on ? '떼기' : '잇기'}
        </button>
      </td>
    </tr>
  )
  const table = (label: string, list: RefCode[], on: boolean, empty: string) => (
    <>
      <h3 className="a-h2">{label}</h3>
      {list.length === 0 ? (
        <p className="a-note">{empty}</p>
      ) : (
        <table className="a-table" aria-label={label}>
          <thead>
            <tr>
              <th>기준 표</th>
              <th>코드</th>
              <th>이름</th>
              <th>등급</th>
              <th>{on ? '떼기' : '잇기'}</th>
            </tr>
          </thead>
          <tbody>{list.map((c) => row(c, on))}</tbody>
        </table>
      )}
    </>
  )
  return (
    <>
      <Head
        back={{ label: '병 목록', path: '/community' }}
        title="병 이름과 코드 잇기"
        note="비슷한 코드는 후보예요. 맞는지 보고 사람이 이어요"
        go={go}
      />
      {failed && (
        <p className="a-error" role="alert">
          목록을 받지 못했어요
        </p>
      )}
      {lists && (
        <p className="a-note">
          {(['disease', 'rare'] as const)
            .map((s) => {
              const r = lists.refs[s]
              return `${SOURCE[s]} ${r.rows ? `${r.rows.toLocaleString('ko-KR')}개(${r.date})` : '아직 안 실음'}`
            })
            .join(' · ')}
        </p>
      )}
      <div className="a-cols">
        <section className="a-panel a-col" aria-label="병 이름">
          <label>
            <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> 안 이어진 것만 보기
          </label>
          <SortTable
            rows={rows}
            cols={[
              { label: '병 이름', by: (c) => c.name },
              { label: '이어진 코드', by: (c) => c.codes },
              { label: '등급', by: grade },
            ]}
            empty="모두 이어졌어요"
            emptyClass="a-empty"
          >
            {(c, _i, no) => (
              <tr key={c.id} aria-selected={c.id === id}>
                {no}
                <td>
                  <button type="button" className="a-link a-link-btn" onClick={() => pick(c.id)}>
                    {c.name}
                  </button>
                </td>
                <td>{c.codes}개</td>
                <td>{grade(c)}</td>
              </tr>
            )}
          </SortTable>
        </section>
        <section className="a-panel a-col" aria-label="코드">
          {now ? (
            <>
              <h2 className="a-h2">{now.name}</h2>
              <p className="a-note">등급 {grade(now)}</p>
              {codes && table('이어진 코드', codes.linked, true, '아직 이어진 코드가 없어요')}
              {codes && table('비슷한 코드', codes.candidates, false, '이름이 비슷한 코드가 없어요')}
            </>
          ) : (
            <p className="a-note">왼쪽에서 병 이름을 골라 주세요</p>
          )}
          <Said msg={msg} error={error} />
        </section>
      </div>
    </>
  )
}
