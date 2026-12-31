// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addBack, resetBackClock } from './back'
import { EDGE_EVENT, installEdgeBack } from './edgeBack'
import { fitIos } from './ios'

const meta = () => document.querySelector('meta[name="viewport"]')!.getAttribute('content')
const bridge = (v: unknown) => Object.defineProperty(window, 'webkit', { value: v, configurable: true })

describe('아이폰 자리 맞춤 (APP-IOS-11 · 12)', () => {
  afterEach(() => {
    bridge(undefined)
    document.documentElement.classList.remove('ios')
  })
  it('안드로이드와 웹에서는 화면 설정을 건드리지 않는다', () => {
    document.head.innerHTML = '<meta name="viewport" content="width=device-width, initial-scale=1.0" />'
    fitIos()
    expect(meta()).toBe('width=device-width, initial-scale=1.0')
    expect(document.documentElement.classList.contains('ios')).toBe(false)
  })
  it('아이폰 껍데기에서는 시계 자리를 알고, 입력칸을 눌러도 커지지 않는다', () => {
    document.head.innerHTML = '<meta name="viewport" content="width=device-width, initial-scale=1.0" />'
    bridge({ messageHandlers: { bridge: {} } })
    fitIos()
    expect(meta()).toContain('viewport-fit=cover')
    expect(meta()).toContain('maximum-scale=1')
    expect(document.documentElement.classList.contains('ios')).toBe(true)
  })
})

describe('왼쪽 끝 밀기 (APP-IOS-05)', () => {
  const swipe = (el: Element, x: number, to: number, y = 300) => {
    const t = (type: string, cx: number, cy: number) => {
      const e = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
      const p = [{ clientX: cx, clientY: cy }]
      Object.assign(e, { touches: type === 'touchend' ? [] : p, changedTouches: p })
      el.dispatchEvent(e)
    }
    t('touchstart', x, 300)
    t('touchend', to, y)
  }
  const setup = (goes: boolean) => {
    resetBackClock()
    document.body.innerHTML = '<p></p>'
    const back = vi.fn(() => goes)
    const inner = vi.fn()
    document.body.addEventListener('touchend', inner)
    const off = [addBack(1, back), installEdgeBack(), () => document.body.removeEventListener('touchend', inner)]
    return { p: document.querySelector('p')!, back, inner, off: () => off.forEach((f) => f()) }
  }
  it('끝에서 밀면 뒤로 가고, 화면의 날짜 밀기는 받지 않는다', () => {
    const s = setup(true)
    swipe(s.p, 5, 200)
    expect(s.back).toHaveBeenCalledTimes(1)
    expect(s.inner).not.toHaveBeenCalled()
    s.off()
  })
  it('돌아갈 곳이 없으면(홈) 어제로 넘기라고 알린다', () => {
    const s = setup(false)
    const edge = vi.fn()
    window.addEventListener(EDGE_EVENT, edge, { once: true })
    swipe(s.p, 5, 200)
    expect(s.back).toHaveBeenCalledTimes(1)
    expect(edge).toHaveBeenCalledTimes(1)
    expect(s.inner).not.toHaveBeenCalled()
    s.off()
  })
  it('가운데에서 시작하거나 짧거나 비스듬하면 뒤로 가지 않는다', () => {
    const s = setup(true)
    swipe(s.p, 100, 300)
    swipe(s.p, 5, 50)
    swipe(s.p, 5, 200, 450)
    expect(s.back).not.toHaveBeenCalled()
    s.off()
  })
})
