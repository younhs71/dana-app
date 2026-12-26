/**
 * 앱/프로필 초기화(X7e2, 명세 v4.81)의 이 폰 표시. 서버가 지운 뒤 폰 사본을 비우는 사이에 앱이 꺼지거나 인터넷이 끊겨도
 * 지운 기록이 다시 보이지 않게 한다. 다른 화면 저장소 값은 초기화 때 모두 지우고 이 표시만 남긴다.
 *
 * try  : 서버에 지워 달라고 보냄. 답을 못 받았는데 이 폰이 풀렸으면(DEV0003) 지워진 것으로 본다
 * done : 서버가 끝냄 → 첫 화면은 O00e. wiped(폰 사본도 비움)까지 끝나고 [시작하기]를 누르면 표시를 지운다
 */
const KEY = 'dana.reset'
const TRY_MS = 24 * 60 * 60 * 1000

type Mark = { state: 'try' | 'done'; album?: boolean; at: number; wiped?: boolean; started?: boolean }

function read(): Mark | null {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Mark | null
    return m && (m.state === 'try' || m.state === 'done') ? m : null
  } catch {
    return null
  }
}

function write(m: Mark | null): void {
  try {
    if (m) localStorage.setItem(KEY, JSON.stringify(m))
    else localStorage.removeItem(KEY)
  } catch {
    // 저장 못 하면 이번 실행에서만
  }
}

export function resetTry(album: boolean): void {
  write({ state: 'try', album, at: Date.now() })
}

/** 서버가 지우지 않았다고 분명히 답함 */
export function resetCancel(): void {
  if (read()?.state === 'try') write(null)
}

/** 답을 못 받은 초기화가 있었나(하루 안). album: 갤러리 앨범도 지우기로 했는지 */
export function resetTried(): { album: boolean } | null {
  const m = read()
  return m?.state === 'try' && Date.now() - m.at < TRY_MS ? { album: Boolean(m.album) } : null
}

export function resetDone(): void {
  write({ state: 'done', at: Date.now() })
}

/** O00e를 보일 때(아직 [시작하기]를 안 누름) */
export function resetFresh(): boolean {
  const m = read()
  return m?.state === 'done' && !m.started
}

/** 서버에서는 지워졌는데 폰 사본을 아직 못 비움: 남은 사본을 보여 주지 않는다 */
export function resetHolding(): boolean {
  const m = read()
  return m?.state === 'done' && !m.wiped
}

function settle(change: Partial<Mark>): void {
  const m = read()
  if (m?.state !== 'done') return
  const next = { ...m, ...change }
  write(next.wiped && next.started ? null : next)
}
export const resetWiped = () => settle({ wiped: true })
export const resetStarted = () => settle({ started: true })

/** 이 폰의 화면 저장소 값(앱 설정 · 사람별 값 · 받아 둔 소식 · 보내지 못한 문의)을 모두 지운다. 초기화 표시와 시험용 시계만 남긴다 */
export function clearPhoneKeys(): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
    for (const k of keys)
      if (/^dana[.-]/.test(k) && k !== KEY && !k.startsWith('dana.testClock')) localStorage.removeItem(k)
  } catch {
    /* 없음 */
  }
}
