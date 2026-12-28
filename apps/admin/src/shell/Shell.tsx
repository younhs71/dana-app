import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AdminApiError, getMe, type Me } from '../api/client'
import { menuOf } from '../data/menu'
import { Deploy } from '../screens/Deploy'
import { DeviceAction } from '../screens/DeviceAction'
import { DrugMatch, DrugSync } from '../screens/DrugMatch'
import { EventTrace } from '../screens/EventTrace'
import { History } from '../screens/History'
import { OcrFix } from '../screens/OcrFix'
import { Household, Households } from '../screens/Household'
import { Status } from '../screens/Status'
import { ScenarioTest } from '../screens/ScenarioTest'
import { Builder } from '../screens/studio/Builder'
import { Campaign } from '../screens/studio/Campaign'
import { DayMap } from '../screens/studio/DayMap'
import { Simulator } from '../screens/studio/Simulator'
import { Support } from '../screens/Support'
import { Transfers } from '../screens/Transfers'
import { Audit } from '../screens/ops/Audit'
import { Banners } from '../screens/ops/Banners'
import { Config } from '../screens/ops/Config'
import { Docs } from '../screens/ops/Docs'
import { Erased } from '../screens/ops/Erased'
import { Messages } from '../screens/ops/Messages'
import { Notices } from '../screens/ops/Notices'
import { Graph } from '../screens/ops/Graph'
import { Conditions } from '../screens/community/Conditions'
import { Codes } from '../screens/community/Codes'
import { Words } from '../screens/community/Words'
import { Today } from '../screens/community/Today'
import { Groups } from '../screens/community/Groups'
import { Watch } from '../screens/community/Watch'
import { Cases } from '../screens/community/Cases'
import { Guide } from '../screens/community/Guide'
import { Picked } from '../screens/community/Picked'
import { Stickers } from '../screens/community/Stickers'
import { Nav } from './Nav'

