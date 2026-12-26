// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const ver = vi.hoisted(() => ({ web: 1072 }))
vi.mock('@capacitor/core', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  return { ...m, Capacitor: { ...(m.Capacitor as object), isNativePlatform: () => true } }
})
vi.mock('../bridge/core', () => ({
  DanaCore: { appInfo: async () => ({ native: 1072, web: ver.web, bridge: 5 }) },
}))

import { appFeatures, resetAppFeatures } from '../data/localPrefs'
import { AppInfo } from '../screens/AppInfo'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

afterEach(() => resetAppFeatures())

describe('D-1226-27 X14 화면 판은 지금 돌고 있는 판', () => {
  it('UT-X14-W01: 새 화면이 확정되기 전에 물어 둔 앞 판(1072)이 아니라 새 판(1080)을 보인다', async () => {
    expect((await appFeatures())?.web).toBe(1072)
    ver.web = 1080
    const { ctx, me } = await selfCtx()
    renderWith(<AppInfo onBack={vi.fn()} doc={vi.fn()} />, ctx, me, me)
    await act(async () => void (await settle(60)))
    const text = screen.getByTestId('X14-versions').textContent
    expect(text).toContain('0.1.1072')
    expect(text).toContain('화면 판1080')
  })
})
