// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Shell } from '../App'
import { waitFor as noteWait, waiting } from '../app/inviteWait'
import { offlineAccount, type Account } from '../data/account'
import type { AddressInvites, Inbox, Progress, Sent } from '../data/addressInvites'
import { INVITE_ERRORS } from '../data/inviteErrors'
import { InviteError, offlineInvites, type InvitePreview, type Invites } from '../data/invites'
import { memoryPeople } from '../data/people'
import { noteSettings } from '../data/settings'
import { Onboarding } from '../screens/Onboarding'
import { KID_PREVIEW, makeCtx, PREVIEW, renderWith, settled, type Ctx } from './render'

/** 카카오톡으로 가족 초대 1단계(B4 v4.60 · 명세 v4.54): 링크를 받은 쪽(OGL)과 보낸 쪽 마지막 확인 */
const at = () => {
  const all = document.querySelectorAll('[data-testid^="screen-"]')
  return all[all.length - 1]?.getAttribute('data-testid')?.slice(7)
}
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
const has = (t: string) => document.body.textContent!.includes(t)
const soon = (t: string) => waitFor(() => expect(has(t)).toBe(true))
const jwt = `x.${btoa(JSON.stringify({ email: 'seoyeon@example.com' }))}.y`
const LINK = { link_token: 'tok' }
const box = (over: Partial<Inbox> = {}): Inbox => ({ incoming: [], waiting: [], sent: [], need_token: false, ...over })
const linked = (over: object = {}): Progress => ({
  state: 'linked',
  role: 'guardian_phone',
  person_id: 'kid',
  me: 'mom',
  person_name: '하늘이',
  relation: '엄마',
  changed: false,
  kept: null,
  my_name: '서연',
  ...over,
})

function fakes(preview: InvitePreview | Error = PREVIEW, inbox: Inbox = box()) {
  const address = {
    ...offlineInvites.address,
    inbox: vi.fn<AddressInvites['inbox']>(async () => inbox),
    cancel: vi.fn<AddressInvites['cancel']>(async () => undefined),
    state: vi.fn<AddressInvites['state']>(async () => ({ state: 'waiting' })),
  }
  return {
    ...offlineInvites,
    address,
    preview: vi.fn<Invites['preview']>(async () => {
      if (preview instanceof Error) throw preview
      return preview
    }),
    accept: vi.fn<Invites['accept']>(async () => ({ state: 'waiting' })),
    decline: vi.fn<Invites['decline']>(async () => undefined),
    renewLink: vi.fn<Invites['renewLink']>(async () => ({ link_token: 'new', link_expires_at: PREVIEW.expires_at })),
  }
}
const google = (found: Awaited<ReturnType<Account['preview']>> = { found: 'none' }): Account => ({
  ...offlineAccount,
  available: async () => true,
  signIn: vi.fn(async () => ({ token: jwt, reason: null })),
  preview: vi.fn(async () => found),
  link: vi.fn(async () => ({ linked: true })),
  status: vi.fn(async () => ({ linked: true })),
})
const consents = async (ctx: Ctx) =>
  (await ctx.store.select('consent', {})).filter((c) => c.granted).map((c) => String(c.kind))

/** 앱이 없던 폰이 카톡 링크로 처음 연 것 */
async function open(f = fakes(), account: Account = google()) {
  const ctx = makeCtx(f, account)
  const onDone = vi.fn()
  renderWith(<Onboarding onDone={onDone} link="tok" />, ctx)
  await waitFor(() => expect(f.preview).toHaveBeenCalledWith(LINK))
  await act(async () => undefined)
  return { ctx, onDone }
}

beforeEach(() => noteSettings({ family_requires_account: 0 }))

