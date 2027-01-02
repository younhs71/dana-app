import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
// 디자인 기반(B0 · D-1): 앱 화면 CSS 다음에 디자인 시스템(dana-b4.css v1.2) — 같은 선택자는 두 곳에 두지 않는다
import './ui/theme.css'
import './ui/dana-b4.css'
import './ui/intro.css'
import './ui/med.css'
import './ui/chat.css'
import './ui/kid.css'
import './ui/news.css'
import './ui/records.css'
import './ui/time.css'
import './ui/next.css'
import './ui/profile.css'
import './ui/media.css'
import './ui/elder.css'
import './ui/community.css'
import './ui/memo.css'
import './ui/home.css'
import './ui/places.css'
import './ui/report.css'
import './ui/ios.css'
import { openBridge } from './data/localPrefs'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { installEdgeBack } from './ui/edgeBack'
import { fitIos, isIosShell } from './ui/ios'
import { installKeyboardFollow } from './ui/keyboard'
import { applyLook } from './ui/look'
import { applyTextSize } from './ui/textSize'

openBridge() // 폰에 하는 첫 물음이어야 한다
fitIos()
if (isIosShell()) installEdgeBack()
applyTextSize()
applyLook()
installKeyboardFollow()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
