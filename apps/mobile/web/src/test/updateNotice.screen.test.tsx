// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const bridge = vi.hoisted(() => ({ restart: vi.fn(async () => undefined), open: vi.fn() }))
vi.mock('../bridge/core', async (orig) => {
  const m = await orig<typeof import('../bridge/core')>()
  const real = m.DanaCore as unknown as Record<string, unknown>
  return {
    ...m,
    DanaCore: new Proxy({} as typeof m.DanaCore, {
      get: (_, k: string) => (k === 'restart' ? bridge.restart : real[k]),
    }),
  }
})
vi.mock('../data/update', async (orig) => ({
  ...(await orig<typeof import('../data/update')>()),
  openDownload: bridge.open,
}))

import { useApp } from '../app/context'
import { memoryPeople } from '../data/people'
import { serverSupport } from '../data/support'
import { noteNewNative, noteWebReady, resetUpdateNotice } from '../data/updateNotice'
import { AppInfo } from '../screens/AppInfo'
import { ChatList } from '../screens/ChatList'
import { Home } from '../screens/Home'
import { KidUpdateLine } from '../ui/UpdateLine'
import { makeCtx, renderWith } from './render'

const noop = () => undefined
const settle = () => act(async () => new Promise((r) => setTimeout(r, 40)))
const click = (el: HTMLElement) => act(async () => void fireEvent.click(el))
const app = { version: 1072, name: '0.1.1072' }
const home = <Home tab={noop} addMed={noop} openRoom={noop} go={noop} />
const chats = <ChatList tab={noop} open={noop} family={noop} />
async function self() {
  const ctx = makeCtx()
  const p = memoryPeople(ctx.store, ctx.me)
  ctx.me.id = await p.createMe({ display_name: '하늘이', birth_year: 1985, relation: 'self', phone_kind: 'own' })
  return { ctx, p }
}
const back = () =>
  act(async () => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })

