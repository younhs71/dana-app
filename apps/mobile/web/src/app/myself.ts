/**
 * D-695-02: 이 폰의 사람('나') 기억.
 * 환자 폰도 이어진 보호자의 사람 줄을 받는데(설계 v4.1 R-03), 보호자 줄도 relation이 'self'라 폰 DB만 보고 '나'를 고르면
 * 보호자로 잘못 고를 수 있다(보호자가 먼저 만든 가상 환자에 환자 폰이 합류한 경우). 그래서
 * ① 네이티브가 알려 준 이 기기의 사람(서버 /v1/me) ② 화면이 정한 사람(인트로 · 초대 받기)을 기억해 두고 먼저 쓴다.
 * 다시 깔면 폰 DB와 함께 비워진다(WebView 저장소).
 */
const KEY = 'dana.me'

export function rememberMe(id: string | null | undefined): void {
  if (!id) return
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // 저장 못 하면 폰 DB 짐작으로 돌아갈 뿐
  }
}

/** 이 폰에서 그 사람이 떠났다(풀린 폰의 까닭 화면에서 [확인]) */
export function forgetMe(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* 없음 */
  }
}

export function rememberedMe(): string | null {
  try {
    return localStorage.getItem(KEY) || null
  } catch {
    return null
  }
}
