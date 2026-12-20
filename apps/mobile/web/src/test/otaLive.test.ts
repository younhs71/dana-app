// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const bridge = vi.hoisted(() => ({
  checkUpdate: vi.fn(),
  restart: vi.fn(),
  features: vi.fn(),
  screen: { id: 'C7' },
}))
vi.mock('../bridge/core', () => ({ DanaCore: { checkUpdate: bridge.checkUpdate, restart: bridge.restart } }))
vi.mock('../data/localPrefs', () => ({ appFeatures: bridge.features }))
vi.mock('../data/changeLog', () => ({ currentScreen: () => bridge.screen.id }))

import { resetOtaLive, restScreen, startOtaLive } from '../app/otaLive'

function show(state: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('UT-OTA-01 쓰는 중 OTA 확인·적용', () => {
  beforeEach(() => {
    resetOtaLive()
    bridge.checkUpdate
      .mockReset()
      .mockResolvedValue({ web: 685, pending: 702, updateNative: false, updateRequired: false })
    bridge.restart.mockReset().mockResolvedValue(undefined)
    bridge.features.mockReset().mockResolvedValue({ update: true })
    bridge.screen.id = 'C7'
  })

  it('입력 화면은 쉬는 화면이 아니다', () => {
    expect(restScreen('C7')).toBe(true)
    expect(restScreen('MNA1')).toBe(false)
    expect(restScreen('TP1')).toBe(false)
  })

  it('30초 넘게 나갔다 쉬는 화면으로 돌아오면 다시 연다', async () => {
    let t = 1000
    await startOtaLive(() => t)
    show('hidden')
    await flush()
    t += 31_000
    show('visible')
    await flush()
    expect(bridge.restart).toHaveBeenCalledTimes(1)
  })

  it('잠깐(30초 안) 나갔거나 입력 중 화면이면 다시 열지 않는다', async () => {
    let t = 1000
    await startOtaLive(() => t)
    show('hidden')
    await flush()
    t += 5_000
    show('visible')
    await flush()
    bridge.screen.id = 'MNA1'
    show('hidden')
    await flush()
    t += 60_000
    show('visible')
    await flush()
    expect(bridge.restart).not.toHaveBeenCalled()
  })

  it('새 APK가 필요한 묶음이나 업데이트 기능 없는 앱이면 다시 열지 않는다', async () => {
    bridge.checkUpdate.mockResolvedValue({ web: 685, pending: 702, updateNative: true, updateRequired: false })
    let t = 1000
    await startOtaLive(() => t)
    show('hidden')
    await flush()
    t += 60_000
    show('visible')
    await flush()
    expect(bridge.restart).not.toHaveBeenCalled()
  })
})
