// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startUp } from '../app/startup'
import {
  AccountError,
  emailOf,
  offlineAccount,
  serverAccount,
  type Account,
  type Found,
  type FoundRecord,
} from '../data/account'
import { offlineInvites } from '../data/invites'
import { lostMe, noteLost } from '../data/lost'
import { NeedNetwork } from '../data/people'
import { noteSettings } from '../data/settings'
import { AccountScreen, AccountSheet } from '../screens/Account'
import { Onboarding } from '../screens/Onboarding'
import { Profile } from '../screens/Profile'
import { KID_PREVIEW, PREVIEW, makeCtx, renderWith, type Ctx } from './render'

/** 묶음 IDN-3 Google 가입 · 쓰던 기록 불러오기(B4 v4.49 · 시나리오 IDN 새 행). 서버와 Google 창은 가짜 Account */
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
const jwt = `x.${btoa(JSON.stringify({ email: 'seoyeon@example.com' }))}.y`
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3).toISOString()
const REC: FoundRecord = {
  found: 'record',
  ticket: 't1',
  person_id: 'old',
  name: '하늘이',
  as: 'patient',
  last_saved_at: hoursAgo(48),
  old_phone: { last_seen_at: hoursAgo(24) },
}
const fake = (found: Found = { found: 'none' }, over: Partial<Account> = {}) => {
  const signIn = vi.fn<Account['signIn']>(async () => ({ token: jwt, reason: null }))
  const restore = vi.fn<Account['restore']>(async () => ({ person_id: 'old', role: 'guardian_phone' }))
  const base = {
    ...offlineAccount,
    available: async () => true,
    preview: vi.fn(async () => found),
    link: vi.fn(async () => ({ linked: true })),
    unlink: vi.fn(async () => undefined),
    forget: vi.fn(async () => undefined),
    ...over,
  }
  return { ...base, signIn, restore }
}
const start = async (account: Account, props: Partial<React.ComponentProps<typeof Onboarding>> = {}) => {
  const ctx = makeCtx(offlineInvites, account)
  const onDone = vi.fn()
  renderWith(<Onboarding onDone={onDone} {...props} />, ctx)
  return { ctx, onDone }
}
const intro = async (...ids: string[]) => {
  for (const id of ['O00-next', 'O01-next', 'O02-next', ...ids]) await tap(id)
}
const kinds = async (ctx: Ctx, granted = true) =>
  (await ctx.store.select('consent', {})).filter((c) => c.granted === granted).map((c) => c.kind)
async function toOP5a() {
  await intro('O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next')
  await type('OP2-year', String(new Date().getFullYear() - 40))
  for (const id of ['OP2-chip-female', 'OP2-next', 'OP7-unknown', 'MN1-later']) await tap(id)
  await waitFor(() => expect(at()).toBe('OP5a'))
}
afterEach(() => noteSettings({ family_requires_account: 0 }))