/** 주소 → 화면(A1: 상태판 · 실행 이력 · 사건 · 조치, A2: 대화 스튜디오, A3: 가족 · 기기 · 옮기기, A4: 문의함 · 자주 묻는 질문, A5: 약 · OCR · 배포, A6: 감사 · 문서 판 · 설정 · 메시지 · 공지 · 배너). 아직 없는 화면은 null(틀의 제목만) */
export function routeOf(path: string, go: (to: string) => void): ReactNode {
  const [pathname, query = ''] = path.split('?')
  const params = new URLSearchParams(query)
  const parts = pathname.split('/').filter(Boolean)
  if (parts.length === 0) return <Status go={go} />
  if (parts[0] === 'history' && parts.length === 1) return <History go={go} />
  if (parts[0] === 'history' && parts[1] === 'events' && parts[2]) {
    const from = params.get('from')
    const src = from === 'status' || from === 'household' ? from : 'history'
    return <EventTrace key={parts[2]} id={decodeURIComponent(parts[2])} from={src} go={go} />
  }
  if (parts[0] === 'audit' && parts[1] === 'devices' && parts[2])
    return <DeviceAction key={parts[2]} id={decodeURIComponent(parts[2])} eventId={params.get('event')} go={go} />
  // A6 감사 · 동의(⑩ 문서 판 · 감사 이력) · 코드 · 설정값(⑪) · 메시지(⑫) · 공지(⑬) · 배너(⑭)
  if (parts[0] === 'audit' && parts.length === 1) return <Docs go={go} />
  if (parts[0] === 'audit' && parts[1] === 'log') return <Audit go={go} />
  if (parts[0] === 'audit' && parts[1] === 'erased') return <Erased go={go} />
  if (parts[0] === 'config') return <Config go={go} />
  if (parts[0] === 'messages') return <Messages go={go} />
  if (parts[0] === 'notices') return <Notices go={go} />
  if (parts[0] === 'banners') return <Banners go={go} />
  if (parts[0] === 'graph') return <Graph go={go} />
  // 모임: CMAH 운영 한 장 · CMA5 모임 · CMA2 살펴보기 · CMA1 검토 · CMA4 안내 · CMA6 고른 글 · CMA7 이모티콘 · CMA3 병 목록 · CMAC 병 이름과 코드 잇기 · CMA8 금칙어 · 설정값
  if (parts[0] === 'community') {
    if (parts[1] === 'guard') return <Words go={go} />
    if (parts[1] === 'codes') return <Codes id={parts[2] ?? null} go={go} />
    if (parts[1] === 'today') return <Today go={go} />
    if (parts[1] === 'groups') return <Groups go={go} />
    if (parts[1] === 'watch') return <Watch key={parts[2] ?? ''} room={parts[2] ?? null} go={go} />
    if (parts[1] === 'cases') return <Cases id={parts[2] ?? null} go={go} />
    if (parts[1] === 'notices') return <Guide go={go} />
    if (parts[1] === 'picked') return <Picked go={go} />
    if (parts[1] === 'stickers') return <Stickers go={go} />
    return <Conditions go={go} />
  }
  if (parts[0] === 'support') return <Support path={pathname} go={go} />
  // A2 대화 스튜디오: S1 지도 · S2 빌더(목록 · 한 장) · S3 시뮬레이터 · S4 캠페인 · ①-4 SC10 재시험
  if (parts[0] === 'studio') {
    if (parts[1] === 'scenarios') return <Builder key={parts[2] ?? ''} code={parts[2] ?? null} go={go} />
    if (parts[1] === 'sim') return <Simulator key={params.get('code') ?? ''} code={params.get('code')} go={go} />
    if (parts[1] === 'campaigns') return <Campaign go={go} />
    if (parts[1] === 'retest') return <ScenarioTest go={go} />
    return <DayMap key={params.get('household') ?? ''} household={params.get('household')} go={go} />
  }
  // A5 약 · OCR · 배포: ②-2 약 찾기 시험(/drugs) · 수집 이력 · ②-3 교정표(/drugs/fix) · ②-4 배포(/deploy)
  if (parts[0] === 'drugs') {
    if (parts[1] === 'fix') return <OcrFix go={go} />
    if (parts[1] === 'sync') return <DrugSync go={go} />
    return <DrugMatch go={go} />
  }
  if (parts[0] === 'deploy') return <Deploy go={go} />
  if (parts[0] === 'family' && parts.length === 1) return <Households key={query} q={params.get('q') ?? ''} go={go} />
  if (parts[0] === 'family' && parts[2] === 'transfers')
    return <Transfers key={parts[1]} alias={decodeURIComponent(parts[1]).toUpperCase()} go={go} />
  if (parts[0] === 'family' && parts[1])
    return <Household key={parts[1]} alias={decodeURIComponent(parts[1]).toUpperCase()} go={go} />
  return null
}

type Gate = { kind: 'loading' } | { kind: 'ok'; me: Me } | { kind: 'denied'; status: number } | { kind: 'error' }

/** 틀(ADM-CMN-01): 들어오면 /me로 신원을 확인하고, 메뉴 + 본문. 화면 본문은 묶음 A1~A6에서 채운다 */
export function Shell() {
  const [path, setPath] = useState(() => window.location.pathname + window.location.search)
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
    const back = () => setPath(window.location.pathname + window.location.search)
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])

  const go = useCallback((to: string) => {
    if (to !== window.location.pathname + window.location.search + window.location.hash)
      window.history.pushState(null, '', to)
    const [pathAndQuery, hash] = to.split('#')
    setPath(pathAndQuery || '/')
    if (hash) setTimeout(() => document.getElementById(hash)?.scrollIntoView(), 0)
    else window.scrollTo(0, 0)
  }, [])

  const pathname = path.split('?')[0]
  const current = menuOf(pathname)
  const me = gate.kind === 'ok' ? gate.me : null
  const screen = gate.kind === 'ok' ? routeOf(path, go) : null

  return (
    <div className="a-shell">
      <Nav current={current} me={me} go={go} />
      <main className="a-main">
        {screen ?? (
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
