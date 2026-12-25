/**
 * 내가 수락하고 보낸 쪽의 마지막 확인을 기다리는 초대(IDN-4). 앱을 껐다 켜도 이어서 기다리려고 초대 번호만 폰에 적어 둔다
 * (주소 · 이름 · 토큰은 적지 않는다).
 * intro: 아직 사람이 없는 폰 — 확인되면 이름(OGM) · 알림(OG8)을 받아야 하므로 인트로에서 이어 간다.
 */
const KEY = 'dana.inviteWait'
export interface InviteWait {
  id: string
  intro: boolean
}

export function waitFor(w: InviteWait | null): void {
  try {
    if (w) localStorage.setItem(KEY, JSON.stringify(w))
    else localStorage.removeItem(KEY)
  } catch {
    // 못 적으면 다시 켰을 때 처음 화면부터일 뿐(서버의 초대는 그대로)
  }
}

export function waiting(): InviteWait | null {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? 'null') as InviteWait | null
    return w?.id ? w : null
  } catch {
    return null
  }
}
