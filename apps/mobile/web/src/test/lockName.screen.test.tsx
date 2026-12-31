// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@capacitor/core', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  return { ...m, Capacitor: { ...(m.Capacitor as object), isNativePlatform: () => true } }
})
vi.mock('../bridge/core', async (orig) => ({
  ...((await orig()) as object),
  DanaCore: { appInfo: () => Promise.resolve({ lock: true }) },
}))

import { Display } from '../screens/Display'
import { renderWith } from './render'
import { selfCtx } from './scenarioKit'

describe('UT-X6-V09 지문으로 잠그기(명세 v4.42)', () => {
  it('UT-X6-V09: 줄 이름 · 기본 끔', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<Display onBack={vi.fn()} />, ctx, me, me)
    const row = (await screen.findByText('지문으로 잠그기')).closest('button') as HTMLElement
    expect(row.getAttribute('aria-checked')).toBe('false')
    expect(row.textContent).toContain('약 알림은 잠겨도 와요')
    expect(screen.getByTestId('X6-capture')).toBeTruthy()
  })
})

describe('아이폰의 X6 (APP-IOS-04, 명세 v4.126)', () => {
  afterEach(() => void Reflect.deleteProperty(window, 'webkit'))
  it('Face ID로 적고, 화면 캡처 막기 줄이 없다', async () => {
    Object.defineProperty(window, 'webkit', { value: { messageHandlers: { bridge: {} } }, configurable: true })
    const { ctx, me } = await selfCtx()
    renderWith(<Display onBack={vi.fn()} />, ctx, me, me)
    expect(await screen.findByText('Face ID로 잠그기')).toBeTruthy()
    expect(screen.queryByText(/지문/)).toBeNull()
    expect(screen.queryByTestId('X6-capture')).toBeNull()
  })
})
