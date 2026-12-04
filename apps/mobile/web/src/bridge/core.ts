import { registerPlugin } from '@capacitor/core'

/**
 * 폰 기능 플러그인(브리지 1판). 안드로이드: com/yoonmaru/dana/bridge/DanaCorePlugin.kt
 * 메서드를 더하거나 바꾸면 BRIDGE_LEVEL(양쪽)을 올린다 → CI가 APK를 만든다.
 */
export interface DanaCorePlugin {
  /** 네이티브 판·화면 판·브리지 판 */
  appInfo(): Promise<{ native: number; web: number; bridge: number }>
  /** 기기 토큰(Keystore 보관). 없거나 refresh면 기기 등록 후 새로 받는다. 화면은 메모리에만 둔다 */
  getToken(options: { refresh: boolean }): Promise<{ token: string | null }>
  /** 새 화면 묶음이 제대로 떴다는 신호(안 오면 다음 실행 때 앞 화면으로 되돌림) */
  webReady(): Promise<void>
}

export const DanaCore = registerPlugin<DanaCorePlugin>('DanaCore')
