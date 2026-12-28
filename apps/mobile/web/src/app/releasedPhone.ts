import { DanaCore } from '../bridge/core'
import { appFeatures } from '../data/localPrefs'
import { resetFresh, resetHolding } from '../data/resetMark'
import { markRevoked, movedAway } from '../data/revoked'

/** 폰(네이티브)이 적어 둔 풀린 까닭 → O00r. 옛 앱에는 없다(그때는 화면이 서버 답에서 받아 적는다) */
export async function askReleased(): Promise<void> {
  if (!(await appFeatures())?.released) return
  const { why } = await DanaCore.released().catch(() => ({ why: null }))
  if (!why) return
  // 스스로 초기화한 폰은 까닭을 안다(O00e). 적어 두면 화면을 다시 열고 [시작하기] 뒤에도 O00e가 또 나온다
  if (resetFresh() || resetHolding()) return releasedSeen()
  markRevoked(why)
}

/**
 * 앱을 켜 둔 사이 새 폰으로 옮겨져 폰이 이미 비워졌으면 그 까닭을 적는다(→ 옛 화면을 바로 가린다).
 * 스스로 초기화한 폰 등 다른 까닭은 그 일을 하던 화면이 맡으므로 건드리지 않는다
 */
export async function askMoved(): Promise<void> {
  if (!(await appFeatures())?.released) return
  const { why } = await DanaCore.released().catch(() => ({ why: null }))
  if (movedAway(why)) markRevoked(why)
}

/** 까닭 화면에서 [확인]을 누름: 폰의 표시도 거둔다 */
export async function releasedSeen(): Promise<void> {
  if ((await appFeatures())?.released) await DanaCore.releasedSeen().catch(() => undefined)
}
