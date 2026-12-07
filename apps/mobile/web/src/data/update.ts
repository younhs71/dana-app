import { useSyncExternalStore } from 'react'

/**
 * X14a 업데이트가 필요해요(FR-PLT-005): 서버가 426(최소 앱 판 미만)을 주거나 판 정보가 update_native이면
 * 어느 화면에서든 X14a로. 한 번 알면 앱을 다시 켤 때까지 그대로(업데이트해야 풀림).
 */
let need = false
const listeners = new Set<() => void>()

export function markUpdateRequired() {
  if (need) return
  need = true
  listeners.forEach((f) => f())
}

/** 시험용 */
export function resetUpdateRequired() {
  need = false
  listeners.forEach((f) => f())
}

export function useUpdateRequired(): boolean {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => need,
  )
}

type VersionCall = () => Promise<number | null>
let versionCall: VersionCall | null = null
/** 화면 쪽 판 확인(GET /v1/app/version)의 응답 상태를 돌려주는 함수 — App이 넣는다 */
export function setVersionCall(f: VersionCall | null) {
  versionCall = f
}

/** D-107: 화면 쪽 판 확인이 426이거나 update_native이면 true(api가 426이면 이미 표시함) */
export async function versionNeedsUpdate(): Promise<boolean> {
  if (!versionCall) return need
  await versionCall().catch(() => null)
  return need
}
