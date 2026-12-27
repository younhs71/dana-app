import { DanaCore } from '../bridge/core'

/**
 * 폰이 무엇을 띄우려고 앱을 앞으로 가져왔는지(약 알람 · 다시 여쭤보기 · 누른 알림).
 * 새 화면 적용(otaLive의 restart)은 화면을 새로 만들어 그것들을 지우므로, 이때는 미룬다(D-1226-62)
 */
let showing = false
let openedAt = 0
let taking: Promise<unknown> = Promise.resolve()

/** 잠금 위 알람으로 열렸으면 그 회차(한 번만) */
export function takeLockAlarm(): Promise<string | null> {
  const r = DanaCore.lockAlarm()
    .then((x) => x?.occurrenceId ?? null)
    .catch(() => null)
  taking = r.then((id) => {
    if (id) notePhoneOpen()
  })
  return r
}

export const notePhoneOpen = () => void (openedAt = Date.now())

/** 알람 화면(과 뒤에 이어지는 물음)이 떠 있는지 */
export const setAlarmShowing = (on: boolean) => void (showing = on)

/** [since] 뒤에 폰이 무엇을 띄웠거나 알람이 떠 있으면 true */
export async function phoneOpened(since: number): Promise<boolean> {
  await taking
  return showing || openedAt >= since
}
