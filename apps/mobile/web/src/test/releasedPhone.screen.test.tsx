// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const bridge = vi.hoisted(() => ({ info: {} as Record<string, unknown>, released: vi.fn(), releasedSeen: vi.fn() }))
vi.mock('@capacitor/core', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  return { ...m, Capacitor: { ...(m.Capacitor as object), isNativePlatform: () => true } }
})
vi.mock('../bridge/core', async (orig) => ({
  ...((await orig()) as object),
  DanaCore: { appInfo: async () => bridge.info, released: bridge.released, releasedSeen: bridge.releasedSeen },
}))

import { askReleased, releasedSeen } from '../app/releasedPhone'
import type { DanaMediaPlugin } from '../bridge/media'
import { serverAccount } from '../data/account'
import { resetAppFeatures } from '../data/localPrefs'
import { resetDone, resetStarted, resetWiped } from '../data/resetMark'
import { clearRevoked, isRevoked, markRevoked, releasedWhy, sweepReleased } from '../data/revoked'
import { memoryPhone, setSymptomMedia } from '../data/symptomMedia'
import { ReleasedPhone } from '../screens/Released'
import { TestScope } from '../ui/kit'
import { renderWith } from './render'
import { settle } from './scenarioKit'

/** WDR-1 이전 폰(D-1226-58 · FR-PLT-027 · 032): 폰이 적어 둔 까닭, 다나 앨범 보내기 · 지우기 */
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
    await settle(20)
  })
}
const open = async (reason: string, phone: DanaMediaPlugin) => {
  setSymptomMedia(phone)
  const done = vi.fn()
  renderWith(
    <TestScope id="O00r">
      <ReleasedPhone why={{ reason }} onDone={done} />
    </TestScope>,
  )
  await act(async () => void (await settle(20)))
  return done
}
const none = () => ({ cancelled: true }) as never

beforeEach(() => {
  localStorage.clear()
  resetAppFeatures()
  bridge.info = {}
  bridge.released.mockReset()
  bridge.releasedSeen.mockReset().mockResolvedValue({})
})
afterEach(() => setSymptomMedia(null))

describe('폰이 적어 둔 까닭', () => {
  it('IT-WDR-O00r-01: 새 앱이면 화면이 꺼진 사이의 까닭을 받아 적고, [확인] 뒤 폰 표시도 거둔다', async () => {
    bridge.info = { released: true }
    bridge.released.mockResolvedValue({ why: { reason: 'transfer', new_phone: 'Galaxy S22' } })
    await askReleased()
    expect(releasedWhy()).toMatchObject({ reason: 'transfer', new_phone: 'Galaxy S22' })
    await releasedSeen()
    expect(bridge.releasedSeen).toHaveBeenCalled()
  })

  it('UT-WDR-O00r-03: 옛 앱에는 묻지 않고, 쓰던 폰(까닭 없음)은 그대로', async () => {
    await askReleased()
    expect(bridge.released).not.toHaveBeenCalled()
    resetAppFeatures()
    bridge.info = { released: true }
    bridge.released.mockResolvedValue({ why: null })
    await askReleased()
    expect(isRevoked()).toBe(false)
  })

  it('UT-WDR-O00e-02: 스스로 초기화한 폰은 까닭을 적지 않고 폰 표시를 거둔다(다시 켜도 O00e가 또 안 나옴)', async () => {
    bridge.info = { released: true }
    bridge.released.mockResolvedValue({ why: { reason: 'erase' } })
    const seen = async () => {
      bridge.releasedSeen.mockClear()
      await askReleased()
      expect(isRevoked()).toBe(false)
      expect(bridge.releasedSeen).toHaveBeenCalledOnce()
    }
    resetDone()
    await seen() // 아직 비우는 중
    resetWiped()
    await seen() // 다 비움, O00e
    resetDone()
    resetStarted()
    await seen() // 인터넷이 없어 못 비운 채 [시작하기]
  })

  it('UT-WDR-O00r-04: 화면 저장소는 까닭만 남기고 비운다', () => {
    localStorage.setItem('dana.me', 'x')
    localStorage.setItem('dana.anything', '못 보낸 문의')
    markRevoked({ reason: 'account' })
    sweepReleased()
    expect(Object.keys(localStorage)).toEqual(['dana.revoked'])
    clearRevoked()
  })

  it('UT-WDR-O03r2-04: 비밀번호를 다시 물을 수 있는 앱만 그렇다고 알린다', async () => {
    const sent: unknown[] = []
    const call = async (r: { body?: unknown }) => {
      sent.push(r.body)
      return { status: 200, data: { found: 'none' } }
    }
    const a = serverAccount(call as never)
    await a.preview('a.e30.c')
    resetAppFeatures()
    bridge.info = { kakaoReauth: true }
    await a.preview('a.e30.c')
    expect(sent).toEqual([{ id_token: 'a.e30.c' }, { id_token: 'a.e30.c', can_reauth: true }])
  })
})

describe('O00r 다나 앨범 · O00rs', () => {
  it('IT-WDR-O00rs-01: 안 보내고 [확인]이면 한 번 알리고, 그래도 마칠 수 있다', async () => {
    const done = await open('account', memoryPhone(none, 3))
    expect(screen.getByTestId('O00r-send').textContent).toContain('3장이 있어요')
    await tap('O00r-next')
    expect(done).not.toHaveBeenCalled()
    await tap('O00rs-skip')
    expect(done).toHaveBeenCalledOnce()
  })

  it('UT-WDR-O00rs-02: 보낸 뒤에는 [확인]에서 묻지 않는다', async () => {
    const done = await open('account', memoryPhone(none, 3))
    await tap('O00r-send')
    await tap('O00r-next')
    expect(done).toHaveBeenCalledOnce()
  })

  it('UT-WDR-O00rs-03: [지우기]는 되살릴 수 없다고 알린 뒤에만 지운다', async () => {
    const phone = memoryPhone(none, 3)
    await open('account', phone)
    await tap('O00r-delete')
    expect(document.body.textContent).toContain('지우면 되살릴 수 없어요')
    expect((await phone.albumStats()).photos).toBe(3)
    await tap('O00rs-delete')
    expect((await phone.albumStats()).photos).toBe(0)
    expect(screen.queryByTestId('O00r-delete')).toBeNull()
  })

  it('UT-WDR-O00rs-04: 사진이 없거나 보낼 수 없는 옛 앱이면 두 줄도 물음도 없다', async () => {
    const old = memoryPhone(none, 3)
    const stats = old.albumStats
    old.albumStats = async () => ({ ...(await stats()), sent: undefined })
    const done = await open('account', old)
    expect(screen.queryByTestId('O00r-send')).toBeNull()
    await tap('O00r-next')
    expect(done).toHaveBeenCalledOnce()
  })

  it('UT-WDR-O00rs-05: 옮긴 것이 아니면 보내기 줄이 없고 [확인]에서 묻지 않는다', async () => {
    const done = await open('admin', memoryPhone(none, 1))
    expect(screen.queryByTestId('O00r-send')).toBeNull()
    expect(screen.getByTestId('O00r-delete')).toBeTruthy()
    await tap('O00r-next')
    expect(done).toHaveBeenCalledOnce()
  })
})
