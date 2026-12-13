import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// 디자인 원본 하나(dana-admin.css v4.0). 화면 코드는 이 토큰과 부품 클래스만 쓴다
import './ui/dana-admin.css'
import { Shell } from './shell/Shell'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
)