describe('OGL 카톡 링크를 처음 쓰는 폰에서', () => {
  it('UT-OGL-K01: 이름과 동의가 있어야 켜짐 → Google로 가입하며 수락 → 기다림 → 확인되면 이름은 다시 묻지 않고 알림', async () => {
    const f = fakes()
    const a = google()
    const { ctx, onDone } = await open(f, a)
    expect(at()).toBe('OGL')
    expect(off('OGL-accept') && has('내 이름을 적어 주세요')).toBe(true)
    await type('OGL-name', '  ')
    expect(off('OGL-accept')).toBe(true)
    await type('OGL-name', ' 서연 ')
    expect(off('OGL-accept') && has('동의를 눌러 주세요')).toBe(true)
    await tap('OGL-agree')
    expect(screen.getByTestId('OGL-accept').textContent).toBe('동의하고 Google로 가입하기')
    await tap('OGL-accept')
    await waitFor(() => expect(at()).toBe('OGAw'))
    expect(f.accept).toHaveBeenCalledWith({ ...LINK, name: '서연', id_token: jwt })
    // 보낸 쪽이 확인하기 전에는 이 폰에 아무것도 없다
    expect(await ctx.store.select('person', {})).toEqual([])
    expect(waiting()).toEqual({ id: 'i1', intro: true })
    f.address.state.mockResolvedValue(linked())
    await tap('OGAw-next')
    await waitFor(() => expect(at()).toBe('OG8'))
    expect(await consents(ctx)).toContain('account')
    await tap('OG8-skip')
    await tap('OG10-next')
    expect(onDone).toHaveBeenCalled()
  })
  it('UT-OGL-K02: Google 계정이 없는 가족: 이름 · 동의를 채우면 가입 없이 수락(스위치 0)', async () => {
    const f = fakes()
    const a = google()
    await open(f, a)
    await tap('OGL-no-account')
    expect(f.accept).not.toHaveBeenCalled()
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('내 이름을 적어 주세요')
    await type('OGL-name', '서연')
    await tap('OGL-agree')
    await tap('OGL-no-account')
    await waitFor(() => expect(at()).toBe('OGAw'))
    expect(f.accept).toHaveBeenCalledWith({ ...LINK, name: '서연' })
    expect(a.signIn).not.toHaveBeenCalled()
  })
  it('UT-OGL-K02: 가입이 필수면(스위치 1) 가입 없이 수락은 없다', async () => {
    noteSettings({ family_requires_account: 1 })
    await open()
    expect(screen.queryByTestId('OGL-no-account')).toBeNull()
  })
  it('Google을 못 쓰는 앱: 수락 하나만', async () => {
    const f = fakes()
    await open(f, offlineAccount)
    await type('OGL-name', '서연')
    await tap('OGL-agree')
    await tap('OGL-accept')
    await waitFor(() => expect(at()).toBe('OGAw'))
    expect(f.accept).toHaveBeenCalledWith({ ...LINK, name: '서연' })
  })
  it('UT-OGL-K03: Google 확인을 취소하면 화면에 남고 수락하지 않는다', async () => {
    const f = fakes()
    await open(f, { ...google(), signIn: vi.fn(async () => ({ token: null, reason: 'cancel' as const })) })
    await type('OGL-name', '서연')
    await tap('OGL-agree')
    await tap('OGL-accept')
    expect(at()).toBe('OGL')
    expect(f.accept).not.toHaveBeenCalled()
    expect((screen.getByTestId('OGL-name') as HTMLInputElement).value).toBe('서연')
  })
  it('UT-OGL-K04: 모르는 사람이에요 → 거절하고 처음 화면으로', async () => {
    const f = fakes()
    await open(f)
    await tap('OGL-unknown')
    expect(f.decline).toHaveBeenCalledWith(LINK)
    await waitFor(() => expect(at()).not.toBe('OGL'))
    expect(f.accept).not.toHaveBeenCalled()
  })
  it('UT-OGL-K05: 기한이 지난 링크는 까닭을 보이고 수락 버튼이 없다', async () => {
    await open(fakes(new InviteError(INVITE_ERRORS.FAM0004, 'FAM0004')))
    await soon(INVITE_ERRORS.FAM0004)
    expect(screen.queryByTestId('OGL-accept')).toBeNull()
  })
  it('UT-OGL-K07: 이미 수락한 링크를 다시 누르면 바로 기다리는 화면', async () => {
    await open(fakes({ ...PREVIEW, state: 'waiting' }))
    await waitFor(() => expect(at()).toBe('OGAw'))
    expect(has('하늘이 님이 확인하면 연결돼요')).toBe(true)
  })
  it('UT-OGL-K06: 어른 환자 본인 폰: 건강 정보 동의까지 받고 보낸 쪽 확인을 기다린다', async () => {
    const f = fakes({ ...PREVIEW, role: 'patient_phone', from: '엄마(서연)', relation: '' })
    const { ctx, onDone } = await open(f)
    expect(has('엄마(서연)님이 하늘이님을 먼저 등록했어요')).toBe(true)
    await type('OGL-name', '하늘이')
    await tap('OGL-agree')
    await tap('OGL-no-account')
    await waitFor(() => expect(at()).toBe('OGAw'))
    f.address.state.mockResolvedValue(linked({ role: 'patient_phone', me: 'kid' }))
    await tap('OGAw-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(await consents(ctx)).toContain('sensitive')
  })
  it('UT-OGL-K08: 아이 폰: 이름도 가입도 묻지 않고 바로 연결', async () => {
    const f = fakes(KID_PREVIEW)
    f.accept.mockResolvedValue({ person_id: 'kid', me: 'kid', role: 'patient_phone' })
    const { onDone } = await open(f)
    expect(has('하늘이 폰으로 연결해요')).toBe(true)
    expect(screen.queryByTestId('OGL-name')).toBeNull()
    await act(async () => fireEvent.click(screen.getByText('연결하기')))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(f.accept).toHaveBeenCalledWith(LINK)
  })
})

describe('이미 쓰는 폰', () => {
  const SENT: Sent = {
    invite_id: 's1',
    person_id: '',
    role: 'guardian_phone',
    state: 'waiting',
    relation: '엄마',
    person_name: '하늘이',
    hint: null,
    via: 'link',
    expires_at: '2099-01-01T00:00:00Z',
    accepted_name: '',
  }
  async function shell(
    f: ReturnType<typeof fakes>,
    over: { after?: 'familyList'; link?: string; sent?: boolean } = {},
  ) {
    const ctx = makeCtx(f, google())
    ctx.store.sync = async () => true
    const me = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '하늘이',
      birth_year: 1990,
      relation: 'self',
      phone_kind: 'own',
    })
    ctx.me.id = me
    if (over.sent) f.address.inbox.mockResolvedValue(box({ sent: [{ ...SENT, person_id: me }] }))
    renderWith(<Shell firstTime={false} after={over.after} link={over.link} />, ctx, me, me)
    await act(async () => undefined)
  }
  it('UT-OGL-K09: 카톡 링크를 누르면 이름 · 동의 없이 수락만 → 대화 목록에서 기다림', async () => {
    const f = fakes({ ...PREVIEW, person_name: '별이', from: '별이' })
    await shell(f, { link: 'tok' })
    await soon('별이 님이 초대했어요')
    expect(screen.queryByTestId('OGL-name') ?? screen.queryByTestId('OGL-agree')).toBeNull()
    await tap('OGL-accept')
    expect(f.accept).toHaveBeenCalledWith(LINK)
    await waitFor(() => expect(waiting()).toEqual({ id: 'i1', intro: false }))
  })
  it('가입이 필수인데 가입 전이면(FAM0012) 가입하고 이어서 수락', async () => {
    const f = fakes()
    f.accept.mockRejectedValueOnce(new InviteError(INVITE_ERRORS.FAM0012, 'FAM0012'))
    await shell(f, { link: 'tok' })
    await waitFor(() => expect(at()).toBe('OGL'))
    await tap('OGL-accept')
    await soon('가족과 연결하려면 가입이 필요해요')
    await tap('AC1-agree')
    await tap('AC1-google')
    await waitFor(() => expect(f.accept).toHaveBeenCalledTimes(2))
  })
  it('UT-ACK-K01: 보낸 쪽: 링크 초대는 주소 없이 적은 이름으로 확인한다', async () => {
    const f = fakes(PREVIEW, box({ sent: [{ ...SENT, state: 'confirm', accepted_name: '서연' }] }))
    await shell(f)
    await soon('엄마(서연) 님이 초대를 수락했어요. 맞나요?')
    expect(has('받은 사람이 적은 이름서연') && has('모르는 이름이면')).toBe(true)
    expect(screen.queryByTestId('ACK-hint')).toBeNull()
    await settled(() => tap('ACK-no'))
    await tap('ACKc-yes')
    expect(f.address.cancel).toHaveBeenCalledWith('s1')
  })
  it('UT-X7L-K01: 연결 관리: 다시 보내기는 새 링크를 만들어 공유 창으로', async () => {
    const share = vi.fn<(d: { text: string }) => Promise<void>>(async () => undefined)
    ;(navigator as unknown as { share: unknown }).share = share
    const f = fakes()
    await shell(f, { after: 'familyList', sent: true })
    await soon('수락 기다리는 중 · 1월 1일까지')
    await tap('X7L-again')
    await waitFor(() => expect(share).toHaveBeenCalled())
    expect(f.renewLink).toHaveBeenCalledWith('s1')
    expect(share.mock.calls[0][0].text).toBe(
      '하늘이의 약을 같이 봐요. 아래를 눌러 주세요\nhttps://dana.yoonmaru.com/i/new',
    )
  })
  it('페르소나 환자 혼자: 초대가 없으면 아무 화면도 뜨지 않는다', async () => {
    noteWait(null)
    const f = fakes()
    await shell(f)
    await waitFor(() => expect(at()).toBe('H1'))
    expect(f.preview).not.toHaveBeenCalled()
    expect(f.address.state).not.toHaveBeenCalled()
  })
})

