import { useCallback, useEffect, useState } from 'react'
import { AdminApiError, getMe, type Me } from '../api/client'
import { menuOf } from '../data/menu'
import { Support } from '../screens/Support'
import { Nav } from './Nav'

/** 메뉴별 화면(묶음마다 더함). 화면이 있으면 머리(제목 · 탭)도 화면이 그린다 */
const SCREENS: Record<string, (p: { path: string; go: (to: string) => void }) => React.ReactNode> = {
  support: Support,
}

type Gate = { kind: 'loading' } | { kind: 'ok'; me: Me } | { kind: 'denied'; status: number } | { kind: 'error' }

/** 틀(ADM-CMN-01): 들어오면 /me로 신원을 확인하고, 메뉴 + 본문. 화면 본문은 묶음 A1~A6에서 채운다 */
export function Shell() {
  const [path, setPath] = useState(() => window.location.pathname)
  const [gate, setGate] = useState<Gate>({ kind: 'loading' })
  const [waking, setWaking] = useState(false)

  useEffect(() => {
    let live = true
    getMe(setWaking)
      .then((me) => live && setGate({ kind: 'ok', me }))
      .catch((e: unknown) => {
        if (!live) return
        if (e instanceof AdminApiError && (e.info.status === 401 || e.info.status === 403))
          setGate({ kind: 'denied', status: e.info.status })
        else setGate({ kind: 'error' })
      })
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    const back = () => setPath(window.location.pathname)
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])

  const go = useCallback((to: string) => {
    if (to !== window.location.pathname) window.history.pushState(null, '', to)
    setPath(to)
  }, [])

  const current = menuOf(path)
  const me = gate.kind === 'ok' ? gate.me : null
  const Screen = gate.kind === 'ok' ? SCREENS[current.key] : undefined

  return (
    <div className="a-shell">
      <Nav current={current} me={me} go={go} />
      <main className="a-main">
        {Screen ? (
          <Screen path={path} go={go} />
        ) : (
          <header className="a-head">
            <div className="a-head-text">
              <h1 className="a-h1">{current.title}</h1>
            </div>
          </header>
        )}
        {waking && gate.kind === 'loading' && (
          <div className="a-wake" role="status">
            서버를 깨우는 중이에요. 처음 열 때 1~2분 걸릴 수 있어요.
          </div>
        )}
        {gate.kind === 'denied' && (
          <div className="a-card a-deny" role="alert">
            <span className="a-deny-title">들어갈 수 없어요</span>
            <span className="a-sub">
              {gate.status === 401
                ? '관리자 로그인이 확인되지 않았어요. dana-admin 주소로 다시 열어 주세요.'
                : '관리자 명단에 없는 계정이에요. 운영 책임자에게 명단 추가를 요청해 주세요.'}
            </span>
          </div>
        )}
        {gate.kind === 'error' && (
          <div className="a-card a-deny" role="alert">
            <span className="a-deny-title">서버에 닿지 않아요</span>
            <span className="a-sub">잠시 뒤 새로고침해 주세요.</span>
          </div>
        )}
      </main>
    </div>
  )
}
