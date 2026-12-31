import { useSyncExternalStore } from 'react'
import { isIosShell } from '../ui/ios'

/**
 * X14a 업데이트가 필요해요(FR-PLT-005): 서버가 426(최소 앱 판 미만)을 주거나 판 정보가 update_native이면
 * 어느 화면에서든 X14a로. 한 번 알면 앱을 다시 켤 때까지 그대로(업데이트해야 풀림).
 */
/** 다나 받는 곳(자체배포 설계서 v4.1 DST-10 · 11, 화면명세 v4.9 W-DL1). 공개 주소라 비밀 아님 */
export const DOWNLOAD_URL = 'https://dana.yoonmaru.com/download'
/** 아이폰은 TestFlight 앱에서 업데이트한다(APP-IOS-06). 앱을 여는 주소 */
const TESTFLIGHT_URL = 'itms-beta://'

/**
 * X15 공유 링크: APK에 든 STORE_URL이 다나 기본 주소(옛 판)거나 비면 받는 곳으로, 스토어 주소가 따로 있으면 그대로
 * (스토어 출시 전까지는 /download, DST-11)
 */
/** 명세 v4.21 X15: 일반초대(앱 추천) 링크 — 구분자 k=g만(사람 정보 · 토큰 없음). 가족초대 `/i/`와 섞지 않는다 */
export const RECOMMEND_URL = `${DOWNLOAD_URL}?k=g`

export function shareLink(storeUrl: string | undefined | null): string {
  const u = (storeUrl ?? '').trim().replace(/\/+$/, '')
  return !u || u === 'https://dana.yoonmaru.com' || u === DOWNLOAD_URL ? RECOMMEND_URL : u
}

/**
 * X14a '업데이트하기'가 화면 묶음으로 풀리지 않을 때(네이티브 판 미달) 폰 브라우저로 받는 곳을 연다(DST-10).
 * 앱 밖 주소로 가면 Capacitor가 앱 안에서 열지 않고 폰 브라우저(ACTION_VIEW)에 넘긴다 — 브리지 변경 없음(OTA)
 */
export function openDownload(go: (url: string) => void = (url) => window.location.assign(url)) {
  go(isIosShell() ? TESTFLIGHT_URL : DOWNLOAD_URL)
}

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
