// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDownload } from '../data/update'
import { inviteError } from '../data/inviteErrors'
import { offlineInvites } from '../data/invites'
import { memoryPeople } from '../data/people'
import { offlineMoves, TransferError } from '../data/transfers'
import { AppProvider } from '../app/context'
import { InviteAccept, KakaoNext } from '../screens/Family'
import { MoveIn } from '../screens/Transfer'
import { TestScope } from '../ui/kit'
import { makeCtx, renderWith } from './render'
import { selfCtx } from './scenarioKit'

const iphone = () =>
  Object.defineProperty(window, 'webkit', { value: { messageHandlers: { bridge: {} } }, configurable: true })
const clear = () => void Reflect.deleteProperty(window, 'webkit')

describe('아이 폰은 아이폰에서 멈춘다 (APP-IOS-10, 명세 v4.130)', () => {
  it('UT-IOS-11 받은 링크: 안내를 보이고 [확인]이면 돌아간다. 초대는 받지 않는다', async () => {
    const { ctx, me } = await selfCtx()
    const accept = vi.fn()
    ctx.invites = { ...ctx.invites, accept, preview: () => Promise.reject(inviteError({ code: 'FAM0018' })) }
    const onBack = vi.fn()
    renderWith(
      <InviteAccept link="t" onBack={onBack} onDone={vi.fn()} onWaiting={vi.fn()} onNone={vi.fn()} />,
      ctx,
      me,
      me,
    )
    expect(await screen.findByText('아이 폰은 안드로이드에서 쓸 수 있어요')).toBeTruthy()
    expect(screen.getByText(/쓰던 폰과 기록은 그대로예요/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('OGi-ok'))
    expect(onBack).toHaveBeenCalled()
    expect(accept).not.toHaveBeenCalled()
  })
  it('UT-IOS-12 옮겨오기 번호: 안내 뒤 [확인]이면 번호 화면으로', async () => {
    const ctx = makeCtx()
    const never = () => Promise.reject(new Error('안 부름'))
    const claim = () => Promise.reject(new TransferError('x', 'FAM0018'))
    render(
      <AppProvider
        store={ctx.store}
        people={memoryPeople(ctx.store, ctx.me)}
        invites={offlineInvites}
        transfers={{ moves: offlineMoves, create: never, forFamily: never, claim }}
        me={null}
        person={null}
      >
        <TestScope id="O03a">
          <MoveIn onBack={vi.fn()} noOld={vi.fn()} onDone={vi.fn()} />
        </TestScope>
      </AppProvider>,
    )
    fireEvent.change(screen.getByTestId('O03a-code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByText('옮겨오기'))
    expect(await screen.findByText('아이 폰은 안드로이드에서 쓸 수 있어요')).toBeTruthy()
    fireEvent.click(screen.getByTestId('OGi-ok'))
    expect(await screen.findByText('옮겨오기')).toBeTruthy()
  })
})

describe('아이폰의 초대 · 새 앱 글 (APP-IOS-06 · 07, 명세 v4.130)', () => {
  beforeEach(iphone)
  afterEach(clear)
  it('UT-IOS-13 초대 버튼은 가족에게 보내기, 안드로이드는 그대로 카카오톡으로 초대', async () => {
    const { ctx, me } = await selfCtx()
    const first = renderWith(<KakaoNext onClick={async () => undefined} />, ctx, me, me)
    expect(screen.getByText('가족에게 보내기')).toBeTruthy()
    first.unmount()
    clear()
    renderWith(<KakaoNext onClick={async () => undefined} />, ctx, me, me)
    expect(screen.getByText('카카오톡으로 초대')).toBeTruthy()
  })
  it('UT-IOS-14 업데이트는 TestFlight로, 안드로이드는 받는 곳으로', () => {
    const go = vi.fn()
    openDownload(go)
    clear()
    openDownload(go)
    expect(go.mock.calls.flat()).toEqual(['itms-beta://', 'https://dana.yoonmaru.com/download'])
  })
})