describe('환자 회원 가입(OP5a)', () => {
  it('UT-OP5a-V01 · IT-AC-010E: 제목 · 두 줄 · 동의 줄 · 혼자 쓰기. 동의 안 하면 Google 창도 전송도 없음', async () => {
    const a = fake()
    await start(a)
    await toOP5a()
    for (const t of [
      '회원 가입할까요?',
      '가족과 같이 볼 수 있어요',
      '폰을 바꿔도 기록이 남아요',
      '가입 없이 혼자 쓸게요',
    ])
      expect(screen.getByText(t)).toBeTruthy()
    expect(screen.getByTestId('OP5a-next').textContent).toBe('동의하고 Google로 가입하기')
    expect(off('OP5a-next')).toBe(true)
    await tap('OP5a-next')
    expect(a.signIn).not.toHaveBeenCalled()
    expect(a.link).not.toHaveBeenCalled()
  })
  it('IT-AC-003N: 가입하면 같은 사람 한 명에 계정만 이어지고 동의 줄이 남는다(가족 연결 없음)', async () => {
    const a = fake()
    const { ctx } = await start(a)
    await toOP5a()
    await tap('OP5a-agree')
    await tap('OP5a-next')
    await waitFor(() => expect(at()).toBe('OP11'))
    expect(a.link).toHaveBeenCalledWith(jwt)
    expect((await ctx.store.select('person', {})).length).toBe(1)
    expect((await kinds(ctx)).sort()).toEqual(['account', 'overseas', 'sensitive', 'share'])
    const links = await ctx.store.select('care_link', {})
    expect(links.every((l) => l.guardian_id === l.person_id)).toBe(true)
  })
  it('IT-AC-001N: 가입 없이 혼자 쓸게요 → Google에 묻지 않고 사람 · 거절 줄만, 준비 완료(O10)', async () => {
    const a = fake()
    const { ctx } = await start(a)
    await toOP5a()
    await tap('OP5a-alone')
    await waitFor(() => expect(at()).toBe('O10'))
    expect(a.signIn).not.toHaveBeenCalled()
    expect(await kinds(ctx)).toEqual([])
  })
  it('IT-AC-008E: 가입 저장이 끊기면 화면에 남고, 다시 누르면 사람을 또 만들지 않는다. Google 창을 닫으면 안내 없이 그대로', async () => {
    let fail = true
    const a = fake(undefined, {
      link: vi.fn(async () => {
        if (fail) throw new NeedNetwork('x')
        return { linked: true }
      }),
    })
    const { ctx } = await start(a)
    await toOP5a()
    await tap('OP5a-agree')
    a.signIn.mockResolvedValueOnce({ token: null, reason: 'cancel' })
    await tap('OP5a-next')
    expect(screen.queryByRole('alert')).toBeNull()
    expect((await ctx.store.select('person', {})).length).toBe(0)
    await tap('OP5a-next')
    expect(await screen.findByText('인터넷에 연결되면 다시 눌러 주세요')).toBeTruthy()
    expect(await kinds(ctx)).not.toContain('account')
    fail = false
    await tap('OP5a-next')
    await waitFor(() => expect(at()).toBe('OP11'))
    expect((await ctx.store.select('person', {})).length).toBe(1)
  })
  it('UT-WDR-O03r-04: 쓰던 기록이 있는 계정이면 이전 폰이 없어도 한 번 확인하고(O03r), 취소하면 적은 것이 그대로', async () => {
    const a = fake({ ...REC, old_phone: null })
    const { ctx } = await start(a)
    await toOP5a()
    await tap('OP5a-agree')
    await tap('OP5a-next')
    expect(at()).toBe('O03r')
    expect(screen.queryByText('마지막으로 쓴 폰')).toBeNull()
    await tap('O03r-cancel')
    expect(at()).toBe('OP5a')
    expect(a.restore).not.toHaveBeenCalled()
    expect((await ctx.store.select('person', {})).length).toBe(0)
  })
  it('토큰이 지났으면(IDN0001) 한 번 더 확인하고 잇는다', async () => {
    const link = vi.fn().mockRejectedValueOnce(new AccountError('IDN0001')).mockResolvedValue({ linked: true })
    const a = fake(undefined, { link, silent: vi.fn().mockResolvedValueOnce(null).mockResolvedValue('new') })
    await start(a)
    await toOP5a()
    await tap('OP5a-agree')
    await tap('OP5a-next')
    await waitFor(() => expect(at()).toBe('OP11'))
    expect(link.mock.calls.map((c) => c[0])).toEqual([jwt, 'new'])
  })
})

