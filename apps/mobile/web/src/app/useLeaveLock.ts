import { useEffect, useRef } from 'react'
import { DanaCore } from '../bridge/core'
import { setAlarmShowing } from './phoneOpen'

/**
 * 잠금 화면 위 알람(과 그 뒤에 이어지는 물음)이 모두 닫히면 앱이 잠금 위에 남지 않게 한다(D-1226-60).
 * 잠겨 있지 않으면 폰 쪽에서 아무것도 안 한다
 */
export function useLeaveLock(active: boolean) {
  const was = useRef(false)
  useEffect(() => {
    setAlarmShowing(active)
    if (was.current && !active) void leave()
    was.current = active
  }, [active])
}

async function leave() {
  try {
    await DanaCore.leaveLock()
  } catch {
    // 옛 APK · 브라우저
  }
}