beforeEach(() => {
  localStorage.clear()
  resetUpdateNotice()
  bridge.restart.mockClear()
  bridge.open.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('새 앱 · 새 화면 안내(명세 v4.87)', () => {
  it('UT-H1u-02: 환자 홈 맨 위에 새 앱 안내, 받기는 다나 받는 곳. 알릴 것이 없으면 줄이 없다', async () => {
    const { ctx } = await self()
    renderWith(home, ctx)
    await settle()
    expect(screen.queryByText('새 앱이 나왔어요')).toBeNull()
    cleanup()
    noteNewNative(app)
    renderWith(home, ctx)
    await settle()
    const line = screen.getByTestId('update-app')
    expect(line.compareDocumentPosition(screen.getByTestId('H1-first')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await click(screen.getByText('받기 ›'))
    expect(bridge.open).toHaveBeenCalledTimes(1)
  })

  it('UT-H1u-03: ×를 누르면 홈 · 대화 목록에서 함께 사라지고, 3일 뒤 다시 보인다', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 27, 9, 0) })
    const { ctx } = await self()
    noteNewNative(app)
    renderWith(home, ctx)
    await settle()
    await click(screen.getByTestId('update-x'))
    expect(screen.queryByTestId('update-app')).toBeNull()
    cleanup()
    renderWith(chats, ctx)
    await settle()
    expect(screen.queryByTestId('update-app')).toBeNull()
    cleanup()
    vi.setSystemTime(new Date(2026, 11, 30, 8, 59))
    resetUpdateNotice() // 앱을 다시 켬: 숨긴 날은 폰에 남아 있다
    noteNewNative({ version: 1080, name: '0.1.1080' })
    renderWith(chats, ctx)
    await settle()
    expect(screen.queryByTestId('update-app')).toBeNull()
    cleanup()
    vi.setSystemTime(new Date(2026, 11, 30, 9, 1))
    renderWith(chats, ctx)
    await settle()
    expect(screen.getByTestId('update-app')).toBeTruthy()
  })

  it('UT-H1w-01: 새 화면은 다시 열기로 바꾸고 ×가 없다. 새 앱이 있으면 새 앱만, 닫으면 새 화면을 보인다', async () => {
    const { ctx } = await self()
    noteWebReady(true)
    renderWith(chats, ctx)
    await settle()
    expect(screen.queryByTestId('update-x')).toBeNull()
    await click(screen.getByText('다시 열기 ›'))
    expect(bridge.restart).toHaveBeenCalledTimes(1)
    act(() => noteNewNative(app))
    expect(screen.queryByTestId('update-web')).toBeNull()
    await click(screen.getByTestId('update-x'))
    expect(screen.getByTestId('update-web')).toBeTruthy()
  })

  it('UT-H1u-04: 홈을 보는 동안에는 끼어들지 않고, 앱으로 돌아오면 보인다. 대화 목록은 바로 보인다', async () => {
    const { ctx } = await self()
    renderWith(home, ctx)
    await settle()
    act(() => noteNewNative(app))
    expect(screen.queryByTestId('update-app')).toBeNull()
    await back()
    expect(screen.getByTestId('update-app')).toBeTruthy()
    cleanup()
    resetUpdateNotice()
    renderWith(chats, ctx)
    await settle()
    act(() => noteNewNative(app))
    expect(screen.getByTestId('update-app')).toBeTruthy()
  })

  it('UT-G4u-01: 보호자 홈 · 보호자 대화 목록에도 같은 줄', async () => {
    const { ctx, p } = await self()
    const kid = await p.createOther({ display_name: '하늘', birth_year: 2016, relation: 'child', phone_kind: 'child' })
    noteNewNative(app)
    function Pick(props: { children: React.ReactNode }) {
      const a = useApp()
      if (a.person !== kid) return <button onClick={() => a.setPerson(kid)}>고르기</button>
      return props.children
    }
    for (const view of [home, chats]) {
      renderWith(<Pick>{view}</Pick>, ctx)
      await settle()
      const pick = screen.queryByText('고르기')
      if (pick) await click(pick)
      await settle()
      expect(screen.getAllByTestId('update-app')).toHaveLength(1)
      cleanup()
    }
  })

  it('UT-K10u-01: 아이 폰 설정에는 새 앱만, 부르는 말에 맞춰 보인다', async () => {
    const { ctx } = await self()
    noteWebReady(true)
    renderWith(<KidUpdateLine guardian="삼촌" />, ctx)
    expect(screen.queryByTestId('K10-update')).toBeNull()
    act(() => noteNewNative(app))
    expect(screen.getByText('삼촌과 같이 받아요')).toBeTruthy()
    await click(screen.getByTestId('K10-update'))
    expect(bridge.open).toHaveBeenCalledTimes(1)
  })

  it('UT-X14u-01: 안내를 닫았어도 업데이트 확인에서는 새 앱 판이 보인다', async () => {
    const { ctx } = await self()
    noteNewNative(app)
    renderWith(chats, ctx)
    await settle()
    await click(screen.getByTestId('update-x'))
    cleanup()
    renderWith(<AppInfo onBack={noop} doc={noop} />, ctx)
    await settle()
    await click(screen.getByTestId('X14-check'))
    await settle()
    expect(screen.getByTestId('X14-newapp').textContent).toContain('0.1.1072')
    expect(screen.queryByTestId('X14-latest')).toBeNull()
    await click(screen.getByTestId('X14-download'))
    expect(bridge.open).toHaveBeenCalledTimes(1)
  })

  it('UT-H1u-05: 켤 때 받은 판 정보로 안내가 켜지고, 칸이 없는 옛 서버면 안내가 없다', async () => {
    const { ctx } = await self()
    const answer = (new_native?: unknown) =>
      serverSupport(async () => ({ status: 200, data: { switches: {}, new_native } }) as never).enabled()
    await answer(app)
    renderWith(chats, ctx)
    await settle()
    expect(screen.getByTestId('update-app')).toBeTruthy()
    await act(async () => void (await answer()))
    expect(screen.queryByTestId('update-app')).toBeNull()
  })
})
