// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AccountError,
  offlineAccount,
  providerOf,
  serverAccount,
  type Account,
  type Found,
  type FoundRecord,
} from '../data/account'
import type { Sent } from '../data/addressInvites'
import { againOf, preOf } from '../data/localPrefs'
import { offlineInvites } from '../data/invites'
import { noteSettings } from '../data/settings'
import { join } from '../app/join'
import { AccountScreen, AccountSheet } from '../screens/Account'
import { AckSheet } from '../screens/Invited'
import { Onboarding } from '../screens/Onboarding'
import { Profile } from '../screens/Profile'
import { makeCtx, PREVIEW, renderWith } from './render'

/** 카카오로 가입 · 불러오기(B4 v4.62 · 명세 v4.56, 카톡 초대 2단계). 서버와 카카오 창은 가짜 Account */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const type = async (id: string, value: string) => {
  await act(async () => {
    fireEvent.change(screen.getByTestId(id), { target: { value } })
  })
}
const off = (id: string) => screen.getByTestId(id).matches(':disabled, [aria-disabled="true"]')
const text = (id: string) => screen.getByTestId(id).textContent
const token = (body: object) => `x.${btoa(JSON.stringify(body))}.y`
const KAKAO = token({ iss: 'https://kauth.kakao.com', sub: '1' })
const GOOGLE = token({ iss: 'https://accounts.google.com', email: 'seoyeon@example.com' })
const REC: FoundRecord = {
  found: 'record',
  ticket: 't1',
  person_id: 'old',
  name: '하늘이',
  as: 'patient',
  last_saved_at: null,
  old_phone: null,
}
const fake = (found: Found = { found: 'none' }, over: Partial<Account> = {}) => {
  const signIn = vi.fn<Account['signIn']>(async (p) => ({ token: p === 'kakao' ? KAKAO : GOOGLE, reason: null }))
  const base = {
    ...offlineAccount,
    available: async () => true,
    kakao: async () => true,
    preview: vi.fn(async () => found),
    link: vi.fn(async () => ({ linked: true })),
    restore: vi.fn(async () => ({ person_id: 'old', role: 'patient_phone' })),
    unlink: vi.fn(async () => undefined),
    forget: vi.fn(async () => undefined),
    ...over,
  }
  return { ...base, signIn }
}
async function start(account: Account, invites = offlineInvites, link?: string) {
  const ctx = makeCtx(invites, account)
  const onDone = vi.fn()
  renderWith(<Onboarding onDone={onDone} link={link} />, ctx)
  await act(async () => undefined)
  return { ctx, onDone }
}
const intro = async (...ids: string[]) => {
  for (const id of ['O00-next', 'O01-next', 'O02-next', ...ids]) await tap(id)
}
afterEach(() => {
  noteSettings({ family_requires_account: 0 })
  vi.restoreAllMocks()
})

describe('가입 버튼 두 개(OP5a · OG1 · AC1)', () => {
  it('UT-OG1-K01: 동의해야 둘 다 켜짐 · 카카오가 위 · 글에 "동의하고"가 없음', async () => {
    await start(fake())
    await intro('O03-guardian', 'O03-next')
    expect(off('OG1-kakao') && off('OG1-next')).toBe(true)
    await tap('OG1-agree')
    expect(off('OG1-kakao') || off('OG1-next')).toBe(false)
    expect([text('OG1-kakao'), text('OG1-next')]).toEqual(['카카오 로그인', 'Google로 가입하기'])
    const order = screen.getByTestId('OG1-kakao').compareDocumentPosition(screen.getByTestId('OG1-next'))
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('카카오나 Google로 한 번만 확인해요')).toBeTruthy()
  })
  it('UT-OP5a-K01: 환자가 카카오로 가입 → 가족 초대. 창을 닫으면 아무 일도 없음', async () => {
    const a = fake()
    const { ctx } = await start(a)
    await intro('O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next')
    await type('OP2-year', String(new Date().getFullYear() - 40))
    for (const id of ['OP2-chip-female', 'OP2-next', 'OP7-unknown', 'MN1-later']) await tap(id)
    await waitFor(() => expect(at()).toBe('OP5a'))
    await tap('OP5a-agree')
    a.signIn.mockResolvedValueOnce({ token: null, reason: 'cancel' })
    await tap('OP5a-kakao')
    expect(at()).toBe('OP5a')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(await ctx.store.select('person', {})).toEqual([])
    await tap('OP5a-kakao')
    await waitFor(() => expect(at()).toBe('OP11'))
    expect(a.signIn).toHaveBeenLastCalledWith('kakao')
    expect(a.link).toHaveBeenCalledWith(KAKAO)
  })
  it('카카오가 없는 앱(옛 APK · 키 없음)은 전과 같은 화면', async () => {
    await start(fake(undefined, { kakao: async () => false }))
    await intro('O03-move', 'O03-next')
    expect(screen.queryByTestId('O03g-kakao')).toBeNull()
    await tap('O03g-prev')
    await tap('O03-guardian')
    await tap('O03-next')
    expect(screen.queryByTestId('OG1-kakao')).toBeNull()
    expect(text('OG1-next')).toBe('동의하고 Google로 가입하기')
    expect(screen.getByText('Google 계정으로 한 번만 확인해요')).toBeTruthy()
  })
})

