// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProvider } from '../app/context'
import { offlineAccount } from '../data/account'
import { setCommunityApi } from '../data/community/api'
import { communityDemo } from '../data/community/demo'
import { memoryPeople } from '../data/people'
import { addBack, resetBackClock, runBack } from '../ui/back'
import { CommunityPage } from '../screens/community/CommunityPage'
import { Reset } from '../screens/Reset'
import { selfCtx } from './scenarioKit'
import { renderWith } from './render'

const iphone = () =>
  Object.defineProperty(window, 'webkit', { value: { messageHandlers: { bridge: {} } }, configurable: true })
const clear = () => void Reflect.deleteProperty(window, 'webkit')
const back = () => {
  resetBackClock()
  act(() => void runBack())
}

describe('아이폰 모임 (APP-IOS-08, 명세 v4.132)', () => {
  let off = () => {}
  const out = vi.fn(() => true)
  beforeEach(() => {
    out.mockClear()
    off = addBack(0, out)
    setCommunityApi(communityDemo('joined,quiet'))
  })
  afterEach(() => {
    off()
    clear()
  })
  async function room() {
    const { ctx, me } = await selfCtx()
    const onBack = vi.fn()
    renderWith(
      <CommunityPage page={{ at: 'room', id: 'f-0' }} onBack={onBack} open={vi.fn()} swap={vi.fn()} toList={vi.fn()} />,
      ctx,
      me,
      me,
    )
    await screen.findByTestId('CM4-room-search')
    return onBack
  }

  it('UT-IOS-16 왼쪽 끝 밀기: 찾기 → 대화방, 열린 판 → 닫힘, 그다음 목록으로', async () => {
    iphone()
    const onBack = await room()
    fireEvent.click(screen.getByTestId('CM4-room-search'))
    await screen.findByTestId('screen-CM4s')
    back()
    expect(await screen.findByTestId('screen-CM4')).toBeTruthy()
    fireEvent.click(screen.getByTestId('CM4-composer-plus'))
    expect(screen.getByTestId('CM5-starters')).toBeTruthy()
    back()
    expect(screen.queryByTestId('CM5-starters')).toBeNull()
    expect(onBack).not.toHaveBeenCalled()
    back()
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(out).not.toHaveBeenCalled()
  })
  it('UT-IOS-17 안드로이드 뒤로 버튼은 전과 같다', async () => {
    await room()
    fireEvent.click(screen.getByTestId('CM4-room-search'))
    await screen.findByTestId('screen-CM4s')
    back()
    expect(out).toHaveBeenCalledTimes(1)
  })

  async function leave() {
    const { ctx, me } = await selfCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const look = await people.resetPreview()
    people.resetPreview = async () => ({ ...look, community: true, community_stays: true })
    const reset = vi.spyOn(people, 'reset').mockRejectedValue(new Error('멈춤'))
    render(
      <AppProvider store={ctx.store} people={people} invites={ctx.invites} account={offlineAccount} me={me}>
        <Reset onBack={vi.fn()} />
      </AppProvider>,
    )
    await screen.findByTestId('X7e-list')
    const go = async () => {
      fireEvent.click(screen.getByText('다음'))
      fireEvent.click(screen.getByTestId('X7e-sure'))
      await act(async () => void fireEvent.click(screen.getByTestId('reset-now')))
      return reset.mock.calls[0]
    }
    return { go, list: () => screen.getByTestId('X7e-list').textContent }
  }
  it("UT-IOS-18 탈퇴: '모임에 쓴 말과 글도 지우기'는 꺼진 채 보이고, 켜면 지워지는 목록에 들어가 서버로 간다", async () => {
    iphone()
    const { go, list } = await leave()
    expect(screen.getByTestId('X7e-words').getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByTestId('X7e-stays')).toBeTruthy()
    fireEvent.click(screen.getByTestId('X7e-words'))
    expect(screen.queryByTestId('X7e-stays')).toBeNull()
    expect(list()).toContain('모임에서 쓴 말과 글 · 모임 이름')
    expect((await go())[1]).toBe(true)
  })
  it('UT-IOS-19 탈퇴: 켜지 않으면 남기고, 안드로이드에는 고르는 칸이 없다', async () => {
    iphone()
    const { go } = await leave()
    expect((await go())[1]).toBeFalsy()
    clear()
    cleanup()
    await leave()
    expect(screen.queryByTestId('X7e-words')).toBeNull()
    expect(screen.getByTestId('X7e-stays')).toBeTruthy()
  })
})
