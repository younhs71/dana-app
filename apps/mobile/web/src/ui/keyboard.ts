/**
 * D-026: 입력칸을 누르면 자판이 올라온 뒤에도 그 칸이 아래 고정 버튼('다음' 줄)·자판에 가리지 않게
 * 보이는 곳 가운데쯤으로 올린다. 화면 아래 고정 줄(.next)의 높이만큼 더 띄운다.
 */
const FIELDS = 'input:not([type=checkbox]):not([type=radio]), textarea, select'

export function keepFieldVisible(el: Element, win: Window = window): void {
  const vv = win.visualViewport
  const viewH = vv ? vv.height : win.innerHeight
  const foot = win.document.querySelector('.next')
  const footH = foot ? foot.getBoundingClientRect().height : 0
  const r = el.getBoundingClientRect()
  const bottomLimit = viewH - footH - 12
  if (r.bottom > bottomLimit) win.scrollBy({ top: r.bottom - bottomLimit + 8, behavior: 'smooth' })
  else if (r.top < 64) win.scrollBy({ top: r.top - 64, behavior: 'smooth' })
}

/** 아래 '다음' 줄이 있는 화면의 본문 입력칸만(대화방 입력줄·창·아이 폰 첫 화면은 그대로) */
export function shouldLift(el: Element, win: Window = window): boolean {
  if (!el.matches(FIELDS) || !win.document.querySelector('.next')) return false
  for (let p: Element | null = el; p; p = p.parentElement) {
    const pos = win.getComputedStyle(p).position
    if (pos === 'sticky' || pos === 'fixed') return false
  }
  return true
}

export function installKeyboardFollow(win: Window = window): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const onFocus = (e: FocusEvent) => {
    const t = e.target
    if (!(t instanceof Element) || !shouldLift(t, win)) return
    clearTimeout(timer)
    // 화면이 짧아도 올라갈 자리가 있게 아래 여백을 잠깐 늘린다(theme.css html.typing)
    win.document.documentElement.classList.add('typing')
    // 자판이 올라오는 동안(안드로이드 약 250~300ms) 기다렸다가
    timer = setTimeout(() => keepFieldVisible(t, win), 320)
  }
  const onBlur = (e: FocusEvent) => {
    const next = e.relatedTarget
    if (next instanceof Element && next.matches(FIELDS)) return
    win.document.documentElement.classList.remove('typing')
  }
  const onResize = () => {
    const a = win.document.activeElement
    if (a && shouldLift(a, win)) keepFieldVisible(a, win)
  }
  win.document.addEventListener('focusin', onFocus)
  win.document.addEventListener('focusout', onBlur)
  win.visualViewport?.addEventListener('resize', onResize)
  return () => {
    clearTimeout(timer)
    win.document.removeEventListener('focusin', onFocus)
    win.document.removeEventListener('focusout', onBlur)
    win.visualViewport?.removeEventListener('resize', onResize)
  }
}