describe('보호자 초대 부탁(OGWk)', () => {
  it('UT-OGWk-K01: 카카오면 주소 없이 카톡으로 부탁 · 코드로 연결. 가입 필수 스위치가 꺼져 있으면 바로 코드', async () => {
    await start(fake())
    await intro('O03-guardian', 'O03-next', 'OG1-agree', 'OG1-kakao')
    expect(at()).toBe('OGC')
    noteSettings({ family_requires_account: 1 })
    await tap('OGC-back')
    await tap('OG1-kakao')
    expect(at()).toBe('OGWk')
    expect(document.body.textContent).not.toContain('Google 주소')
    expect(screen.getByText('더보기 › 가족(보호자) 연결 › 가족(보호자) 초대하기')).toBeTruthy()
    const share = vi.fn(async () => undefined)
    Object.assign(navigator, { share })
    await tap('OGWk-share')
    expect(share).toHaveBeenCalledWith({
      text: '다나에서 저를 초대해 주세요. 더보기 › 가족(보호자) 연결 › 가족(보호자) 초대하기',
    })
    Object.assign(navigator, { share: undefined })
    await tap('OGWk-code')
    expect(at()).toBe('OGC')
  })
})

describe('쓰던 기록 불러오기(O03g)', () => {
  it('UT-O03g-K01 · UT-WDR-O03gn-02 · UT-WDR-O03gk-02: 카카오가 처음 골라짐 · 기록이 없으면 만들지 않고 다른 쪽을 권함', async () => {
    const a = fake()
    const { ctx } = await start(a)
    await intro('O03-move', 'O03-next')
    expect(screen.getByTestId('O03g-kakao').getAttribute('aria-pressed')).toBe('true')
    await tap('O03g-next')
    expect(screen.getByRole('alert').textContent).toBe(
      '이 카카오 계정에는 쓰던 기록이 없어요.Google로 가입하셨다면 Google로 로그인해 주세요.',
    )
    // 다른 쪽 칸을 미리 골라 둔다(O03gk)
    expect(screen.getByTestId('O03g-google').getAttribute('aria-pressed')).toBe('true')
    await tap('O03g-next')
    expect(screen.getByRole('alert').textContent).toBe(
      '이 Google 계정에는 쓰던 기록이 없어요.카카오로 가입하셨다면 카카오로 로그인해 주세요.',
    )
    expect(await ctx.store.select('person', {})).toEqual([])
    expect(a.link).not.toHaveBeenCalled()
  })
  it('기록이 있으면 안내(O03r2g)를 거쳐 불러온다', async () => {
    const a = fake(REC)
    const { onDone } = await start(a)
    await intro('O03-move', 'O03-next', 'O03g-next', 'O03r2g-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(a.restore).toHaveBeenCalledWith('t1', undefined)
  })
})

describe('카톡 초대를 카카오로(OGL · ACK)', () => {
  it('UT-OGL-K03: 이름과 동의 → [카카오 로그인] = 가입하며 수락', async () => {
    const accept = vi.fn(async () => ({ state: 'waiting' }) as const)
    const a = fake()
    await start(a, { ...offlineInvites, accept, preview: vi.fn(async () => PREVIEW) }, 'tok')
    await waitFor(() => expect(at()).toBe('OGL'))
    expect(off('OGL-kakao')).toBe(true)
    await type('OGL-name', '서연')
    await tap('OGL-agree')
    expect(text('OGL-no-account')).toBe('가입 없이 수락')
    await tap('OGL-kakao')
    await waitFor(() => expect(at()).toBe('OGAw'))
    expect(accept).toHaveBeenCalledWith({ link_token: 'tok', name: '서연', id_token: KAKAO })
  })
  it('UT-ACK-K02: 카카오로 가입한 가족은 주소 대신 "가입 · 카카오"', async () => {
    const sent: Sent = {
      invite_id: 'i1',
      person_id: 'me',
      role: 'guardian_phone',
      state: 'confirm',
      relation: '엄마',
      person_name: '하늘이',
      hint: '카카오',
      provider: 'kakao',
      expires_at: PREVIEW.expires_at,
      accepted_name: '서연',
    }
    renderWith(<AckSheet sent={sent} onClose={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'me')
    expect(text('ACK-kakao')).toBe('카카오')
    expect(screen.queryByTestId('ACK-hint')).toBeNull()
  })
})

describe('계정(X7p · X7gk · AC2)', () => {
  const ctxWith = async (a: Account) => {
    const ctx = makeCtx(offlineInvites, a)
    await ctx.store.write('person', { id: 'me', display_name: '하늘이', relation: 'self' })
    return ctx
  }
  it('UT-X7gk-K01: 주소 없이 연결한 날만 · 끊으면 카카오 쪽도', async () => {
    const a = fake(undefined, {
      status: async () => ({
        linked: true,
        provider: 'kakao' as const,
        email_hint: '카카오',
        linked_at: '2026-12-26T03:00:00Z',
      }),
    })
    const ctx = await ctxWith(a)
    const nop = {
      info: vi.fn(),
      face: vi.fn(),
      phones: vi.fn(),
      connections: vi.fn(),
      thisPhone: vi.fn(),
      reset: vi.fn(),
    }
    const r = renderWith(<Profile onBack={vi.fn()} {...nop} />, ctx, 'me')
    await waitFor(() => expect(text('X7p-account')).toContain('카카오 연결됨'))
    r.unmount()
    renderWith(<AccountScreen onBack={vi.fn()} />, ctx, 'me')
    await waitFor(() => expect(text('X7g-who')).toBe('12월 26일 연결'))
    expect(screen.getByText('카카오 계정 연결됨')).toBeTruthy()
    expect(document.body.textContent).toContain('폰을 바꿔도 카카오로 로그인하면 기록을 불러와요')
    await tap('X7g-unlink')
    expect(a.unlink).toHaveBeenCalledWith('kakao')
  })
  it('UT-AC2-K01: "다른 계정 고르기"는 두 버튼이 있는 앞 화면으로', async () => {
    const a = fake(undefined, { link: vi.fn(async () => Promise.reject(new AccountError('IDN0002', false))) })
    renderWith(
      <AccountSheet why="keep" onClose={vi.fn()} onJoined={vi.fn()} onSwitched={vi.fn()} />,
      await ctxWith(a),
      'me',
    )
    await act(async () => undefined)
    await tap('AC1-agree')
    await tap('AC1-kakao')
    expect(screen.getByText('이 계정에 다른 다나 기록이 있어요')).toBeTruthy()
    await tap('AC2-other')
    expect(screen.getByTestId('AC1-kakao')).toBeTruthy()
    expect(a.signIn).toHaveBeenCalledTimes(1)
  })
  it('토큰이 지났으면(IDN0001) 카카오로 다시 확인한다(Google 자동 확인을 쓰지 않음)', async () => {
    const link = vi.fn().mockRejectedValueOnce(new AccountError('IDN0001')).mockResolvedValue({ linked: true })
    const silent = vi.fn(async () => GOOGLE)
    const a = fake(undefined, { link, silent })
    const app = { account: a, people: { consent: vi.fn(async () => undefined) } }
    await join(app as never, 'me', KAKAO)
    expect(silent).not.toHaveBeenCalled()
    expect(a.signIn).toHaveBeenCalledWith('kakao')
  })
})

describe('서버 부르기 · 설정값', () => {
  it('토큰을 준 쪽에 맞는 주소로 보내고, 카카오 쪽을 못 끊어도 다나에서는 끊긴다', async () => {
    const call = vi.fn(async () => ({ status: 200, data: { linked: true } }))
    const a = serverAccount(call as never)
    expect([providerOf(KAKAO), providerOf(GOOGLE), providerOf('bad')]).toEqual(['kakao', 'google', 'google'])
    await a.link(KAKAO)
    expect(call).toHaveBeenLastCalledWith({ method: 'POST', path: '/v1/identity/kakao', body: { id_token: KAKAO } })
    // 시험 환경에는 폰 기능이 없어 kakaoUnlink가 실패한다
    await a.unlink('kakao')
    expect(call).toHaveBeenLastCalledWith({ method: 'DELETE', path: '/v1/identity/kakao', body: undefined })
  })
  it('S4: 고른 분이 선택지에서 빠지면 가장 가까운 것(같으면 작은 것), 고른 적 없으면 기본값', () => {
    expect([preOf(null), preOf('30'), againOf(null), againOf('60')]).toEqual([10, 30, 15, 60])
    noteSettings({ pre_mins_choices: [10, 20], again_mins_choices: [20, 40] })
    expect([preOf('15'), preOf('30'), againOf(null), againOf('60')]).toEqual([10, 20, 20, 40])
  })
})
