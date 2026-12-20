// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { InviteError } from '../data/invites'
import { fillText, noteSettings, resetSettings } from '../data/settings'
import { TransferError } from '../data/transfers'
import { InviteCode } from '../ui/InviteCode'
import { renderWith } from './render'

/** 설정값 전환 S1(희성님 12/20): 문구 속 숫자는 설정값 자리표시자 — 기본값이면 지금과 같은 문구, 값이 바뀌면 문구가 따라간다 */
const inv = {
  invite_id: 'i1',
  link_token: 'tok',
  code: '482915',
  link_expires_at: '2099-01-01T00:00:00Z',
  code_expires_at: '2099-01-01T00:00:00Z',
}

afterEach(() => {
  resetSettings()
  localStorage.clear()
})

describe('S1 문구 속 숫자', () => {
  it('기본값이면 지금과 같은 문구', async () => {
    renderWith(<InviteCode inv={inv} who="코드" text="x" onRenew={() => undefined} />)
    expect(await screen.findByText('코드는 10분 · 링크는 7일 동안 한 번 쓸 수 있어요')).toBeTruthy()
    expect(new InviteError('{code_minutes}분 뒤에').message).toBe('10분 뒤에')
    expect(new TransferError('{code_minutes}분 뒤에', 'DEV0005').message).toBe('10분 뒤에')
    expect(fillText('{family_minutes}분 · {transfer_hours}시간 · {late_min}분')).toBe('10분 · 24시간 · 30분')
  })

  it('서버 값이 바뀌면 화면 문구도 바뀐다', async () => {
    renderWith(<InviteCode inv={inv} who="코드" text="x" onRenew={() => undefined} />)
    await screen.findByText('코드는 10분 · 링크는 7일 동안 한 번 쓸 수 있어요')
    act(() => noteSettings({ invite_code_minutes: 20, invite_link_days: 14 }))
    expect(await screen.findByText('코드는 20분 · 링크는 14일 동안 한 번 쓸 수 있어요')).toBeTruthy()
    expect(new InviteError('{code_minutes}분 뒤에').message).toBe('20분 뒤에')
  })
})
