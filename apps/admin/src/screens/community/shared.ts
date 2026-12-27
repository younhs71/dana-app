import { useState } from 'react'
import { AdminApiError } from '../../api/client'

export const TABS = (now: string) =>
  [
    { label: '병 목록', path: '/community' },
    { label: '금칙어 · 설정값', path: '/community/guard' },
  ].map((t) => ({ ...t, on: t.path === now }))

/** 저장 한 번: 누르는 동안 막고, 끝나면 한 줄, 실패하면 서버가 말한 까닭 */
export function useAct<T>(done: (r: T) => void) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const act = async (job: () => Promise<T>, said: string): Promise<boolean> => {
    setBusy(true)
    setMsg('')
    setError('')
    try {
      done(await job())
      setMsg(said)
      return true
    } catch (e) {
      const info = e instanceof AdminApiError ? (e.info as { message: string; detail?: string }) : null
      setError(info ? [info.message, info.detail].filter(Boolean).join(' · ') : '서버에 닿지 않아요')
      return false
    } finally {
      setBusy(false)
    }
  }
  const clear = () => {
    setMsg('')
    setError('')
  }
  return { busy, msg, error, act, clear }
}
