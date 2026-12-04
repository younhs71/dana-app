import { Capacitor } from '@capacitor/core'
import { useEffect, useState } from 'react'
import { defaultApi } from './api/gateway'
import { DanaCore } from './bridge/core'
import { BRIDGE_LEVEL } from './bridge/level'

// 최소 배포 구조 확인용 첫 화면. 실제 화면은 B5 화면 명세에 따라 이 자리에 들어온다.
const WEB_VERSION = Number(import.meta.env.VITE_WEB_VERSION ?? 0)
const API_BASE = import.meta.env.VITE_API_BASE ?? 'https://dana-api.yoonmaru.com'
const call = defaultApi(API_BASE, WEB_VERSION)

export function App() {
  const [server, setServer] = useState('확인 중…')
  useEffect(() => {
    // 화면이 떴으면 네이티브에 알린다(새 화면 묶음 확정)
    if (Capacitor.isNativePlatform()) DanaCore.webReady().catch(() => undefined)
    call<{ build: string }>({ method: 'GET', path: '/v1/version' })
      .then((r) => setServer(r.data?.build ?? '응답 없음'))
      .catch(() => setServer('연결 안 됨'))
  }, [])
  return (
    <main style={{ fontFamily: 'sans-serif', padding: 24 }}>
      <h1>다나</h1>
      <p>
        화면 판 {WEB_VERSION} · 브리지 판 {BRIDGE_LEVEL}
      </p>
      <p>서버 {server}</p>
    </main>
  )
}
