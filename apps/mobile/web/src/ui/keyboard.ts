/**
 * D-026: 입력칸을 누르면 자판이 올라온 뒤에도 그 칸이 아래 고정 버튼('다음' 줄)·자판에 가리지 않게
 * 보이는 곳 가운데쯤으로 올린다. 화면 아래 고정 줄(.next)의 높이만큼 더 띄운다.
 */
const FIELDS = 'input:not([type=checkbox]):not([type=radio]), textarea, select'

export function keepFieldVisible(el: Element, win: Window = window): void {
  const vv = win.visualViewport
  // 새 웹뷰는 자판 정보를 받아 보이는 영역을 따로 줄이고 위로 밀 수 있다(offsetTop > 0).
  // 칸 위치(r)는 화면 전체 기준이라 밀린 만큼(top)을 빼고 견준다.
  const top = vv ? vv.offsetTop : 0
  const viewH = vv ? vv.height : win.innerHeight
  const foot = win.document.querySelector('.next')
  const footH = foot ? foot.getBoundingClientRect().height : 0
  const rect = el.getBoundingClientRect()
  const r = { top: rect.top - top, bottom: rect.bottom - top }
  const bottomLimit = viewH - footH - 12
  // D-B3-03: 위쪽은 칸 바로 위 이름(.label)까지 머리 줄(.top) 아래에 보이게 — 머리 줄 높이는 폰 글자 크기마다 달라 잰다
  const box = el.closest('.field') ?? el
  const prev = box.previousElementSibling
  const headTop = (prev && prev.matches('.label') ? prev : box).getBoundingClientRect().top - top
  const bar = win.document.querySelector('.top')
  const topLimit = Math.max(64, (bar ? bar.getBoundingClientRect().bottom - top : 0) + 8)
  if (r.bottom > bottomLimit) win.scrollBy({ top: r.bottom - bottomLimit + 8, behavior: 'smooth' })
  else if (headTop < topLimit) win.scrollBy({ top: headTop - topLimit, behavior: 'smooth' })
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

/** 보이는 영역(밀림 top · 높이 h)을 CSS 변수로 알려 고정 시트·창이 그 안에 들어오게 한다(theme.css html.kb) */
export function syncViewportVars(win: Window = window): void {
  const vv = win.visualViewport
  const root = win.document.documentElement
  const shrunk = !!vv && (vv.offsetTop > 1 || win.innerHeight - vv.height > 80)
  root.classList.toggle('kb', shrunk)
  if (vv && shrunk) {
    root.style.setProperty('--vv-top', `${Math.round(vv.offsetTop)}px`)
    root.style.setProperty('--vv-h', `${Math.round(vv.height)}px`)
  } else {
    root.style.removeProperty('--vv-top')
    root.style.removeProperty('--vv-h')
  }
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
    syncViewportVars(win)
    const a = win.document.activeElement
    if (a && shouldLift(a, win)) keepFieldVisible(a, win)
  }
  const onScroll = () => syncViewportVars(win)
  win.document.addEventListener('focusin', onFocus)
  win.document.addEventListener('focusout', onBlur)
  win.visualViewport?.addEventListener('resize', onResize)
  win.visualViewport?.addEventListener('scroll', onScroll)
  return () => {
    clearTimeout(timer)
    win.document.removeEventListener('focusin', onFocus)
    win.document.removeEventListener('focusout', onBlur)
    win.visualViewport?.removeEventListener('resize', onResize)
    win.visualViewport?.removeEventListener('scroll', onScroll)
  }
}
