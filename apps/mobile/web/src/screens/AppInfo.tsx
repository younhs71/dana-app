import { useEffect, useState, type ReactElement } from 'react'
import { hhmm } from '../app/time'
import { nowDate } from '../app/clock'
import { DanaCore } from '../bridge/core'
import { DOC_TITLE, loadDoc, type DocKind, type LegalDoc } from '../data/legal'
import { appFeatures, freshFeatures } from '../data/localPrefs'
import { phoneWords } from '../ui/phoneWords'
import { markUpdateRequired, openDownload, shareLink, versionNeedsUpdate } from '../data/update'
import { useNewNative, newNative } from '../data/updateNotice'
import licenses from '../data/licenses.json'
import { useBack } from '../ui/back'
import { Choice, ICONS, Next, Screen } from '../ui/kit'
import { Say } from '../ui/yeonami'

/** I-042 이 화면 묶음을 만든 커밋(7자리). CI가 VITE_COMMIT으로 넣는다 */
const COMMIT = String(import.meta.env.VITE_COMMIT ?? '').slice(0, 7)
const WEB_VERSION = Number(import.meta.env.VITE_WEB_VERSION || 0)

type Info = Awaited<ReturnType<typeof appFeatures>>

/**
 * X14 앱 정보(FR-PLT-005): 앱 판 · 화면 판 · 연결 판, 업데이트 확인, 처리방침 · 약관 · 라이선스(X14b).
 * 더 새 APK가 공개돼 있으면 '새 앱이 나왔어요 · 받기'(명세 v4.87). 안내 줄을 ×로 닫았어도 여기서는 보인다.
 * 새 화면 판 → 받아 두고 '다시 열기' / 새 앱 판 → 설치 안내 / 최신 → '최신이에요 · 확인 시각'.
 */
export function AppInfo(props: { onBack: () => void; doc: (kind: DocKind | 'licenses') => void }) {
  const [info, setInfo] = useState<Info>(null)
  const [state, setState] = useState<
    | { k: 'idle' }
    | { k: 'busy' }
    | { k: 'latest'; at: string }
    | { k: 'web'; v: number }
    | { k: 'native' }
    | { k: 'app' }
    | { k: 'fail' }
  >({ k: 'idle' })
  const fresh = useNewNative()
  useEffect(() => {
    freshFeatures().then(setInfo)
  }, [])
  async function check() {
    setState({ k: 'busy' })
    if (!info?.update) {
      // 브라우저(개발) · 옛 APK: 화면 묶음은 앱을 켤 때 받아요
      setState(newNative() ? { k: 'app' } : { k: 'latest', at: hhmm(nowDate().toISOString()) })
      return
    }
    try {
      const r = await DanaCore.checkUpdate()
      // D-107: 426은 연결 문제가 아니라 업데이트 필요 — X14a
      if (r.updateRequired) return markUpdateRequired()
      if (r.updateNative) return setState({ k: 'native' })
      // 공개된 새 APK가 있는지는 화면 쪽 판 확인이 알려 준다
      await versionNeedsUpdate()
      if (newNative()) setState({ k: 'app' })
      else if (r.pending > r.web) setState({ k: 'web', v: r.pending })
      else setState({ k: 'latest', at: hhmm(nowDate().toISOString()) })
    } catch {
      // 옛 APK(426을 오류로 돌려줌): 화면 쪽 판 확인으로 한 번 더 — 426이면 X14a
      if (await versionNeedsUpdate()) return markUpdateRequired()
      setState({ k: 'fail' })
    }
  }
  const web = info ? info.web : WEB_VERSION
  return (
    <Screen id="X14" title="앱 정보" onBack={props.onBack}>
      <div className="card" data-testid="X14-versions">
        <div className="row">
          <span className="grow">앱 판</span>
          <strong>{info ? `0.1.${info.native}` : '브라우저'}</strong>
        </div>
        <div className="row">
          <span className="grow">화면 판</span>
          <strong>
            {web ? `${web}` : phoneWords().inApp}
            {COMMIT ? ` · ${web ? 'web' : ''} ${COMMIT}`.replace('  ', ' ') : ''}
          </strong>
        </div>
        <div className="row">
          <span className="grow">연결 판</span>
          <strong>{info ? info.bridge : '-'}</strong>
        </div>
      </div>
      <button className="btn answer" data-testid="X14-check" disabled={state.k === 'busy'} onClick={() => void check()}>
        {state.k === 'busy' ? '확인하는 중…' : '업데이트 확인'}
      </button>
      {state.k === 'latest' && (
        <p className="notice" role="status" data-testid="X14-latest">
          최신이에요 · {state.at} 확인
        </p>
      )}
      {state.k === 'web' && (
        <div className="notice-band prep" role="status">
          <strong>새 화면을 받았어요</strong>
          <span className="sub">다시 열면 바로 바뀌어요. 기록은 그대로예요</span>
          <button className="btn primary" data-testid="X14-restart" onClick={() => void DanaCore.restart()}>
            다시 열기
          </button>
        </div>
      )}
      {state.k === 'app' && fresh && (
        <div className="notice-band prep" role="status" data-testid="X14-newapp">
          <strong>새 앱이 나왔어요</strong>
          <span className="sub">
            새 앱 판 {fresh.name}
            {info ? ` · 지금 0.1.${info.native}` : ''}
          </span>
          <span className="sub">지금 앱을 지우지 말고 그대로 설치하면 기록이 남아요</span>
          <button className="btn primary" data-testid="X14-download" onClick={() => openDownload()}>
            받기
          </button>
        </div>
      )}
      {state.k === 'native' && (
        <div className="notice-band prep" role="status">
          <strong>새 앱 판이 있어요</strong>
          <span className="sub">{phoneWords().newApp}</span>
        </div>
      )}
      {state.k === 'fail' && <p className="notice">인터넷에 연결되면 다시 눌러 주세요</p>}
      <p className="section">문서</p>
      <div className="group">
        <Choice chev icon={ICONS.doc} title="개인정보 처리방침" testid="privacy" onClick={() => props.doc('privacy')} />
        <Choice chev icon={ICONS.doc} title="이용약관" testid="terms" onClick={() => props.doc('terms')} />
        <Choice
          chev
          icon={ICONS.doc}
          title="오픈소스 라이선스"
          testid="licenses"
          onClick={() => props.doc('licenses')}
        />
      </div>
    </Screen>
  )
}