describe('인트로를 켜 둔 채 카톡 초대 링크를 누름(D-1226-14, 희성님 실사용 12/26)', () => {
  const comeBack = async () => {
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
  }
  const start = (next: string | null) => {
    const inv = fakes()
    const pendingLink = vi.fn(async (): Promise<string | null> => next)
    renderWith(<Onboarding onDone={vi.fn()} pendingLink={pendingLink} />, makeCtx(inv))
    return { inv, pendingLink }
  }
  it('첫 화면에서 링크를 누르고 돌아오면 바로 OGL', async () => {
    const { inv } = start('tok2')
    expect(at()).toBe('O00')
    await comeBack()
    await soon('초대')
    expect(inv.preview).toHaveBeenCalledWith({ link_token: 'tok2' })
    expect(at()).toBe('OGL')
  })
  it('6자리 코드 화면에서 눌러도 코드 없이 OGL', async () => {
    const { inv, pendingLink } = start(null)
    for (const label of ['시작하기', '다음', '다음', '초대를 받았어요'])
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: label }))
      })
    expect(at()).toBe('OGC')
    expect(has('카톡에서 초대 링크를 다시 눌러 주세요')).toBe(true)
    pendingLink.mockResolvedValue('tok3')
    await comeBack()
    await waitFor(() => expect(at()).toBe('OGL'))
    expect(inv.preview).toHaveBeenCalledWith({ link_token: 'tok3' })
  })
  it("D-758-08: 첫 화면에 있는 채 링크가 들어오면(visibility 그대로) 'danaLink'로 바로 OGL", async () => {
    const { inv } = start('tok4')
    await act(async () => void window.dispatchEvent(new Event('danaLink')))
    await waitFor(() => expect(at()).toBe('OGL'))
    expect(inv.preview).toHaveBeenCalledWith({ link_token: 'tok4' })
  })
  it('D-758-08: 알림을 못 받는 옛 앱도 [시작하기]가 그 초대로 간다(일반 가입 O01이 아님)', async () => {
    const { inv } = start('tok5')
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '시작하기' })))
    await waitFor(() => expect(at()).toBe('OGL'))
    expect(inv.preview).toHaveBeenCalledWith({ link_token: 'tok5' })
  })
  it('누른 링크가 없으면 그 화면 그대로', async () => {
    const { pendingLink } = start(null)
    await comeBack()
    expect(pendingLink).toHaveBeenCalled()
    expect(at()).toBe('O00')
  })
})
