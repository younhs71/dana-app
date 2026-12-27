import { useEffect } from 'react'
import { useApp } from '../app/context'
import { markMovePending, movePending } from '../data/transfers'

const AGAIN_MS = 15_000

/**
 * 명세 v4.21 O03a: 새 폰으로 옮긴(이어 쓴) 뒤 기록을 아직 못 받았으면 도착 화면 위 '받아 오는 중' 줄 + 자동 다시 받기(15초마다).
 * 첫 화면이 홈이 된 뒤로는 홈에도 둔다: 없으면 약이 있는 사람에게 약이 없는 것처럼 보인다.
 */
export function MovingLine(props: { testid: string }) {
  const app = useApp()
  const { store, bump } = app
  const moving = movePending()
  useEffect(() => {
    if (!moving) return
    const t = setInterval(() => {
      void store
        .sync()
        .then((ok) => {
          if (!ok) return
          markMovePending(false)
          bump()
        })
        .catch(() => undefined)
    }, AGAIN_MS)
    return () => clearInterval(t)
  }, [moving, store, bump])
  if (!moving) return null
  return (
    <p className="notice" role="status" data-testid={props.testid}>
      기록을 받아 오는 중이에요 · 인터넷이 이어지면 채워져요
    </p>
  )
}
