import { useEffect, useState } from 'react'
import { getErased, type ErasedRow } from '../../api/a6'
import { mdhm } from '../../data/format'
import { SortTable, time } from '../../shell/SortTable'
import { Head } from '../Head'

/**
 * ADM-ERASED 지운 사람(화면명세 v4.81 규칙, 희성님 12/26 '목록만'): 지운 때 · 지운 폰 · 방법 · 완전히 지울 때.
 * 약과 기록 내용, 되살리기 버튼은 없다.
 */
export function Erased({ go }: { go: (to: string) => void }) {
  const [rows, setRows] = useState<ErasedRow[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    getErased()
      .then((r) => live && setRows(r.items))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])
  return (
    <>
      <Head
        back={{ label: '문서 판 · 다시 동의', path: '/audit' }}
        title="지운 사람"
        note="앱/프로필 초기화 · 오래 안 쓴 기록 · 되살릴 수 없음"
        go={go}
      />
      {failed && <p className="a-error">지운 사람 목록을 받지 못했어요</p>}
      <section className="a-panel" aria-label="지운 사람">
        <h2 className="a-h2">지운 사람 · {rows?.length ?? 0}명</h2>
        <SortTable
          rows={rows}
          cols={[
            { label: '지운 때', by: (r) => time(r.erased_at) },
            { label: '사람', by: (r) => r.person },
            { label: '지운 폰', by: (r) => r.device },
            { label: '방법', by: (r) => r.method_word },
            { label: '완전히 지울 때', by: (r) => time(r.purge_after) },
          ]}
          status={(r) => (r.purged_at ? '완전히 지움' : '서버에 가려 둠')}
          empty="지운 사람이 없어요"
          emptyClass="a-empty"
        >
          {(r, _i, no) => (
            <tr key={r.person + r.erased_at}>
              {no}
              <td>{mdhm(r.erased_at)}</td>
              <td className="a-mono">{r.person}</td>
              <td className="a-mono">{r.device ?? '—'}</td>
              <td>{r.method_word}</td>
              <td>{r.purged_at ? `${mdhm(r.purged_at)} 지움` : mdhm(r.purge_after)}</td>
            </tr>
          )}
        </SortTable>
      </section>
    </>
  )
}
