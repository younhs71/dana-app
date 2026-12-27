// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const bridge = vi.hoisted(() => ({
  checkUpdate: vi.fn(),
  restart: vi.fn(),
  features: vi.fn(),
  screen: { id: 'C7' },
  lockAlarm: vi.fn(),
}))
vi.mock('../bridge/core', () => ({
  DanaCore: { checkUpdate: bridge.checkUpdate, restart: bridge.restart, lockAlarm: bridge.lockAlarm },
}))
vi.mock('../data/localPrefs', () => ({ appFeatures: bridge.features }))
vi.mock('../data/changeLog', () => ({ currentScreen: () => bridge.screen.id }))

import { resetOtaLive, restScreen, SETTLE, startOtaLive } from '../app/otaLive'
import { notePhoneOpen, setAlarmShowing, takeLockAlarm } from '../app/phoneOpen'

function show(state: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}
const flush = () => vi.advanceTimersByTimeAsync(0)
/** 돌아온 뒤 알람 · 알림이 뜨는지 보는 틈까지 */
const settle = () => vi.advanceTimersByTimeAsync(SETTLE + 10)

describe('UT-OTA-01 쓰는 중 OTA 확인·적용', () => {
  afterEach(() => void vi.useRealTimers())
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 60_000)
    setAlarmShowing(false)
    resetOtaLive()
    bridge.lockAlarm.mockReset().mockResolvedValue({ occurrenceId: null })
    bridge.checkUpdate
      .mockReset()
      .mockResolvedValue({ web: 685, pending: 702, updateNative: false, updateRequired: false })
    bridge.restart.mockReset().mockResolvedValue(undefined)
    bridge.features.mockReset().mockResolvedValue({ update: true })
    bridge.screen.id = 'C7'
  })

  it('입력 화면은 쉬는 화면이 아니다', () => {
    expect(restScreen('C7')).toBe(true)
    expect(restScreen('E1')).toBe(true) // D-1226-64 어르신 홈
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
    await settle()
    expect(bridge.restart).toHaveBeenCalledTimes(1)
  })

  it('잠깐(30초 안) 나갔거나 입력 중 화면이면 다시 열지 않는다', async () => {
    let t = 1000
    await startOtaLive(() => t)
    show('hidden')
    await flush()
    t += 5_000
    show('visible')
    await settle()
    bridge.screen.id = 'MNA1'
    show('hidden')
    await flush()
    t += 60_000
    show('visible')
    await settle()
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
    await settle()
    expect(bridge.restart).not.toHaveBeenCalled()
  })

  /** 나갔다 돌아오면서 [open]이 일어나는 경우 */
  async function back(open: () => void) {
    let t = 1000
    await startOtaLive(() => t)
    show('hidden')
    await flush()
    await vi.advanceTimersByTimeAsync(31_000)
    t += 31_000
    show('visible')
    open()
    await settle()
  }

  it('D-1226-62: 약 알람 · 다시 여쭤보기가 앱을 띄웠으면 다시 열지 않는다', async () => {
    bridge.lockAlarm.mockResolvedValue({ occurrenceId: 'recheck:r1:1' })
    await back(() => void takeLockAlarm())
    expect(bridge.restart).not.toHaveBeenCalled()
  })

  it('D-1226-62: 알림을 눌러 연 것도, 알람 화면이 떠 있는 동안도 다시 열지 않는다', async () => {
    await back(notePhoneOpen)
    expect(bridge.restart).not.toHaveBeenCalled()
    resetOtaLive()
    setAlarmShowing(true)
    await back(() => undefined)
    expect(bridge.restart).not.toHaveBeenCalled()
  })
})