/** D-108: 서버 문서의 # · ## 제목과 - 목록을 글 모양으로(기호는 보이지 않게). 그 밖의 줄은 문단 */
export function LegalText(props: { body: string }) {
  const out: ReactElement[] = []
  let list: string[] = []
  const flush = () => {
    if (!list.length) return
    const items = list
    out.push(
      <ul key={`u${out.length}`}>
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>,
    )
    list = []
  }
  for (const raw of props.body.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('- ')) {
      list.push(line.slice(2))
      continue
    }
    flush()
    if (!line) continue
    if (line.startsWith('## ')) out.push(<h3 key={out.length}>{line.slice(3)}</h3>)
    else if (line.startsWith('# ')) out.push(<h2 key={out.length}>{line.slice(2)}</h2>)
    else out.push(<p key={out.length}>{line.replace(/^>\s*/, '')}</p>)
  }
  flush()
  return <>{out}</>
}

/** X14b 처리방침 · 약관 · 라이선스: 제목 · 판 · 시행일 · 본문. 연결이 없으면 마지막으로 받은 판 */
export function LegalView(props: { kind: DocKind | 'licenses'; onBack: () => void }) {
  const [doc, setDoc] = useState<LegalDoc | null>(null)
  const [offline, setOffline] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (props.kind === 'licenses') return
    let live = true
    loadDoc(props.kind).then((r) => {
      if (!live) return
      setDoc(r.doc)
      setOffline(r.offline)
      setReady(true)
    })
    return () => {
      live = false
    }
  }, [props.kind])
  if (props.kind === 'licenses')
    return (
      <Screen id="X14b" title="오픈소스 라이선스" onBack={props.onBack}>
        <p className="sub">다나가 쓰는 공개 소프트웨어 · 글꼴과 그 라이선스예요</p>
        <div className="group">
          {licenses.map((l) => (
            <div key={l.name} className="row place-row">
              <span className="grow">
                <strong>
                  {l.name}
                  {l.version ? ` ${l.version}` : ''}
                </strong>
                <small className="sub" style={{ display: 'block' }}>
                  {l.where} · {l.license}
                </small>
              </span>
            </div>
          ))}
        </div>
      </Screen>
    )
  return (
    <Screen id="X14b" title={DOC_TITLE[props.kind]} onBack={props.onBack}>
      {!ready && <p className="sub">받아 오는 중…</p>}
      {ready && !doc && <p className="notice">인터넷에 연결되면 받아 올게요</p>}
      {doc && (
        <>
          <p className="sub" data-testid="X14b-meta">
            {doc.version} 판{doc.effective ? ` · ${doc.effective} 시행` : ''}
            {offline ? ' · 마지막으로 받은 판' : ''}
          </p>
          <div className="card legal-body" data-testid="X14b-body">
            <LegalText body={doc.body} />
          </div>
        </>
      )}
    </Screen>
  )
}

