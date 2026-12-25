/**
 * 기기 열쇠(토큰)를 잃은 폰(IDN-2 · 설계 v4.1 6.5): 받기(syncNow)가 lost(잃은 사람 id)를 알려 주면
 * 폰 사본 · 안 보낸 기록은 그대로 둔 채 첫 화면 대신 쓰던 기록 불러오기(O03g)를 연다.
 * 다시 켜도 같은 화면이 열리게 이 폰에 적어 두고, 사람을 되찾으면(받기에 lost 없음) 지운다.
 */
const KEY = 'dana.lost'

export function lostMe(): string | null {
  try {
    return localStorage.getItem(KEY) || null
  } catch {
    return null
  }
}

export function noteLost(id: string | null | undefined): void {
  try {
    if (id) localStorage.setItem(KEY, id)
    else localStorage.removeItem(KEY)
  } catch {
    // 저장 못 하면 다음 받기가 다시 알려 준다
  }
}
