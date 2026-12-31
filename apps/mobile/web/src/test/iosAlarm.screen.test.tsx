// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localGet, localSet } from '../data/localPrefs'
import { RingSettings } from '../screens/Ring'
import { AlarmSettings } from '../screens/Settings'
import { renderWith } from './render'
import { selfCtx } from './scenarioKit'

const play = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../bridge/core', async (real) => ({
  ...(await real<object>()),
  DanaCore: { playRing: play, appInfo: async () => ({}) },
}))

const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => screen.getByTestId(id)
const click = async (e: HTMLElement) => {
  fireEvent.click(e)
  await settle()
}

describe('아이폰 약 알람 설정 (APP-IOS-02, 명세 v4.134)', () => {
  beforeEach(() => {
    localStorage.clear()
    Object.defineProperty(window, 'webkit', { value: { messageHandlers: { bridge: {} } }, configurable: true })
  })
  afterEach(() => void Reflect.deleteProperty(window, 'webkit'))

  it('UT-IOS-21 X5a: 알람 · 보통 알림 가운데 고르고, 알람을 고르면 허락을 묻는다', async () => {
    const { ctx, me } = await selfCtx()
    const ask = vi.spyOn(ctx.store, 'requestPermission').mockResolvedValue(undefined)
    renderWith(<RingSettings onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(byId('X5a-ring-sv').textContent).toBe('알람으로 울리기')
    expect(screen.queryByTestId('X5a-ring-v')).toBeNull()
    await click(byId('X5a-ring-n'))
    expect(await localGet('ring')).toBe('n')
    expect(byId('X5a-ring-n').getAttribute('aria-checked')).toBe('true')
    expect(ask).not.toHaveBeenCalled()
    await click(byId('X5a-ring-sv'))
    expect(ask).toHaveBeenCalledWith('exactAlarm', { settings: true })
    expect(screen.getByText(/Face ID로 잠그면 알람이 울리지 않아요/)).toBeTruthy()
  })

  it('UT-IOS-22 X5a: 소리를 고르면 저장하고 들려준다', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<RingSettings onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(byId('X5a-sound-basic').getAttribute('aria-checked')).toBe('true')
    await click(byId('X5a-sound-bell'))
    expect(await localGet('ring_sound')).toBe('bell')
    expect(play).toHaveBeenCalledWith({ sound: 'bell' })
  })

  it('UT-IOS-23 X5: 밤 정리가 보이고, 보통 알림이면 알람 허락 줄이 없고, 푸시 시험은 없다', async () => {
    const { ctx, me } = await selfCtx()
    ctx.store.alarmStatus = async () => ({ notifications: true, exactAlarm: false })
    renderWith(<AlarmSettings onBack={vi.fn()} lifeTime={vi.fn()} ring={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByText('밤 정리 알람')).toBeTruthy()
    expect(screen.getByText('알람 울리기')).toBeTruthy()
    expect(screen.queryByText('배터리 제한 풀기')).toBeNull()
    expect(screen.queryByText('알림 시험 보내기')).toBeNull()
    await act(async () => localSet('ring', 'n'))
    await settle()
    expect(screen.queryByText('알람 울리기')).toBeNull()
  })
})
