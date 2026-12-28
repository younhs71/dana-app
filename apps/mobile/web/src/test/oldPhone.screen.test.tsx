// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const phone = vi.hoisted(() => ({
  why: null as Record<string, unknown> | null,
  me: 'p1' as string | undefined,
  finish: null as null | (() => void),
  seen: vi.fn(async () => ({})),
}))
vi.mock('@capacitor/core', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  return { ...m, Capacitor: { ...(m.Capacitor as object), isNativePlatform: () => true } }
})
vi.mock('../bridge/core', async (orig) => {
  const mine: Record<string, unknown> = {
    appInfo: async () => ({ released: true }),
    released: async () => ({ why: phone.why }),
    releasedSeen: phone.seen,
    dbSelect: async () => ({ rows: [] }),
    doses: async () => ({ doses: [] }),
    // 비우기가 늦는 폰: 시험이 끝낼 때까지 받기가 답하지 않는다
    syncNow: () => new Promise((r) => (phone.finish = () => r({ ok: true, me: phone.me }))),
  }
  return {
    ...((await orig()) as object),
    DanaCore: new Proxy(mine, { get: (t, k) => (k === 'then' ? undefined : (t[k as string] ?? (async () => ({})))) }),
  }
})
// 폰 DB에 하늘이가 있는 채로 켠 폰(서버에는 아직 못 닿음)
vi.mock('../app/startup', async (orig) => ({
  ...((await orig()) as object),
  startUp: async (o: { show: (s: { me: string; link: null }) => void }) => o.show({ me: 'p1', link: null }),
}))

import { App } from '../App'
import { rememberMe } from '../app/myself'
import { resetAppFeatures } from '../data/localPrefs'
import { clearRevoked, isRevoked, releasedWhy } from '../data/revoked'
import { nativeStore } from '../data/store'
import { settle } from './scenarioKit'

const wait = () => act(async () => void (await settle(30)))

beforeEach(() => {
  localStorage.clear()
  resetAppFeatures()
  Object.assign(phone, { why: null, me: 'p1', finish: null })
  phone.seen.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined) // jsdom에는 새로 고침이 없다
})
afterEach(() => {
  cleanup()
  clearRevoked()
  vi.restoreAllMocks()
})

describe('옮기기가 끝난 이전 폰을 켜 둔 채', () => {
  it('IT-WDR-O00r-03: 폰이 비워지면 받기를 기다리지 않고 바로 까닭 화면, [확인]은 다 비운 뒤 첫 화면으로', async () => {
    rememberMe('p1')
    render(<App />)
    await wait()
    expect(screen.queryByTestId('O00r-next')).toBeNull()
    phone.why = { reason: 'transfer', new_phone: 'Galaxy S26' }
    phone.me = undefined
    await act(async () => {
      window.dispatchEvent(new Event('danaReleased'))
      await settle(30)
    })
    // 아직 비우는 중인데도 옛 홈은 없다
    expect(phone.finish).not.toBeNull()
    expect(document.body.textContent).toContain('다른 폰에서 이어 쓰고 있어요')
    await act(async () => {
      fireEvent.click(screen.getByTestId('O00r-next'))
      await settle(30)
    })
    expect(phone.seen).not.toHaveBeenCalled()
    await act(async () => {
      phone.finish!()
      await settle(30)
    })
    expect(phone.seen).toHaveBeenCalled()
    expect(isRevoked()).toBe(false)
    expect(localStorage.getItem('dana.me')).toBeNull()
  })

  it('IT-WDR-O00r-04: 신호가 없는 앱도 받기에서 사람이 없어진 것을 알면 까닭을 적는다. 다른 까닭은 두고 본다', async () => {
    const sync = async () => {
      const done = nativeStore.sync()
      phone.finish!()
      await done
    }
    rememberMe('p1')
    phone.me = undefined
    phone.why = { reason: 'erase' }
    await sync()
    expect(isRevoked()).toBe(false)
    phone.why = { reason: 'account' }
    await sync()
    expect(releasedWhy().reason).toBe('account')
  })
})
