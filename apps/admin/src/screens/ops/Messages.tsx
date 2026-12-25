import { useEffect, useState } from 'react'
import { getMessages, type MessageRow } from '../../api/a6'
import { Head } from '../Head'
import { SortTable } from '../../shell/SortTable'

/**
 * ADM-N12 오류 · 안내 메시지(조회 P0 · 편집 P1) — 관리자 와이어프레임 v4.2 ⑫.
 * 코드 줄은 서버 errors.py에서 자동(새 코드가 생기면 자동 줄), 7일 건수는 실제로 센 값(A6 제안 3). 관리자 웹 코드(ADM)는 세지 않음.
 */
export function Messages({ go }: { go: (to: string) => void }) {
  const [items, setItems] = useState<MessageRow[] | null>(null)
  const [areas, setAreas] = useState<Record<string, string>>({})
  const [area, setArea] = useState('')
  const [server5xx, setServer5xx] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    getMessages()
      .then((r) => {
        setItems(r.items)
        setAreas(r.areas)
        setServer5xx(r.server_5xx_7d)
      })
      .catch(() => setFailed(true))
  }, [])
  const shown = (items ?? []).filter((m) => !area || m.area === area)
  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="오류 · 안내 메시지"
        note="12번 · 조회 P0 · 편집 P1 · 영역 COM · DEV · APP · FAM · SYN · SUP (IX-13)"
        go={go}
      />
      {failed && <p className="a-error">메시지 사전을 받지 못했어요</p>}
      <section className="a-panel" aria-label="메시지 사전">
        <div className="a-panel-head">
          <h2 className="a-h2">메시지 사전 (최근 7일 건수)</h2>
          <label className="a-field a-field-row">
            영역
            <select className="a-select" value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">모두</option>
              {Object.entries(areas).map(([k, w]) => (
                <option key={k} value={k}>
                  {k} {w}
                </option>
              ))}
            </select>
          </label>
        </div>
        <SortTable
          rows={shown}
          cols={[
            { label: '코드', by: (m) => m.code },
            { label: '뜻', by: (m) => m.meaning },
            { label: '앱 화면 · 문구', by: (m) => m.app_text },
            { label: '7일 건수', by: (m) => m.count_7d, className: 'a-num' },
          ]}
        >
          {(m, _i, no) => (
            <tr key={m.code}>
              {no}
              <td>
                <span className="a-mono">{m.code}</span> {m.new && <span className="s-tier">새로 · {m.new}</span>}
              </td>
              <td>{m.meaning}</td>
              <td>{m.app_text || '—'}</td>
              <td className="a-num">{m.count_7d ?? '—'}</td>
            </tr>
          )}
        </SortTable>
      </section>
      <p className="a-note">
        한 번 쓴 코드의 뜻은 바꾸지 않아요. 문구 고치기는 P1(초안 → 미리보기 → 승인 → 발행). 서버 오류(5xx)는 따로 7일{' '}
        {server5xx ?? '—'}건(상태판).
      </p>
    </>
  )
}
