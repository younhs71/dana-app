/** 이름 뒤 조사(F2): 받침에 따라 이/가 · 은/는 · 와/과 · 을/를. 한글이 아니면 끝 글자로 대강 고른다 */
const PAIRS = { 가: ['이', '가'], 는: ['은', '는'], 와: ['과', '와'], 를: ['을', '를'] } as const

/** D-120: 끝의 괄호 · 따옴표 · 공백 · 문장부호는 건너뛰고 마지막 한글 · 숫자 · 영문까지 — '메파정(시험)' → '메파정(시험' */
function core(word: string): string {
  return word.replace(/[^0-9A-Za-z가-힣]+$/u, '')
}

export function hasFinal(word: string): boolean {
  const w = core(word.trim())
  if (!w) return false
  const c = w[w.length - 1]
  if (c >= '가' && c <= '힣') return (c.charCodeAt(0) - 0xac00) % 28 !== 0
  if (/[0-9]/.test(c)) return '0136789'.includes(c)
  // 영어 이름(D-063): 한국어로 읽을 때 받침이 남는 l · m · n(ng)만 받침 있음(Janeul → 은, Tom → 이).
  // d · t · k · s 같은 끝소리는 '드 · 트 · 크 · 스'로 읽혀 받침 없음(Dad → 가, Kate → 가)
  return /[lmn]$/i.test(w) || /ng$/i.test(w)
}

/** josa('하늘', '가') → '하늘이' · josa('엄마', '가') → '엄마가' */
export function josa(word: unknown, kind: keyof typeof PAIRS): string {
  const w = String(word ?? '')
  const [withFinal, without] = PAIRS[kind]
  return w + (hasFinal(w) ? withFinal : without)
}

/** I-018: 으로/로 — 받침이 없거나 ㄹ 받침이면 '로'(7:30로·서울로), 그 밖은 '으로'(13:30으로·집으로) */
export function ro(word: unknown): string {
  const w = String(word ?? '').trim()
  const k = core(w)
  const c = k[k.length - 1] ?? ''
  let rieul = false
  if (c >= '가' && c <= '힣') rieul = (c.charCodeAt(0) - 0xac00) % 28 === 8
  else if (/[0-9]/.test(c)) rieul = '178'.includes(c) // 일·칠·팔
  return w + (hasFinal(w) && !rieul ? '으로' : '로')
}

/** 부르는 말(F4 응원 문구): '하늘이' → '하늘아' · '민준' → '민준아' · '지우' → '지우야' */
export function callTo(name: unknown): string {
  const w = String(name ?? '').trim()
  if (w.length >= 3 && w.endsWith('이') && hasFinal(w.slice(0, -1))) return w.slice(0, -1) + '아'
  return w + (hasFinal(w) ? '아' : '야')
}
