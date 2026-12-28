// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const bridge = vi.hoisted(() => ({ next: null as string | null }))
vi.mock('@capacitor/core', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  return { ...m, Capacitor: { ...(m.Capacitor as object), isNativePlatform: () => true } }
})
vi.mock('../bridge/core', () => ({
  DanaCore: {
    // 폰처럼 한 번만 건넨다
    lockAlarm: () => {
      const occurrenceId = bridge.next
      bridge.next = null
      return Promise.resolve({ occurrenceId })
    },
  },
}))

import { HOLD_MS, useLockAlarm } from '../app/useLockAlarm'

const PAIN = 'recheck:r1:1'

/** 화면이 이미 보이는 채 폰이 새 알람을 건넨다(visibilitychange 없음) */
const ring = (id: string) =>
  act(async () => {
    bridge.next = id
    window.dispatchEvent(new Event('danaLink'))
    await vi.advanceTimersByTimeAsync(0)
  })

async function open(id: string) {
  bridge.next = id
  const h = renderHook(() => useLockAlarm())
  await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
  return h.result
}

describe('D-1226-84: 앞 알람이 화면에 남은 채 다음 알람이 온다', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('다시 여쭤보기가 떠 있어도 약 알람으로 바로 바뀐다', async () => {
    const r = await open(PAIN)
    expect(r.current.lockOcc).toBe(PAIN)
    await ring('dose-1')
    expect(r.current.lockOcc).toBe('dose-1')
    act(() => r.current.closeLock())
    expect(r.current.lockOcc).toBeNull()
  })

  it('화면이 보이기 전에 같은 알람 신호가 두 번 와도 한 번만 뜬다(에뮬레이터 로그의 순서)', async () => {
    const r = await open(PAIN)
    const show = (state: 'hidden' | 'visible') => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }
    act(() => show('hidden'))
    await ring('dose-1')
    await ring('dose-1')
    await act(async () => {
      show('visible')
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(r.current.lockOcc).toBe('dose-1')
    act(() => r.current.closeLock())
    expect(r.current.lockOcc).toBeNull()
  })

  it('답하지 않은 앞 약 알람이 남아 있으면 다음 약 알람으로 바뀐다', async () => {
    const r = await open('dose-1')
    await act(async () => void (await vi.advanceTimersByTimeAsync(HOLD_MS)))
    await ring('dose-2')
    expect(r.current.lockOcc).toBe('dose-2')
  })

  it('같은 때 온 알람은 누르려던 화면을 바꾸지 않고, 답하면 이어서 뜬다', async () => {
    const r = await open('dose-1')
    await ring('dose-2')
    await ring(PAIN)
    expect(r.current.lockOcc).toBe('dose-1')
    // 답함 · 누름이 겹쳐 두 번 닫아도 뒤의 알람을 건너뛰지 않는다
    const close = r.current.closeLock
    act(() => {
      close()
      close()
    })
    expect(r.current.lockOcc).toBe('dose-2')
    act(() => r.current.closeLock())
    expect(r.current.lockOcc).toBe(PAIN)
  })

  it('초대 링크처럼 알람 없는 신호에는 그대로다', async () => {
    const r = await open('dose-1')
    await act(async () => {
      window.dispatchEvent(new Event('danaLink'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(r.current.lockOcc).toBe('dose-1')
  })

  it('잠기지 않은 폰: 알람 화면이 떠 있으면 새 약 알람으로 바뀌고, 앱을 쓰는 중이면 뜨지 않는다', async () => {
    const r = await open('dose-1')
    // Capacitor는 넘긴 값을 이벤트에 그대로 붙인다
    const headsUp = (occurrenceId: string) =>
      act(() => void window.dispatchEvent(Object.assign(new Event('danaRing'), { occurrenceId })))
    await act(async () => void (await vi.advanceTimersByTimeAsync(HOLD_MS)))
    headsUp('dose-2')
    expect(r.current.lockOcc).toBe('dose-2')
    // 1분 안에 겹치면 앞 화면을 두고 답한 뒤 이어서
    headsUp('dose-3')
    expect(r.current.lockOcc).toBe('dose-2')
    act(() => r.current.closeLock())
    expect(r.current.lockOcc).toBe('dose-3')
    act(() => r.current.closeLock())
    headsUp('dose-4')
    expect(r.current.lockOcc).toBeNull()
  })

  it('울렸다는 신호와 앱을 띄우는 신호가 함께 와도 한 번만 뜬다', async () => {
    const r = await open('dose-1')
    const rang = (occurrenceId: string) =>
      act(() => void window.dispatchEvent(Object.assign(new Event('danaRing'), { occurrenceId })))
    await act(async () => void (await vi.advanceTimersByTimeAsync(HOLD_MS)))
    rang('dose-2')
    await ring('dose-2')
    // 1분 안에 겹쳐 뒤에 줄 선 알람도 두 번 서지 않는다
    rang('dose-3')
    await ring('dose-3')
    expect(r.current.lockOcc).toBe('dose-2')
    act(() => r.current.closeLock())
    expect(r.current.lockOcc).toBe('dose-3')
    act(() => r.current.closeLock())
    expect(r.current.lockOcc).toBeNull()
  })
})