describe('보호자 가입(OG1 · OGW)', () => {
  const toOG1 = () => intro('O03-guardian', 'O03-next')
  it('UT-OG1-V01: 칸 2개 · 동의 줄 · 버튼, 칸에 따라 OGW / OGN(가입 필수 스위치 켬)', async () => {
    noteSettings({ family_requires_account: 1 })
    await start(fake())
    await toOG1()
    expect(document.querySelectorAll('.choice').length).toBe(2)
    expect(off('OG1-next')).toBe(true)
    await tap('OG1-agree')
    await tap('OG1-next')
    expect(at()).toBe('OGW')
    await tap('OGW-back')
    await tap('OG1-new')
    await tap('OG1-next')
    expect(at()).toBe('OGN')
  })
  it('UT-OGW-V01: 내 Google 주소(가리지 않음) · 버튼 2개. 초대가 아직 없으면 그대로', async () => {
    noteSettings({ family_requires_account: 1 })
    await start(fake())
    await toOG1()
    await tap('OG1-agree')
    await tap('OG1-next')
    expect(screen.getByTestId('OGW-mail').textContent).toBe('seoyeon@example.com')
    expect(screen.getByTestId('OGW-share').textContent).toBe('카톡으로 부탁하기')
    await tap('OGW-next')
    expect(screen.getByRole('alert').textContent).toBe('아직 온 초대가 없어요')
    expect(at()).toBe('OGW')
  })
  it('IT-AC-011N · UT-WDR-O03r-03: 가입 뒤 판단 — 기록 있음은 고른 칸과 상관없이 O03r, 없음은 고른 길', async () => {
    const a = fake(REC)
    const { onDone } = await start(a)
    await toOG1()
    await tap('OG1-new')
    await tap('OG1-agree')
    await tap('OG1-next')
    expect(at()).toBe('O03r')
    await tap('O03r-next')
    expect(at()).toBe('O03r2')
    expect(a.restore).not.toHaveBeenCalled()
    await tap('O03r2-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(a.restore).toHaveBeenCalledWith('t1', undefined)
    expect(a.link).not.toHaveBeenCalled()
  })
  it('IT-AC-014E: 스위치가 꺼져 있으면 옛 초대 길 그대로 — OG1은 코드, 초대를 받았어요는 바로 코드 · QR. 확인해 둔 계정으로 수락', async () => {
    const a = fake()
    const accept = vi.fn(async () => ({ state: 'waiting' }) as const)
    const preview = vi.fn(async () => PREVIEW)
    const ctx = makeCtx({ ...offlineInvites, accept, preview }, a)
    renderWith(<Onboarding onDone={vi.fn()} />, ctx)
    await toOG1()
    await tap('OG1-agree')
    await tap('OG1-next')
    expect(at()).toBe('OGC')
    await type('OGC-code', '123456')
    await tap('OGC-next')
    await waitFor(() => expect(at()).toBe('OGL'))
    // OG1에서 Google 확인과 개인정보 동의를 마쳤으니 이름만 적고 수락. 계정은 보낸 쪽이 확인할 때 서버가 잇는다
    expect(screen.queryByTestId('OGL-agree')).toBeNull()
    expect(screen.getByTestId('OGL-accept').textContent).toBe('수락')
    await type('OGL-name', '서연')
    await tap('OGL-accept')
    await waitFor(() => expect(at()).toBe('OGAw'))
    expect(accept).toHaveBeenCalledWith({ code: '123456', expect: 'guardian_phone', name: '서연', id_token: jwt })
    expect(await ctx.store.select('person', {})).toEqual([])
  })
  it('초대를 받았어요(OGI): 스위치를 켜면 Google 먼저, 초대가 없으면 OGS → OGW / 약 등록부터', async () => {
    noteSettings({ family_requires_account: 1 })
    await start(fake())
    await intro('O03-invited')
    expect(at()).toBe('OGI')
    expect(off('OGI-next')).toBe(true) // Google로 확인하려면 동의가 먼저
    await tap('OGI-code') // 고르기만 하고, 넘어가는 것은 아래 [다음]. 코드 길은 가입 동의를 묻지 않는다
    expect(at()).toBe('OGI')
    expect(screen.queryByTestId('OGI-agree')).toBeNull()
    await tap('OGI-next')
    expect(at()).toBe('OGC')
    await tap('OGC-back')
    await tap('OGI-google')
    await tap('OGI-agree')
    await tap('OGI-next')
    expect(at()).toBe('OGS')
    await tap('OGS-next')
    expect(at()).toBe('OGW')
    await tap('OGW-back')
    await tap('OGS-new')
    await tap('OGS-next')
    expect(at()).toBe('OP1s')
  })
  it('서버가 아직 가입을 안 켰거나(IDN0005) Google을 못 쓰는 앱이면 가입 없이 예전 길', async () => {
    for (const a of [
      fake(undefined, { preview: vi.fn(async () => Promise.reject(new AccountError('IDN0005'))) }),
      offlineAccount,
    ]) {
      await start(a)
      await toOG1()
      await tap('OG1-new')
      await tap('OG1-agree')
      await tap('OG1-next')
      expect(at()).toBe('OGN')
      document.body.innerHTML = ''
    }
  })
})

describe('쓰던 기록 불러오기(O03g · O03r · O03b)', () => {
  const toOG1Join = () => intro('O03-guardian', 'O03-next', 'OG1-agree', 'OG1-next')
  const toO03g = () => intro('O03-move', 'O03-next')
  it('UT-O03g-V01: 위에서 고르고 [다음] → 로그인 · 이전 폰 O03a · 이전 폰이 없어요 O03b. 기록이 없으면 그 자리에서 알림', async () => {
    const a = fake()
    await start(a)
    await toO03g()
    await tap('O03g-next')
    expect(screen.getByRole('alert').textContent).toBe('이 Google 계정에는 쓰던 기록이 없어요.')
    await tap('O03g-move')
    expect(at()).toBe('O03g') // 고르기만 하고, 넘어가는 것은 아래 [다음]
    await tap('O03g-next')
    expect(at()).toBe('O03a')
    await tap('O03a-no-old')
    expect(at()).toBe('O03b')
  })
  it('로그인만 해 본 계정은 나중에 몰래 가입되지 않는다(동의 안 함)', async () => {
    const a = fake()
    const accept = vi.fn(async () => ({ person_id: 'p1', role: 'patient_phone' }))
    const onDone = vi.fn()
    renderWith(
      <Onboarding onDone={onDone} />,
      makeCtx({ ...offlineInvites, accept, preview: async () => KID_PREVIEW }, a),
    )
    await toO03g()
    await tap('O03g-next')
    await tap('O03g-back')
    await tap('O03-invited')
    await type('OGC-code', '123456')
    await tap('OGC-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(a.link).not.toHaveBeenCalled()
  })
  it('UT-WDR-O03r2g-02: 로그인으로 온 사람은 찾은 기록과 주의 넷(O03r2g)을 보고, 누르기 전에는 아무것도 붙지 않는다', async () => {
    const a = fake({
      ...REC,
      med_count: 2,
      family_count: 1,
      last_phone: { name: 'Galaxy S22', last_seen_at: hoursAgo(24) },
    })
    const { onDone } = await start(a)
    await toO03g()
    await tap('O03g-next')
    expect(at()).toBe('O03r2g')
    expect(screen.getByTestId('old-record-what').textContent).toBe('하늘이 · 약 2개 · 가족 1명')
    expect(screen.getByTestId('old-record-last').textContent).toMatch(/^Galaxy S22 · 어제 \d+:\d\d$/)
    expect(document.querySelectorAll('.care-list li').length).toBe(4)
    expect(a.restore).not.toHaveBeenCalled()
    await tap('O03r2-cancel')
    expect(at()).toBe('O03g')
    await tap('O03g-next')
    await tap('O03r2g-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
  })
  it('UT-WDR-O03r-02 · D-1226-26: 가입하다 찾으면 늘 묻는다(O03r). 기종 · 약 수를 모르는 서버면 그 말만 뺀다', async () => {
    await start(fake({ ...REC, old_phone: null, same_phone: true }))
    await toOG1Join()
    expect(at()).toBe('O03r')
    expect(screen.getByText('이 Google 계정으로 쓰던 기록이 있어요')).toBeTruthy()
    expect(screen.getByTestId('old-record-what').textContent).toBe('하늘이')
    expect(screen.queryByText('새로 시작')).toBeNull()
    await tap('O03r-cancel')
    expect(at()).toBe('OG1')
  })
  it('UT-WDR-O03r-05 · D-1226-57: 같은 기종이라 같은 폰으로 보여도 가입하다 찾은 기록은 안내(O03r2)를 거친 뒤에만 붙는다', async () => {
    const a = fake({ ...REC, same_phone: true })
    const { onDone } = await start(a)
    await toOG1Join()
    await tap('O03r-next')
    expect(at()).toBe('O03r2')
    expect(a.restore).not.toHaveBeenCalled()
    await tap('O03r2-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(a.restore).toHaveBeenCalledTimes(1)
  })
  it('표가 지났으면(IDN0004) 새로 받아 이어 간다', async () => {
    const a = fake(REC)
    a.restore.mockRejectedValueOnce(new AccountError('IDN0004'))
    const { onDone } = await start(a)
    await toO03g()
    await tap('O03g-next')
    await tap('O03r2g-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(a.restore).toHaveBeenCalledTimes(2)
  })
  it('UT-WDR-O03g-02: 같은 폰에 앱을 다시 깐 사람은 묻지 않고 바로 불러온다. 이전 폰을 모르면 한 번 묻는다', async () => {
    const { onDone } = await start(fake({ ...REC, old_phone: null, same_phone: true }))
    await toO03g()
    await tap('O03g-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    document.body.innerHTML = ''
    await start(fake({ ...REC, old_phone: null }))
    await toO03g()
    await tap('O03g-next')
    expect(at()).toBe('O03r2g')
  })
  it('UT-WDR-O03r2-03: 카카오 비밀번호를 다시 확인해야 하면 그 토큰과 함께 보내고, 창을 닫으면 그대로 남는다', async () => {
    const reauth = vi.fn<Account['reauth']>().mockResolvedValueOnce({ token: null, reason: 'cancel' })
    reauth.mockResolvedValue({ token: 'again', reason: null })
    const a = fake({ ...REC, reauth: true }, { reauth })
    const { onDone } = await start(a)
    await toO03g()
    await tap('O03g-next')
    await tap('O03r2g-next')
    expect(at()).toBe('O03r2g')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(a.restore).not.toHaveBeenCalled()
    await tap('O03r2g-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(a.restore).toHaveBeenCalledWith('t1', 'again')
  })
  it('IT-AC-007E: 이전 폰도 계정도 없으면 못 하는 복구를 약속하지 않는다(운영팀 문구 없음) → 처음부터', async () => {
    await start(fake())
    await toO03g()
    await tap('O03g-move')
    await tap('O03g-next')
    await tap('O03a-no-old')
    expect(document.body.textContent).not.toMatch(/운영팀|메일/)
    await tap('O03b-first')
    expect(at()).toBe('O03')
    await tap('O03-patient')
    await tap('O03-next')
    expect(at()).toBe('OP1s')
  })
  it('UT-WDR-O03b-02 · 03: 새로 가입하기 → 환자는 약보다 가입이 먼저, 끝에서 다시 묻지 않고 사람도 하나뿐. 아이 폰은 O03a', async () => {
    const a = fake()
    const { ctx } = await start(a)
    await toO03g()
    for (const id of ['O03g-move', 'O03g-next', 'O03a-no-old', 'O03b-kid', 'O03b-next']) await tap(id)
    expect(at()).toBe('O03a')
    for (const id of [
      'O03a-no-old',
      'O03b-join',
      'O03b-next',
      'O03-patient',
      'O03-next',
      'OP1s-chip-첫째',
      'OP1s-next',
    ])
      await tap(id)
    await type('OP2-year', String(new Date().getFullYear() - 40))
    await tap('OP2-chip-female')
    await tap('OP2-next')
    expect(at()).toBe('OP5a')
    await tap('OP5a-agree')
    await tap('OP5a-next')
    await waitFor(() => expect(at()).toBe('OP7'))
    expect(a.link).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('OP7-back')).toBeNull()
    await tap('OP7-unknown')
    await tap('MN1-later')
    await waitFor(() => expect(at()).toBe('OP11'))
    expect(a.link).toHaveBeenCalledTimes(1)
    expect((await ctx.store.select('person', {})).length).toBe(1)
    expect((await kinds(ctx)).sort()).toEqual(['account', 'overseas', 'sensitive', 'share'])
  })
})

describe('스스로 알아채기 · 열쇠를 잃은 폰', () => {
  const silent = async () => jwt
  it('전에 허락한 계정에 기록이 있으면 첫 화면에서 바로 O03r2g, 이미 시작했으면 끼어들지 않는다', async () => {
    await start(fake(REC, { silent }))
    await waitFor(() => expect(at()).toBe('O03r2g'))
    document.body.innerHTML = ''
    let answer: (t: string) => void = () => undefined
    const a = fake(REC, { silent: () => new Promise<string>((r) => (answer = r)) })
    await start(a)
    await intro('O03-patient', 'O03-next')
    await act(async () => answer(jwt))
    expect(at()).toBe('OP1s')
    expect(a.preview).not.toHaveBeenCalled()
  })
  it('로그아웃된 폰(O00r)은 스스로 다시 로그인하지 않는다', async () => {
    const a = fake(REC, { silent: vi.fn(silent) })
    await start(a, { revoked: true })
    expect(at()).toBe('O00r')
    expect(a.silent).not.toHaveBeenCalled()
  })
  it('열쇠를 잃은 폰은 O03g부터, 같은 사람이면 이전 폰이 있어도 묻지 않는다', async () => {
    const { onDone } = await start(fake(REC), { lost: 'old' })
    expect(at()).toBe('O03g')
    await tap('O03g-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
  })
  it('IT-AC-022E: startUp: 받기가 lost를 알리면 사본이 있어도 첫 실행으로(지우지 않음), 다시 켜도 같음', async () => {
    const ctx = makeCtx()
    await ctx.store.write('person', { id: 'old', relation: 'self' })
    ctx.store.sync = async () => {
      noteLost('old')
      return false
    }
    const show = vi.fn()
    const o = { store: ctx.store, native: true, pendingLink: async () => null, show, synced: vi.fn(), revoked: vi.fn() }
    await startUp({ ...o, lost: () => lostMe() !== null })
    expect(show.mock.calls.map((c) => c[0].me)).toEqual(['old', null])
    show.mockClear()
    await startUp({ ...o, lost: () => lostMe() !== null })
    expect(show.mock.calls.map((c) => c[0].me)).toEqual([null])
    expect(o.revoked).not.toHaveBeenCalled()
    expect((await ctx.store.select('person', {})).length).toBe(1)
    noteLost(null)
  })
})

describe('계정(X7p · X7g · AC1 · AC2)', () => {
  const ctxWith = async (a: Account, alone = false) => {
    const ctx = makeCtx(offlineInvites, a)
    await ctx.store.write('person', { id: 'me', display_name: '하늘이', relation: 'self' })
    await ctx.store.write('care_link', { id: 'l0', person_id: 'me', guardian_id: 'me', permission: 'manage' })
    if (alone)
      await ctx.store.write('consent', { id: 'c0', person_id: 'me', kind: 'sensitive', granted: false, at: '1' })
    return ctx
  }
  const nop = {
    info: vi.fn(),
    face: vi.fn(),
    phones: vi.fn(),
    connections: vi.fn(),
    thisPhone: vi.fn(),
    reset: vi.fn(),
  }
  it('X7p 계정 줄: 못 쓰는 앱에는 없음 · 가입 전이면 AC1 · 가입했으면 X7g', async () => {
    const r = renderWith(<Profile onBack={vi.fn()} {...nop} />, await ctxWith(offlineAccount), 'me')
    await act(async () => undefined)
    expect(screen.queryByTestId('X7p-account')).toBeNull()
    r.unmount()
    const r2 = renderWith(<Profile onBack={vi.fn()} {...nop} />, await ctxWith(fake()), 'me')
    await waitFor(() => expect(screen.getByTestId('X7p-account').textContent).toContain('가입해 두면'))
    await tap('X7p-account')
    expect(screen.getByTestId('screen-AC1')).toBeTruthy()
    r2.unmount()
    const account = vi.fn()
    const linked = fake(undefined, { status: async () => ({ linked: true }) })
    renderWith(<Profile onBack={vi.fn()} {...nop} account={account} />, await ctxWith(linked), 'me')
    await waitFor(() => expect(screen.getByTestId('X7p-account').textContent).toContain('Google 연결됨'))
    await tap('X7p-account')
    expect(account).toHaveBeenCalled()
  })
  const sheet = async (a: Account, why: 'family' | 'keep', alone = false) => {
    const ctx = await ctxWith(a, alone)
    const cb = { onClose: vi.fn(), onJoined: vi.fn(), onSwitched: vi.fn() }
    renderWith(<AccountSheet why={why} {...cb} />, ctx, 'me')
    await act(async () => undefined)
    return { ctx, ...cb }
  }
  it('UT-AC1-V01: 가족 길 문구 · 동의 줄 · 취소. 가입하면 계정 동의 줄만', async () => {
    const a = fake()
    const { ctx, onClose, onJoined } = await sheet(a, 'family')
    expect(screen.getByText('가족과 연결하려면 가입이 필요해요')).toBeTruthy()
    expect(screen.getByText('한 번만 확인해요 · 아이 폰은 필요 없어요')).toBeTruthy()
    expect(screen.getByTestId('AC1-agree').textContent).toContain('개인정보 수집 · 서버 보관 동의')
    expect(off('AC1-google')).toBe(true)
    await tap('AC1-cancel')
    expect(onClose).toHaveBeenCalled()
    await tap('AC1-agree')
    await tap('AC1-google')
    await waitFor(() => expect(onJoined).toHaveBeenCalled())
    expect(await kinds(ctx)).toEqual(['account'])
  })
  it('가입 없이 혼자 쓰던 환자는 건강 정보 동의도 함께 받는다(그래야 기록이 남는다)', async () => {
    const { ctx, onJoined } = await sheet(fake(), 'keep', true)
    expect(screen.getByTestId('AC1-agree').textContent).toContain('건강 정보 수집 · 서버 보관 동의')
    await tap('AC1-agree')
    await tap('AC1-google')
    await waitFor(() => expect(onJoined).toHaveBeenCalled())
    expect((await kinds(ctx)).sort()).toEqual(['account', 'overseas', 'sensitive', 'share'])
  })
  it('IT-AC-008E: 다른 기록에 묶인 계정(AC2) — 되돌아갈 수 있을 때만 버튼, 안 보낸 기록을 올린 뒤에만 바꾼다', async () => {
    const taken = (can: boolean) => ({ link: vi.fn(async () => Promise.reject(new AccountError('IDN0002', can))) })
    const no = fake(REC, taken(false))
    await sheet(no, 'keep')
    await tap('AC1-agree')
    await tap('AC1-google')
    expect(screen.getByText('이 계정에 다른 다나 기록이 있어요')).toBeTruthy()
    expect(screen.queryByTestId('AC2-return')).toBeNull()
    document.body.innerHTML = ''
    const a = fake(REC, taken(true))
    const { ctx, onSwitched } = await sheet(a, 'keep')
    for (const i of [1, 2, 3]) await ctx.store.write('medication', { id: `m${i}`, person_id: 'me' })
    const sync = vi.fn(async () => false)
    ctx.store.sync = sync
    await tap('AC1-agree')
    await tap('AC1-google')
    expect(screen.getByText('예전 기록으로 가면 이 폰의 기록 3개는 따로 보관해요.')).toBeTruthy()
    await tap('AC2-return')
    expect(a.preview).not.toHaveBeenCalled()
    expect(onSwitched).not.toHaveBeenCalled()
    sync.mockResolvedValue(true)
    await tap('AC2-return')
    await waitFor(() => expect(onSwitched).toHaveBeenCalled())
    expect(a.preview).toHaveBeenCalledWith(jwt, true)
    expect((await ctx.store.select('medication', {})).length).toBe(3)
  })
  it('UT-X7g-V01: 가린 주소 · 연결한 날, 가족 연결 중에는 끊기 꺼짐, 혼자면 끊고 동의도 거둠', async () => {
    const linked = {
      status: async () => ({ linked: true, email_hint: 'mi***@gmail.com', linked_at: '2026-12-25T03:00:00Z' }),
    }
    const a = fake(undefined, linked)
    const ctx = await ctxWith(a)
    const onBack = vi.fn()
    const r = renderWith(<AccountScreen onBack={onBack} />, ctx, 'me')
    await waitFor(() => expect(screen.getByTestId('X7g-who').textContent).toBe('mi***@gmail.com · 12월 25일 연결'))
    await tap('X7g-unlink')
    await waitFor(() => expect(onBack).toHaveBeenCalled())
    expect(a.unlink).toHaveBeenCalled()
    expect(a.forget).toHaveBeenCalled()
    expect(await kinds(ctx, false)).toEqual(['account'])
    r.unmount()
    await ctx.store.write('care_link', { id: 'l1', person_id: 'me', guardian_id: 'mom', permission: 'manage' })
    renderWith(<AccountScreen onBack={onBack} />, ctx, 'me')
    expect(await screen.findByText('가족 연결 중에는 끊을 수 없어요')).toBeTruthy()
    expect(off('X7g-unlink')).toBe(true)
  })
})

describe('서버 부르기(data/account)', () => {
  it('토큰은 본문으로만 보내고, IDN 오류는 코드와 되돌아가기 여부로 옮긴다', async () => {
    const call = vi.fn(async () => ({ status: 409, data: { code: 'IDN0002', can_return: true } }))
    const a = serverAccount(call as never)
    await expect(a.link('secret')).rejects.toMatchObject({ code: 'IDN0002', canReturn: true })
    expect(call).toHaveBeenCalledWith({ method: 'POST', path: '/v1/identity/google', body: { id_token: 'secret' } })
    await a.preview('secret', true).catch(() => undefined)
    expect(call).toHaveBeenLastCalledWith({
      method: 'POST',
      path: '/v1/identity/restore/preview',
      body: { id_token: 'secret', switch: true },
    })
    await expect(serverAccount((async () => Promise.reject(new Error())) as never).status()).rejects.toBeInstanceOf(
      NeedNetwork,
    )
    expect(emailOf(jwt)).toBe('seoyeon@example.com')
    expect(emailOf('bad')).toBe('')
  })
})
