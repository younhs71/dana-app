import { encode } from 'uqr'
import { Capacitor } from '@capacitor/core'
import { useEffect, useState, type ReactNode } from 'react'
import { DanaCore } from '../bridge/core'
import emblem from '../assets/intro/O10_emblem@2x.png'
import { useTestId } from './kit'

/**
 * B2 인트로 공통 부품(와이어프레임 B4 v4.3 · 화면별 디자인 가이드 v4.1 '인트로 머리 + 큰 질문(.ask)').
 * 값은 dana-b4.css 토큰만(intro.css). 화면 안 설계 메모는 넣지 않는다.
 */

/** 큰 질문 머리: 엠블럼 40 + (주황 꼬리표) + 질문 27, 아래 이유 17 */
export function Ask(props: { kicker?: string; q: ReactNode; why?: ReactNode }) {
  return (
    <>
      <div className="ask intro-ask">
        <img className="face" src={emblem} alt="" aria-hidden />
        <div className="grow">
          {props.kicker && <p className="kicker">{props.kicker}</p>}
          <p className="q big">{props.q}</p>
        </div>
      </div>
      {props.why && <p className="why lead">{props.why}</p>}
    </>
  )
}

/** 여남이가 위, 큰 글자가 아래(O00r · O00t · O00x · O03w · O00q) */
export function BigHead(props: { q: ReactNode }) {
  return (
    <div className="released-head">
      <img src={emblem} alt="" aria-hidden />
      <p className="q big">{props.q}</p>
    </div>
  )
}

/** QR 보이기(APP-CMN-11, AQ-06): JS로 만든 SVG. 모서리 3(토큰) */
export function QrBox(props: { text: string }) {
  const id = useTestId('qr')
  const qr = encode(props.text, { ecc: 'M', border: 2 })
  let d = ''
  qr.data.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on) d += `M${x} ${y}h1v1h-1z`
    }),
  )
  return (
    <div className="qr-box" data-testid={id}>
      <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="QR 코드" shapeRendering="crispEdges">
        <path d={d} />
      </svg>
    </div>
  )
}

/** 동그라미 체크(완료 줄 · 동의 줄). 초록 아님 — 먹색(디자인 가이드: 완료 배지만 올리브) */
export function Tick(props: { on: boolean }) {
  return (
    <span className={props.on ? 'tick on' : 'tick'} aria-hidden>
      {props.on && (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3">
          <path d="M5 12l5 5 9-10" />
        </svg>
      )}
    </span>
  )
}

/** 6자리 넣기 칸(OG2 · O03a): 숫자만, 큰 글씨 · 먹색 2px 테두리 */
export function CodeInput(props: {
  value: string
  onChange: (v: string) => void
  label: string
  id?: string
  /** 화면이 열리면 바로 커서(빈칸일 때만) */
  autoFocus?: boolean
}) {
  const id = useTestId('code')
  return (
    <label className="field code-field">
      <input
        id={props.id ?? 'code-input'}
        className="code-input"
        autoFocus={props.autoFocus}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label={props.label}
        data-testid={id}
        maxLength={6}
        placeholder="000000"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      />
    </label>
  )
}

/**
 * 'QR 찍기'에서 돌아왔을 때 안내가 필요한지(D-1226-04). 카메라 화면에서 '뒤로'를 눌러도 Google 스캐너가 취소가 아니라
 * 실패로 돌려주는 폰이 있다(play-services-code-scanner 16.1.0). 카메라가 열렸으면(이 화면이 가려졌으면) 그냥 돌아온 것으로
 * 보고, 카메라가 아예 안 열렸을 때만 알린다.
 */
async function scan(): Promise<{ text?: string; failed: boolean }> {
  let opened = false
  const look = () => {
    if (document.visibilityState === 'hidden') opened = true
  }
  document.addEventListener('visibilitychange', look)
  try {
    const r = await DanaCore.scanQr()
    return { text: r.text, failed: !r.text && !r.cancelled && !opened }
  } catch {
    return { failed: !opened }
  } finally {
    document.removeEventListener('visibilitychange', look)
  }
}

/** 'QR 찍기'(APP-CMN-11): 폰 카메라로 읽는 APK에서만 보인다. 브라우저 · 옛 APK는 번호로 */
/** onError: 못 열었을 때 안내 글, 새로 누르면 빈 글(앞 안내 지우기) */
export function ScanButton(props: { onText: (text: string) => void; onError?: (msg: string) => void }) {
  const id = useTestId('scan')
  const [can, setCan] = useState(false)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    DanaCore.appInfo()
      .then((i) => setCan(Boolean(i.scanQr)))
      .catch(() => undefined)
  }, [])
  if (!can) return null
  return (
    <button
      className="btn scan"
      data-testid={id}
      onClick={async () => {
        props.onError?.('')
        const r = await scan()
        if (r.text) props.onText(r.text)
        else if (r.failed) props.onError?.('QR을 읽지 못했어요. 번호를 넣어 주세요')
      }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
        <rect x="3" y="7" width="18" height="13" rx="3" />
        <path d="M8.5 7l1.5-3h4l1.5 3" />
        <circle cx="12" cy="13.5" r="3.5" />
      </svg>
      QR 찍기
    </button>
  )
}
