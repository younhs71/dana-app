/** 원격 스위치(서버 /v1/app/version의 switches). 받은 값을 폰에 두고 다음 실행까지 쓴다 */
const KEY = 'dana.switches'

export function noteSwitches(sw: Record<string, boolean> | undefined): void {
  if (!sw) return
  try {
    localStorage.setItem(KEY, JSON.stringify(sw))
  } catch {
    /* 자리가 없으면 다음에 다시 받아요 */
  }
}

/** 여남이 말풍선에도 보낸 시각을 보일지(12/20 희성님: 당분간 켬). 받은 적이 없으면 켬 */
export function botTimeOn(): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, boolean>
    return saved.bot_time !== false
  } catch {
    return true
  }
}
