import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { installKeyboardFollow } from './ui/keyboard'
import { applyLook } from './ui/look'
import { applyTextSize } from './ui/textSize'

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
