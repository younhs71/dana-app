import { Capacitor } from '@capacitor/core'
import { DanaCore } from '../bridge/core'
import { clearPhoneKeys, resetDone, resetWiped } from '../data/resetMark'
import { deleteAlbum } from '../data/symptomMedia'
import type { Store } from '../data/store'

let busy = false

/** 폰이 답하지 않는 일(계정 앱 · 갤러리)에 초기화가 붙잡히지 않게 */
const within = (p: Promise<unknown>, ms = 10_000) =>
  Promise.race([p.catch(() => undefined), new Promise((r) => setTimeout(r, ms))])

/**
 * 서버가 지운 뒤 이 폰 비우기(명세 v4.81 규칙): 갤러리 '다나' 앨범(고른 때만) → 계정 앱의 연결 → 화면 저장소 →
 * 폰 사본 · 알람. 폰 사본은 받기가 '이 폰의 사람 없음'을 알고 스스로 비운다(SyncEngine WIPE, 걸린 알람도 취소).
 * 받기가 안 되면 표시(resetHolding)가 남아 다음에 켤 때 이어서 비운다. 끝나면 다시 열어 O00e.
 */
export async function finishReset(store: Store, album: boolean, reload = () => window.location.reload()) {
  if (busy) return
  busy = true
  try {
    resetDone()
    const native = Capacitor.isNativePlatform()
    if (album) await within(deleteAlbum())
    if (native) {
      // 카카오로 가입했으면 카카오 '연결된 서비스'에서도 뺀다(다른 방법이면 조용히 실패)
      await within(DanaCore.kakaoUnlink())
      await within(DanaCore.accountSignOut())
    }
    clearPhoneKeys()
    const ok = await store.sync().catch(() => false)
    if (!native || (ok && !(await store.select('person').catch(() => [{}])).length)) resetWiped()
  } finally {
    busy = false
    reload()
  }
}
