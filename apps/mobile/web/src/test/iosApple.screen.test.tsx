// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiRequest } from '../api/client'
import { demoAccount, knownAccount, noteAccount, providerOf, serverAccount } from '../data/account'
import * as consentText from '../data/consentText'
import { onIphone } from '../data/consentText'
import { AccountScreen, AccountSheet } from '../screens/Account'
import { renderWith } from './render'
import { selfCtx } from './scenarioKit'

const apple = vi.hoisted(() => vi.fn())
vi.mock('../bridge/core', async (real) => ({ ...(await real<object>()), DanaCore: { appleSignIn: apple } }))

const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const TOKEN = `x.${btoa('{"iss":"https://appleid.apple.com"}')}.x`

describe('아이폰에서 Apple로 가입 (APP-IOS-01, 명세 v4.137)', () => {
  beforeEach(() => {
    localStorage.clear()
    apple.mockReset().mockResolvedValue({ idToken: TOKEN, reason: null, code: 'code-1' })
    Object.defineProperty(window, 'webkit', { value: { messageHandlers: { bridge: {} } }, configurable: true })
  })
  afterEach(() => void Reflect.deleteProperty(window, 'webkit'))

  it('UT-IOS-29 AC1: 카카오 · Apple · Google 차례이고, 동의 글에 Apple이 있다', async () => {
    const { ctx, me } = await selfCtx()
    ctx.account = demoAccount('off-apple')
    renderWith(<AccountSheet why="keep" onJoined={vi.fn()} onSwitched={vi.fn()} onClose={vi.fn()} />, ctx, me, me)
    await settle()
    const ids = ['AC1-kakao', 'AC1-apple', 'AC1-google'].map((x) => screen.getByTestId(x))
    expect(ids.map((x) => x.textContent)).toEqual(['카카오 로그인', 'Apple로 가입하기', 'Google로 가입하기'])
    expect(ids[1].compareDocumentPosition(ids[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(screen.getByText('자세히'))
    await settle()
    expect(screen.getByText(/Apple이 알려 주는 고유 번호/)).toBeTruthy()
    expect(screen.getByText(/\(한국\), Apple Inc\.\(미국\) 또는 Google LLC가/)).toBeTruthy()
    const rows = Object.values(consentText).flat() as unknown[]
    const push = JSON.stringify(rows).match(/알림: Google LLC\([^)]*\)/)?.[0] ?? ''
    expect(onIphone(push)).toBe('알림: Apple Inc.(애플 푸시 알림, 미국 등)')
  })

  it('UT-IOS-30 AC1: Apple이 없는 앱(안드로이드 · 등록 전 아이폰)에는 단추가 없다', async () => {
    const { ctx, me } = await selfCtx()
    ctx.account = demoAccount('off')
    renderWith(<AccountSheet why="keep" onJoined={vi.fn()} onSwitched={vi.fn()} onClose={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.queryByTestId('AC1-apple')).toBeNull()
    expect(screen.getByTestId('AC1-kakao')).toBeTruthy()
  })

  it('D-0102-04 AC1: Google을 못 쓰는 아이폰 앱이면 카카오만 보인다. 대신할 것이 없으면 그대로 둔다', async () => {
    const { ctx, me } = await selfCtx()
    const sheet = () => <AccountSheet why="keep" onJoined={vi.fn()} onSwitched={vi.fn()} onClose={vi.fn()} />
    ctx.account = { ...demoAccount('off'), google: async () => false }
    const first = renderWith(sheet(), ctx, me, me)
    await settle()
    expect(screen.getByTestId('AC1-kakao')).toBeTruthy()
    expect(screen.queryByTestId('AC1-google')).toBeNull()
    first.unmount()
    ctx.account = { ...demoAccount('off-google'), google: async () => false }
    renderWith(sheet(), ctx, me, me)
    await settle()
    expect(screen.getByTestId('AC1-google')).toBeTruthy()
  })

  it('UT-IOS-31 X7g: Apple로 가입한 사람', async () => {
    const { ctx, me } = await selfCtx()
    ctx.account = demoAccount('apple')
    renderWith(<AccountScreen onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByText('Apple 계정 연결됨')).toBeTruthy()
    expect(screen.getByText(/폰을 바꿔도 Apple로 로그인하면/)).toBeTruthy()
    noteAccount('p', true, 'apple')
    expect(knownAccount('p')).toEqual({ linked: true, provider: 'apple' })
  })

  it('UT-IOS-32 연결을 끊으면 Apple 쪽부터 끊고, 창을 닫아도 다나 쪽은 끊긴다', async () => {
    const sent: string[] = []
    const account = serverAccount((async (r: ApiRequest) => {
      sent.push(`${r.method} ${r.path}`)
      return { status: 200, data: { linked: false } }
    }) as never)
    expect(providerOf(TOKEN)).toBe('apple')
    await account.link(TOKEN)
    await account.unlink('apple')
    expect(sent).toEqual(['POST /v1/identity/apple', 'POST /v1/identity/apple/revoke', 'DELETE /v1/identity/apple'])
    sent.length = 0
    apple.mockResolvedValue({ idToken: null, reason: 'cancel', code: null })
    await account.unlink('apple')
    await account.leave('kakao')
    expect(sent).toEqual(['DELETE /v1/identity/apple'])
  })
})
