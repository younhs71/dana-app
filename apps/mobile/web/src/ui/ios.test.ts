// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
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
