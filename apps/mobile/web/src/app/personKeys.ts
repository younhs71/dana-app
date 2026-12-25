/**
 * 폰에만 두는 사람별 작은 값(K1을 봤는지 · 본 응원 · 보호자 부르는 말).
 * 관찰(R9 20:41 · R11 22:20): 다시 설치(install -r)하거나 '기록 모두 지우기' 뒤 새로 이으면
 * 폰 사본은 새로 시작하는데 localStorage의 옛 값이 남아 K1을 건너뜀 → 값에 그 사람 id를 함께 적고,
 * 지금 사람과 다르면 없는 것으로 본다. 예전 꼴(사람 id 없음)도 없는 것으로 본다.
 */
export function getFor(key: string, person: string | null | undefined): string {
  if (!person) return ''
  try {
    const raw = localStorage.getItem(key)
    if (!raw || raw[0] !== '{') return ''
    const v = JSON.parse(raw) as { p?: string; v?: string }
    return v.p === person ? String(v.v ?? '') : ''
  } catch {
    return ''
  }
}

export function setFor(key: string, person: string | null | undefined, value: string): void {
  if (!person) return
  try {
    localStorage.setItem(key, JSON.stringify({ p: person, v: value }))
  } catch {
    // 저장 못 하면 다음에 한 번 더 보일 뿐
  }
}

/** 이 폰의 사람별 값을 모두 지움(기록 모두 지우기 뒤) */
export function clearPersonKeys(): void {
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (
        k &&
        (['dana.kidIntro', 'dana.cheerSeen', 'dana.guardianName', 'dana.account'].includes(k) ||
          k.startsWith('dana.myAnswer.'))
      )
        keys.push(k)
    }
    for (const k of keys) localStorage.removeItem(k)
  } catch {
    /* 없음 */
  }
}
