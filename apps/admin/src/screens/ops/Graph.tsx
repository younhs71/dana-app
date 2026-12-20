import { useEffect, useState } from 'react'
import { getStaticText } from '../../api/client'
import { Head } from '../Head'

/**
 * 구조 그래프: 온톨로지 생성물(docs/ontology 그래프 html — 데이터 구조 · 약 흐름 · 개념 · 리니지 · 추적)을 틀 안에 보여 준다.
 * 결함 값은 생성할 때의 스냅샷(defects_snapshot.json)이라 실시간이 아니다. 화면 파일은 빌드가 /graph/structure.html로 싣는다.
 * 관리자 응답 머리의 X-Frame-Options가 DENY라 주소로 넣지 않고, 받아서 srcdoc로 넣는다(스크립트만 허용한 샌드박스).
 */
export function Graph({ go }: { go: (to: string) => void }) {
  const [html, setHtml] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    getStaticText('/graph/structure.html')
      .then((t) => live && setHtml(t))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])
  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="구조 그래프"
        note="데이터 구조 · 약 흐름 · 개념 · 리니지 · 추적 · 결함 값은 만든 때의 스냅샷"
        go={go}
      />
      {failed && (
        <div className="a-card" role="alert">
          <span className="a-sub">그림을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</span>
        </div>
      )}
      {!failed && html === null && (
        <div className="a-card" role="status">
          <span className="a-sub">그림을 불러오는 중이에요.</span>
        </div>
      )}
      {html !== null && <iframe className="a-graph-frame" title="구조 그래프" sandbox="allow-scripts" srcDoc={html} />}
    </>
  )
}
