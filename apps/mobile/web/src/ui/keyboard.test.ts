// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { installKeyboardFollow, keepFieldVisible, shouldLift } from './keyboard'

describe('D-026 입력칸 올리기', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    document.documentElement.classList.remove('typing')
  })

  it("'다음' 줄이 있는 화면 본문 입력칸만", () => {
    document.body.innerHTML =
      '<main class="body"><input id="a"></main><div class="next" style="position:sticky"><input id="b"></div>'
    expect(shouldLift(document.getElementById('a')!)).toBe(true)
    expect(shouldLift(document.getElementById('b')!)).toBe(false)
  })

  it("'다음' 줄이 없는 화면(대화방·아이 폰)은 그대로", () => {
    document.body.innerHTML = '<main class="body"><input id="a"></main>'
    expect(shouldLift(document.getElementById('a')!)).toBe(false)
  })

  it('입력 중에는 아래 여백(typing), 벗어나면 뺀다', () => {
    document.body.innerHTML = '<main class="body"><input id="a"></main><div class="next"></div>'
    const off = installKeyboardFollow()
    const a = document.getElementById('a') as HTMLInputElement
    a.focus()
    expect(document.documentElement.classList.contains('typing')).toBe(true)
    a.blur()
    expect(document.documentElement.classList.contains('typing')).toBe(false)
    off()
  })
})

describe('자판 때문에 보이는 영역이 줄었을 때', () => {
  it('밀림·높이를 CSS 변수로 알리고 원래대로 돌아오면 뺀다', async () => {
    const { syncViewportVars } = await import('./keyboard')
    const vv = { offsetTop: 120, height: 400 }
    const win = Object.assign(Object.create(window), { visualViewport: vv, innerHeight: 800 }) as Window
    Object.defineProperty(win, 'document', { value: document })
    syncViewportVars(win)
    expect(document.documentElement.classList.contains('kb')).toBe(true)
    expect(document.documentElement.style.getPropertyValue('--vv-top')).toBe('120px')
    vv.offsetTop = 0
    vv.height = 800
    syncViewportVars(win)
    expect(document.documentElement.classList.contains('kb')).toBe(false)
  })
})

describe('D-B3-03 머리 줄에 가리지 않게', () => {
  it('칸 위 이름(.label)까지 머리 줄(.top) 아래로 내린다', () => {
    document.body.innerHTML =
      '<header class="top"></header><p class="label" id="l">약 이름</p><div class="field"><input id="a"></div>'
    const box = (top: number, bottom: number) => () => ({ top, bottom }) as DOMRect
    document.querySelector('.top')!.getBoundingClientRect = box(0, 86)
    document.getElementById('l')!.getBoundingClientRect = box(70, 90)
    document.querySelector('.field')!.getBoundingClientRect = box(96, 150)
    document.getElementById('a')!.getBoundingClientRect = box(100, 146)
    let by = 0
    const win = Object.assign(Object.create(window), {
      visualViewport: { offsetTop: 0, height: 400 },
      innerHeight: 800,
      scrollBy: (o: ScrollToOptions) => (by = o.top ?? 0),
    }) as Window
    Object.defineProperty(win, 'document', { value: document })
    keepFieldVisible(document.getElementById('a')!, win)
    // 이름 위(70)가 머리 줄 아래(86) + 8 보다 위라 24만큼 위로 되돌린다
    expect(by).toBe(-24)
  })
})
