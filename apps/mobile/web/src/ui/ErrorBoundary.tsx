import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * D-075: 화면을 그리다 오류가 나면 하얀 빈 화면 대신 안내 + 다시 열기.
 * 오류 내용은 콘솔에만(개인 정보가 들어 있을 수 있어 화면 · 서버로 보내지 않음)
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[dana] 화면 오류', error, info.componentStack)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="screen" role="alert" data-testid="screen-error" style={{ padding: 24, gap: 12 }}>
        <h1 style={{ fontSize: 20 }}>화면을 여는 중에 문제가 생겼어요</h1>
        <p>기록은 그대로 남아 있어요. 다시 열어 주세요. 계속되면 알려 주세요.</p>
        <button className="btn primary" data-testid="error-reload" onClick={() => location.reload()}>
          다시 열기
        </button>
      </main>
    )
  }
}