/**
 * X14a 업데이트가 필요해요(서버 426 · 최소 앱 판 미만): 어느 화면에서든 이 화면, 뒤로 없음.
 * 약 알람은 폰에서 그대로 울리고 기록은 폰에 두었다가 업데이트 뒤 보낸다.
 */
export function UpdateRequired(props: { open?: (url: string) => void } = {}) {
  // 폰 뒤로 버튼으로 이 화면을 넘기지 않는다(앱만 뒤로 감)
  useBack(() => false, 3)
  const [note, setNote] = useState('')
  async function update() {
    const info = await appFeatures()
    if (info?.update) {
      const r = await DanaCore.checkUpdate().catch(() => null)
      if (r && !r.updateNative && r.pending > r.web) return DanaCore.restart()
    }
    // 화면 묶음으로 안 풀리면 받는 곳(/download)을 폰 브라우저로(화면명세 v4.9 X14a). 아이폰은 TestFlight 앱
    setNote(phoneWords().opening)
    openDownload(props.open)
  }
  return (
    <Screen id="X14a" title="업데이트">
      <Say>새 판으로 바꿔야 가족과 기록을 계속 나눌 수 있어요</Say>
      <div className="notice-band prep" role="status">
        <strong>앱을 업데이트해 주세요</strong>
        <span className="sub">그동안에도 약 알람은 울리고, 적은 기록은 이 폰에 두었다가 업데이트한 뒤 보내요</span>
      </div>
      <button className="btn primary" data-testid="X14a-update" onClick={() => void update()}>
        업데이트하기
      </button>
      {note && <p className="notice">{note}</p>}
    </Screen>
  )
}

/**
 * X15 앱 추천하기(FR-PLT-009, 명세 v4.21 일반초대): 정해진 소개 글(B4 v4.17 그대로) + `/download?k=g` 링크.
 * 이름 · 병 · 기록 없음, 보상 없음. 가족초대(`/i/`)와 섞지 않는다 — 받는 사람은 일반 신규 인트로(O00부터)
 */
export function recommendText(link: string) {
  return `아픈 사람과 가족이 약과 몸 상태를 같이 챙기는 앱, 다나예요. 약 시간에 알려 주고 기록을 가족과 같이 볼 수 있어요.\n${link}`
}

export function Recommend(props: { onBack: () => void }) {
  const [info, setInfo] = useState<Info>(null)
  const [note, setNote] = useState('')
  useEffect(() => {
    appFeatures().then(setInfo)
  }, [])
  const text = recommendText(shareLink(info?.storeUrl))
  async function share() {
    setNote('')
    if (info?.shareText) {
      await DanaCore.shareText({ text }).catch(() => setNote('공유하지 못했어요. 다시 눌러 주세요'))
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      setNote('글을 복사했어요. 보낼 곳에 붙여 넣어 주세요')
    } catch {
      setNote('이 폰에서는 공유할 수 없어요')
    }
  }
  return (
    <Screen
      id="X15"
      title="앱 추천하기"
      onBack={props.onBack}
      footer={<Next label="공유하기" testid="share" onClick={() => share()} />}
    >
      <p className="sub">이렇게 보내져요</p>
      <div className="card" data-testid="X15-preview" style={{ whiteSpace: 'pre-wrap' }}>
        {text}
      </div>
      <p className="sub">이름 · 병 · 기록은 들어가지 않아요. 보상은 없어요.</p>
      {note && <p className="notice">{note}</p>}
    </Screen>
  )
}
