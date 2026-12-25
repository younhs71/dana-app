// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { demoInvites, type Invite } from '../data/invites'
import { tokenOf } from '../screens/Family'
import { InviteCode } from '../ui/InviteCode'
import { Onboarding } from '../screens/Onboarding'
import { makeCtx, renderWith } from './render'

/** B2(개발계획서 v4.1): 직접 해보기 O02b · 초대 '새 코드 받기'(희성님 12/12 23:14) · 초대 QR 읽기 */
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}

const inv = (codeExpires: string): Invite => ({
  invite_id: 'i1',
  link_token: 'tok',
  code: '482915',
  link_expires_at: '2099-01-01T00:00:00Z',
  code_expires_at: codeExpires,
})

describe('B2 인트로', () => {
  it('O02: 곳 · 세기를 고르면 저장하기 → O02b에 고른 줄이 남는다', async () => {
    renderWith(<Onboarding onDone={vi.fn()} />)
    await tap('O00-next')
    await tap('O01-next')
    fireEvent.click(screen.getByText('어지러워요'))
    await tap('O02-chip-3')
    await act(async () => {
      fireEvent.click(screen.getByText('저장하기'))
    })
    expect(screen.getByText(/어지러워요 · 3 심함/)).toBeTruthy()
  })
})

describe('초대 코드 새로 받기', () => {
  it('코드 10분이 남아 있으면 새 코드 받기가 없다', () => {
    renderWith(<InviteCode inv={inv('2099-01-01T00:00:00Z')} who="엄마에게 알려 줄 코드" text="" onRenew={vi.fn()} />)
    expect(screen.queryByText('새 코드 받기')).toBeNull()
    expect(screen.getByText(/코드는 10분 · 링크는 7일/)).toBeTruthy()
  })

  it('코드가 지나면 새 코드 받기 → 같은 초대에 새 코드', async () => {
    const onRenew = vi.fn()
    renderWith(
      <InviteCode inv={inv('2000-01-01T00:00:00Z')} who="코드" text="" onRenew={onRenew} />,
      makeCtx(demoInvites()),
    )
    await act(async () => {
      fireEvent.click(screen.getByText('새 코드 받기'))
    })
    expect(onRenew).toHaveBeenCalledWith(expect.objectContaining({ code: '615203' }))
  })

  it('QR 보여 주기를 누르면 QR이 보인다', async () => {
    renderWith(<InviteCode inv={inv('2099-01-01T00:00:00Z')} who="코드" text="" onRenew={vi.fn()} />)
    await act(async () => {
      fireEvent.click(screen.getByText('QR 보여 주기'))
    })
    expect(document.querySelector('.qr-box svg path')).toBeTruthy()
  })
})

describe('초대 QR 읽기', () => {
  it('초대 주소에서 토큰만 꺼내고, 다른 글은 null', () => {
    expect(tokenOf('https://dana.yoonmaru.com/i/abc_DEF-1')).toBe('abc_DEF-1')
    expect(tokenOf('dana-transfer:xyz')).toBeNull()
  })
})
