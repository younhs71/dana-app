/** 이름 뒤 조사(F2): 받침에 따라 이/가 · 은/는 · 와/과 · 을/를. 한글이 아니면 끝 글자로 대강 고른다 */
const PAIRS = { 가: ['이', '가'], 는: ['은', '는'], 와: ['과', '와'], 를: ['을', '를'] } as const

export function hasFinal(word: string): boolean {
  const w = word.trim()
  if (!w) return false
  const c = w[w.length - 1]
  if (c >= '가' && c <= '힣') return (c.charCodeAt(0) - 0xac00) % 28 !== 0
  if (/[0-9]/.test(c)) return '0136789'.includes(c)
  // 영어 이름: 자음으로 끝나면 받침 있음(Janeul → 이)
  return /[a-z]/i.test(c) && !'aeiouy'.includes(c.toLowerCase())
}

/** josa('하늘', '가') → '하늘이' · josa('엄마', '가') → '엄마가' */
export function josa(word: unknown, kind: keyof typeof PAIRS): string {
  const w = String(word ?? '')
  const [withFinal, without] = PAIRS[kind]
  return w + (hasFinal(w) ? withFinal : without)
}
