import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// 와이어프레임 글꼴 Noto Sans KR(OFL)을 화면에 같이 싣는다 — PC에 없어도 같은 모양(가운뎃점 간격 등)·CI 캡처와 같게
import '@fontsource/noto-sans-kr/400.css'
import '@fontsource/noto-sans-kr/500.css'
import '@fontsource/noto-sans-kr/700.css'
// 디자인 원본 하나(dana-admin.css v4.0). 화면 코드는 이 토큰과 부품 클래스만 쓴다
import './ui/dana-admin.css'
import { Shell } from './shell/Shell'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
)
