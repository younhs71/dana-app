import { useEffect } from 'react'

/** 회차가 없는 것이 분명할 때(그만 먹음 · 지움) · 끝내 못 읽을 때 저절로 닫기까지 */
const GONE_MS = 5_000
const STUCK_MS = 60_000

/**
 * 잠금 화면 위 알람의 내용을 아직 못 찾았을 때: 뒤의 앱 화면이 보이지 않게 덮는다(D-1226-60).
 * 끝내 못 찾으면 여기 갇히지 않게 스스로 닫는다(약 알림은 폰에 남아 거기서 답할 수 있다)
 */
export function LockWait(props: { onClose: () => void; gone?: boolean }) {
  const { onClose, gone } = props
  useEffect(() => {
    const timer = setTimeout(onClose, gone ? GONE_MS : STUCK_MS)
    return () => clearTimeout(timer)
  }, [gone, onClose])
  return (
    <div className="screen no-tabs n2-screen" data-testid="screen-lockWait" role="dialog" aria-label="약 시간 알람">
      <main className="body n2-body">
        <p className="n2-line">알람을 여는 중이에요</p>
      </main>
      <div className="next n2-actions">
        <button className="n2-off" data-testid="lockWait-off" onClick={onClose}>
          끄기
        </button>
      </div>
    </div>
  )
}
