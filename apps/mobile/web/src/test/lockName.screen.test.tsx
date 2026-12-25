// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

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
  })
})
