import { useEffect, useState } from 'react'
import { josa } from '../app/josa'
import { DanaCore } from '../bridge/core'
import { openDownload } from '../data/update'
import { hideNewApp, useNewNative, useUpdateKind } from '../data/updateNotice'

const DOWN = 'M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14'
const TURN = 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4h-4'

function Icon(props: { d: string }) {
  return (
    <svg
      className="home-ico"
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={props.d} />
    </svg>
  )
}

/**
 * H1u · H1w · C7u 새 앱 · 새 화면 안내 한 줄(명세 v4.87). 앱을 막지 않는다.
 * still(홈): 보고 있는 동안 갑자기 끼어들어 약 버튼을 밀지 않게, 홈을 열거나 앱으로 돌아올 때만 새로 띄운다.
 */
export function UpdateLine(props: { still?: boolean }) {
  const kind = useUpdateKind()
  const [open, setOpen] = useState(!props.still || kind !== null)
  useEffect(() => {
    if (open) return
    const back = () => {
      if (document.visibilityState === 'visible' && kind) setOpen(true)
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [open, kind])
  if (!open || !kind) return null
  const app = kind === 'app'
  return (
    <div className="update-line" role="status" data-testid={app ? 'update-app' : 'update-web'}>
      <button className="ul-go" onClick={() => (app ? openDownload() : void DanaCore.restart())}>
        <Icon d={app ? DOWN : TURN} />
        <strong>{app ? '새 앱이 나왔어요' : '새 화면이 준비됐어요'}</strong>
        <span className="ul-right">{app ? '받기 ›' : '다시 열기 ›'}</span>
      </button>
      {app && (
        <button className="ul-x" aria-label="새 앱 안내 닫기" data-testid="update-x" onClick={hideNewApp}>
          ×
        </button>
      )}
    </div>
  )
}

/** K10u 아이 폰 설정 맨 위: 새 앱만(새 화면은 저절로 바뀜). 아이 대화창(K4)에는 띄우지 않는다 */
export function KidUpdateLine(props: { guardian: string }) {
  if (!useNewNative()) return null
  return (
    <button className="update-line kid" data-testid="K10-update" onClick={() => openDownload()}>
      <Icon d={DOWN} />
      <span className="ul-text">
        <strong>새 앱이 나왔어요</strong>
        <small>{josa(props.guardian, '와')} 같이 받아요</small>
      </span>
      <span className="ul-right">받기 ›</span>
    </button>
  )
}
