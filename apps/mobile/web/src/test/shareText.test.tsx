// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** 12/19 실기기: '링크 보내기'를 눌러도 공유 창이 안 뜸 — 앱(WebView)에는 navigator.share가 없어 폰 공유 창(브리지)으로 연다 */
const bridge = vi.hoisted(() => ({ shareText: vi.fn(), appInfo: vi.fn(), native: { on: false } }))
vi.mock('@capacitor/core', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  return { ...m, Capacitor: { ...(m.Capacitor as object), isNativePlatform: () => bridge.native.on } }
})
vi.mock('../bridge/core', () => ({ DanaCore: { shareText: bridge.shareText, appInfo: bridge.appInfo } }))

import { resetAppFeatures } from '../data/localPrefs'
import { shareText } from '../data/shareText'
import { InviteCode } from '../ui/InviteCode'
import { renderWith } from './render'

const inv = {
  invite_id: 'i1',
  link_token: 'tok',
  code: '482915',
  link_expires_at: '2099-01-01T00:00:00Z',
  code_expires_at: '2099-01-01T00:00:00Z',
}

beforeEach(() => {
  resetAppFeatures()
  bridge.shareText.mockReset().mockResolvedValue(undefined)
  bridge.appInfo.mockReset().mockResolvedValue({ native: 1, web: 1, bridge: 2, shareText: true })
})
afterEach(() => {
  bridge.native.on = false
  vi.unstubAllGlobals()
})

describe('글 공유(shareText)', () => {
  it('앱 안(shareText 있는 APK)은 navigator.share가 없어도 폰 공유 창으로 연다', async () => {
    bridge.native.on = true
    expect(await shareText('초대 글')).toBe('shared')
    expect(bridge.shareText).toHaveBeenCalledWith({ text: '초대 글' })
  })

  it('폰 공유 창이 실패하면 failed', async () => {
    bridge.native.on = true
    bridge.shareText.mockRejectedValue(new Error('x'))
    expect(await shareText('초대 글')).toBe('failed')
  })

  it('브라우저는 navigator.share, 없으면 복사', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, share })
    expect(await shareText('a')).toBe('shared')
    expect(share).toHaveBeenCalledWith({ text: 'a' })
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    expect(await shareText('b')).toBe('copied')
    expect(writeText).toHaveBeenCalledWith('b')
  })

  it('초대 코드의 링크 보내기: 안내 글 + 초대 주소를 폰 공유 창으로', async () => {
    bridge.native.on = true
    renderWith(<InviteCode inv={inv} who="코드" text="하늘이의 기록을 같이 봐요" onRenew={vi.fn()} />)
    await act(async () => {
      fireEvent.click(screen.getByText('링크 보내기'))
    })
    expect(bridge.shareText).toHaveBeenCalledTimes(1)
    const text = bridge.shareText.mock.calls[0][0].text as string
    expect(text.startsWith('하늘이의 기록을 같이 봐요\n')).toBe(true)
    expect(text).toContain('tok')
  })
})
