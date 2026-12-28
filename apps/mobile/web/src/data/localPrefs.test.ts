import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const appInfo = vi.hoisted(() => vi.fn())
vi.mock('@capacitor/core', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  return { ...m, Capacitor: { ...(m.Capacitor as object), isNativePlatform: () => true } }
})
vi.mock('../bridge/core', async (orig) => ({ ...((await orig()) as object), DanaCore: { appInfo } }))

import { serverAccount } from './account'
import { appFeatures, openBridge, resetAppFeatures } from './localPrefs'

/** Capacitor 8.6.2 MessageHandler: 화면을 다시 읽은 뒤 첫 물음의 답은 앞 화면으로 가서 사라질 수 있다 */
const lostFirst = () => {
  let n = 0
  appInfo.mockImplementation(() =>
    n++ ? Promise.resolve({ native: 1, released: true }) : new Promise(() => undefined),
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  resetAppFeatures()
  appInfo.mockReset()
})
afterEach(() => vi.useRealTimers())

describe('화면을 다시 읽은 뒤 첫 물음의 답을 잃어도', () => {
  it('UT-RST-J01: 버리는 물음을 먼저 보내 기능 표시는 바로 받는다', async () => {
    lostFirst()
    openBridge()
    await expect(appFeatures()).resolves.toMatchObject({ released: true })
    expect(appInfo).toHaveBeenCalledTimes(2)
  })

  it('UT-RST-J02: 기능 표시의 답을 잃으면 다시 물어 가입 확인(preview)이 멈추지 않는다', async () => {
    lostFirst()
    const call = vi.fn(async () => ({ status: 200, data: { found: 'none' } }))
    const found = serverAccount(call as never).preview('a.e30.c')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(call).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_500)
    await expect(found).resolves.toEqual({ found: 'none' })
  })

  it('UT-RST-J03: 끝내 답이 없으면 모르는 것으로 두고, 다음에 다시 묻는다', async () => {
    appInfo.mockImplementation(() => new Promise(() => undefined))
    const none = appFeatures()
    await vi.advanceTimersByTimeAsync(11_000)
    await expect(none).resolves.toBeNull()
    appInfo.mockResolvedValue({ native: 1 })
    await expect(appFeatures()).resolves.toEqual({ native: 1 })
  })
})
