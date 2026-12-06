import { useEffect, useState } from 'react'
import { DanaCore } from '../bridge/core'
import { useLook } from './look'
import { Face } from './yeonami'
import { now } from '../app/clock'

/** 앱이 뒤로 갔다가 이만큼 지나 돌아오면 다시 잠근다 */
const RELOCK_MS = 60_000

/**
 * 앱 잠금(설정 › 화면 › 앱 잠금을 켰을 때만, 기본 꺼짐). 열 때와 1분 넘게 다른 앱에 있다 돌아올 때 화면을 가린다.
 * 풀기: 폰의 지문, 안 되면 패턴·PIN(네이티브 BiometricPrompt). 잠긴 동안에도 약 알림은 폰이 울린다.
 */
export function AppLock() {
  const { lock } = useLook()
  const [locked, setLocked] = useState(lock)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    if (!lock) {
      setLocked(false)
      return
    }
    let hiddenAt = 0
    const on = () => {
      if (document.visibilityState === 'hidden') hiddenAt = now()
      else if (hiddenAt && now() - hiddenAt > RELOCK_MS) setLocked(true)
    }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [lock])

  async function open() {
    setMsg('')
    const r = await DanaCore.unlock().catch(() => ({ ok: false, reason: 'error' }))
    if (r.ok) setLocked(false)
    else if (r.reason === 'none')
      setLocked(false) // 폰의 화면 잠금을 없앴으면 앱 잠금도 열어 둔다
    else setMsg('다시 눌러 주세요')
  }

  useEffect(() => {
    if (locked) void open()
  }, [locked])

  if (!lock || !locked) return null
  return (
    <div className="lock-screen" role="dialog" aria-label="잠금" style={{ position: 'fixed', inset: 0, zIndex: 50 }}>
      <Face large />
      <strong>다나가 잠겨 있어요</strong>
      <button className="btn primary" onClick={open}>
        잠금 풀기
      </button>
      {msg && <p className="sub">{msg}</p>}
    </div>
  )
}
