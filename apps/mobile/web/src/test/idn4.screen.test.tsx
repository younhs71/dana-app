// @vitest-environment jsdom
import { ServerError } from '../data/people'
import { inviteText } from '../data/inviteShare'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { Shell } from '../App'
import { waitFor as noteWait, waiting } from '../app/inviteWait'
import { offlineAccount, type Account, type Found } from '../data/account'
import {
  isEmail,
  serverAddressInvites,
  type AddressInvites,
  type Inbox,
  type Incoming,
  type Linked,
  type Sent,
} from '../data/addressInvites'
import { InviteError, offlineInvites, type Invites } from '../data/invites'
import { NeedNetwork } from '../data/people'
import { fillText, noteSettings } from '../data/settings'
import { memoryPeople } from '../data/people'
import { FamilyInvite } from '../screens/Family'
import { Onboarding } from '../screens/Onboarding'
import { makeCtx, renderWith, settled, type Ctx } from './render'

/** 묶음 IDN-4 Google 주소로 가족 초대(B4 v4.58 · 시나리오 v4.23). 서버는 가짜 AddressInvites */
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
const off = (id: string) => screen.getByTestId(id).matches(':disabled, [aria-disabled="true"], [data-off="true"]')
const has = (t: string) => document.body.textContent!.includes(t)
const soon = (t: string) => waitFor(() => expect(has(t)).toBe(true))
const jwt = `x.${btoa(JSON.stringify({ email: 'seoyeon@example.com' }))}.y`

const until = '2099-01-01T00:00:00Z'
const IN: Incoming = {
  invite_id: 'i1',
  role: 'guardian_phone',
  from: '하늘이',
  person_name: '하늘이',
  relation: '엄마',
  alert_mode: 'missed',
  expires_at: until,
}
const TO_PATIENT: Incoming = { ...IN, role: 'patient_phone', from: '엄마(서연)', relation: '' }
const LINKED: Linked = {
  state: 'linked',
  role: 'guardian_phone',
  person_id: 'kid',
  me: 'mom',
  person_name: '하늘이',
  relation: '엄마',
  changed: false,
  kept: null,
}
const box = (over: Partial<Inbox> = {}): Inbox => ({ incoming: [], waiting: [], sent: [], need_token: false, ...over })

type Fakes = { [K in keyof AddressInvites]: Mock<AddressInvites[K]> }
function fakes(over: Partial<AddressInvites> = {}, inbox: Inbox = box()) {
  const address = {
    create: vi.fn<AddressInvites['create']>(async () => undefined),
    inbox: vi.fn<AddressInvites['inbox']>(async () => inbox),
    accept: vi.fn<AddressInvites['accept']>(async () => ({ state: 'waiting' })),
    decline: vi.fn<AddressInvites['decline']>(async () => undefined),
    cancel: vi.fn<AddressInvites['cancel']>(async () => undefined),
    confirm: vi.fn<AddressInvites['confirm']>(async () => LINKED),
    state: vi.fn<AddressInvites['state']>(async () => ({ state: 'waiting' })),
    ...over,
  } as Fakes
  const create = vi.fn<Invites['create']>(async () => ({
    invite_id: 'x',
    link_token: 'tok',
    code: '482915',
    link_expires_at: until,
    code_expires_at: until,
  }))
  return { address, invites: { ...offlineInvites, create, address } }
}
const google = (found: Found = { found: 'none' }, linked = true): Account => ({
  ...offlineAccount,
  available: async () => true,
  signIn: vi.fn(async () => ({ token: jwt, reason: null })),
  preview: vi.fn(async () => found),
  link: vi.fn(async () => ({ linked: true })),
  status: vi.fn(async () => ({ linked })),
})
/** 사람이 있는 폰: 환자 혼자 · 보호자(가상 환자 등록) */
async function patientPhone(ctx: Ctx): Promise<string> {
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({
    display_name: '하늘이',
    birth_year: 1990,
    relation: 'self',
    phone_kind: 'own',
  })
  ctx.me.id = me
  return me
}
async function guardianPhone(ctx: Ctx, kind: 'none' | 'child' = 'none') {
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '서연', birth_year: null, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const kid = await people.createOther({
    display_name: '하늘이',
    birth_year: kind === 'child' ? 2018 : 1990,
    relation: 'child',
    phone_kind: kind,
    guardian_name: '엄마',
  })
  return { me, kid }
}
const intro = async (...ids: string[]) => {
  for (const id of ['O00-next', 'O01-next', 'O02-next', ...ids]) await tap(id)
}
const consents = async (ctx: Ctx) =>
  (await ctx.store.select('consent', {})).filter((c) => c.granted).map((c) => `${String(c.kind)}`)

beforeEach(() => noteSettings({ family_requires_account: 1 }))

describe('F2 가족 초대', () => {
  const open = async (f = fakes(), account = google(), rel = true) => {
    const ctx = makeCtx(f.invites, account)
    const me = await patientPhone(ctx)
    const onSent = vi.fn()
    renderWith(<FamilyInvite onBack={() => undefined} onSent={onSent} />, ctx, me, me)
    await waitFor(() => expect(at()).toBe('F2'))
    if (rel) await tap('F2-chip-rel-엄마') // 미리 골라져 있지 않다(v4.152)
    return { ...f, ctx, me, onSent }
  }
  /** F2 → '다른 방법'(F2g) */
  const toF2g = async () => {
    await tap('F2-agree-share')
    await tap('F2-other')
    expect(at()).toBe('F2g')
  }
  it('UT-F2-03: 하늘 폰을 고르고 초대 만들기 → 아이 폰용 초대(역할 patient_phone)', async () => {
    noteSettings({ family_requires_account: 0 })
    const f = fakes()
    const ctx = makeCtx(f.invites, google())
    const { kid } = await guardianPhone(ctx, 'child')
    renderWith(<FamilyInvite patientPhone onBack={() => undefined} />, ctx, ctx.me.id, kid)
    await waitFor(() => expect(at()).toBe('F2p'))
    await tap('F2p-other')
    await soon('482 915')
    expect((f.invites.create as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][1]).toBe('patient_phone')
  })
  it('UT-F2-04: 서버 오류로 초대를 못 만들면 공통 오류 문구, 화면 유지', async () => {
    noteSettings({ family_requires_account: 0 })
    const f = fakes()
    f.invites.create = vi.fn(async () => Promise.reject(new ServerError('x')))
    await open(f)
    await tap('F2-agree-share')
    await tap('F2-other')
    await soon('잠시 뒤 다시 해 주세요 · 계속되면 알려 주세요')
    expect(at()).toBe('F2')
  })
  it('UT-F2-05: 보내는 글이 가족 폰과 아이 폰에서 다르다', () => {
    expect(inviteText('하늘', false)).toBe('하늘의 약을 같이 봐요. 아래를 눌러 주세요')
    expect(inviteText('하늘', true)).toBe('하늘 폰에서 이 링크를 눌러요')
  })
  it('UT-F2-G01: 관계 · 동의가 비면 카톡 버튼 꺼짐. 다른 방법(F2g)에서는 주소가 비거나 틀리면 꺼짐 + 까닭 한 줄', async () => {
    await open(undefined, undefined, false)
    expect(document.querySelector('[data-testid^="F2-chip-rel"][aria-pressed="true"]')).toBeNull()
    await tap('F2-other')
    expect(at() === 'F2' && has('관계를 골라 주세요')).toBe(true)
    await tap('F2-chip-rel-엄마')
    expect(has('엄마 폰에 약 알림을 언제 보낼까요?') && has('엄마가 수락하고 내가 확인하면 연결돼요')).toBe(true)
    expect(off('F2-kakao')).toBe(true)
    await tap('F2-other') // 동의 전에는 넘어가지 않고 까닭만
    expect(at() === 'F2' && has('동의해 주세요')).toBe(true)
    await tap('F2-agree-share')
    expect(off('F2-kakao')).toBe(false)
    await tap('F2-chip-rel-직접 적기')
    expect(document.activeElement).toBe(document.querySelector('[data-testid="F2-rel-own"]')) // 화면명세 2.6: 열리면 바로 커서
    await tap('F2-kakao') // 눌러야 이유가 보임(희성님 12/27)
    expect(off('F2-kakao') && has('관계를 골라 주세요')).toBe(true)
    await type('F2-rel-own', '이모')
    expect(off('F2-kakao')).toBe(false)
    await tap('F2-other')
    await tap('F2g-next')
    expect(off('F2g-next') && has('Google 주소를 적어 주세요')).toBe(true)
    await type('F2g-email', 'seoyeon@')
    await tap('F2g-next')
    expect(off('F2g-next') && has('Google 주소를 다시 확인해 주세요')).toBe(true)
    await type('F2g-email', 'seoyeon@example.com')
    expect(off('F2g-next')).toBe(false)
    expect(has('이모의 Google 주소') && has('이모가 다나를 열면 초대가 보여요 · 메일은 가지 않아요')).toBe(true)
    expect(isEmail('a@b') || isEmail('a b@c.d') || !isEmail(' a.b+c@d.co.kr ')).toBe(false)
  })
  it('UT-F2-G02: 확인 창 [고치기]는 적은 것 그대로, [초대]는 동의를 먼저 남기고 보낸다', async () => {
    const { address, ctx, me, onSent } = await open()
    await tap('F2-chip-alert-every')
    await toF2g()
    await type('F2g-email', 'seoyeon@example.com')
    await tap('F2g-next')
    expect(has('seoyeon@example.com으로 초대할까요?')).toBe(true)
    await tap('F2gc-fix')
    expect((screen.getByTestId('F2g-email') as HTMLInputElement).value).toBe('seoyeon@example.com')
    expect(address.create).not.toHaveBeenCalled()
    await tap('F2g-next')
    await tap('F2gc-send')
    await waitFor(() => expect(onSent).toHaveBeenCalled())
    expect(address.create).toHaveBeenCalledWith({
      person_id: me,
      role: 'guardian_phone',
      target_email: 'seoyeon@example.com',
      relation: '엄마',
      alert_mode: 'every',
    })
    expect((await consents(ctx)).sort()).toEqual(['overseas', 'sensitive', 'share', 'share_guardian'])
  })
  it('UT-F2-G04: 하루 한도를 넘으면 보내지지 않고 까닭(숫자는 설정값)', async () => {
    noteSettings({ family_requires_account: 1, account_invite_daily: 3 })
    const r = serverAddressInvites(async () => ({ status: 429, data: { code: 'FAM0013', limit: 3 } as never }))
    const { onSent } = await open(fakes({ create: vi.fn(r.create) }))
    await toF2g()
    await type('F2g-email', 'seoyeon@example.com')
    for (const id of ['F2g-next', 'F2gc-send']) await tap(id)
    await soon('오늘은 초대를 더 보낼 수 없어요 · 하루 3번까지예요')
    expect(onSent).not.toHaveBeenCalled()
  })
  it('UT-F2-G06 · UT-F2-02: 다른 방법 → QR · 코드. 받은 폰에 넣어도 내가 확인해야 연결된다고 알림', async () => {
    const { invites } = await open()
    await toF2g()
    await tap('F2g-code')
    await soon('482 915')
    expect(at()).toBe('X3i')
    expect(invites.create).toHaveBeenCalledTimes(1)
    expect(has('받은 폰에 넣은 뒤, 내가 확인하면 연결돼요')).toBe(true)
    expect(has(fillText('코드는 {code_minutes}분 · 링크는 {invite_days}일'))).toBe(true)
  })
  it('스위치가 꺼져 있어도 카톡이 큰 버튼, 작은 글은 QR · 코드로 바로', async () => {
    noteSettings({ family_requires_account: 0 })
    await open()
    expect(screen.getByTestId('F2-other').textContent).toBe('옆에 있으면 QR · 코드로 초대')
    await tap('F2-agree-share')
    await tap('F2-other')
    await soon('482 915')
    expect(at()).toBe('X3i')
  })
  it('UT-F2-K02: 가입 전이면(FAM0012) 가입 안내를 띄우고, 가입하면 이어서 카톡 공유 창', async () => {
    const share = vi.fn<(d: { text: string }) => Promise<void>>(async () => undefined)
    ;(navigator as unknown as { share: unknown }).share = share
    const f = fakes()
    f.invites.create.mockRejectedValueOnce(new InviteError('가입이 필요해요', 'FAM0012'))
    const { onSent } = await open(f, google({ found: 'none' }, false))
    await tap('F2-agree-share')
    await tap('F2-kakao')
    await soon('가족과 연결하려면 가입이 필요해요')
    expect(share).not.toHaveBeenCalled()
    await tap('AC1-agree')
    await tap('AC1-google')
    await waitFor(() => expect(onSent).toHaveBeenCalled())
    expect(share).toHaveBeenCalledTimes(1)
  })
  it('보호자: 등록한 어른은 본인 폰도 주소로, 아이 폰은 가입 없이 링크 · QR', async () => {
    const f = fakes()
    const ctx = makeCtx(f.invites, google())
    const { me, kid } = await guardianPhone(ctx)
    const onSent = vi.fn()
    const r = renderWith(<FamilyInvite patientPhone onBack={() => undefined} onSent={onSent} />, ctx, me, kid)
    await soon('하늘이 폰으로 초대를 보내요')
    expect(has('동의') || has('약 알림을 언제')).toBe(false)
    expect(has('하늘이가 수락하고 내가 확인하면 연결돼요')).toBe(true)
    await tap('F2p-other')
    await type('F2g-email', 'haneul@example.com')
    await tap('F2g-next')
    await tap('F2gc-send')
    await waitFor(() => expect(onSent).toHaveBeenCalled())
    expect(f.address.create).toHaveBeenCalledWith({
      person_id: kid,
      role: 'patient_phone',
      target_email: 'haneul@example.com',
    })
    r.unmount()
    const c2 = makeCtx(fakes().invites, google())
    const g2 = await guardianPhone(c2, 'child')
    renderWith(<FamilyInvite patientPhone onBack={() => undefined} />, c2, g2.me, g2.kid)
    await soon('큰 버튼으로 답하기')
    expect(has('하늘이 폰에서 링크를 누르면 바로 연결돼요')).toBe(true)
    expect(screen.getByTestId('F2p-other').textContent).toBe('옆에 있으면 QR · 코드로 초대') // 스위치가 켜져도
    await tap('F2p-other')
    await soon('QR을 찍어요')
    expect(at()).toBe('X3i')
  })
})

describe('인트로: 받은 초대', () => {
  const start = async (f: ReturnType<typeof fakes>, account: Account) => {
    const ctx = makeCtx(f.invites, account)
    const onDone = vi.fn()
    renderWith(<Onboarding onDone={onDone} />, ctx)
    return { ctx, onDone }
  }
  const OG1 = ['O03-guardian', 'O03-next']
  it.each(['join', 'new'])('UT-OGI-G01: 보호자예요(%s)에서 Google 확인 → 고른 길과 상관없이 OGA', async (way) => {
    const f = fakes({}, box({ incoming: [IN] }))
    await start(f, google({ found: 'invite' }))
    await intro(...OG1, `OG1-${way}`, 'OG1-agree', 'OG1-next')
    await waitFor(() => expect(at()).toBe('OGA'))
    expect(f.address.inbox).toHaveBeenCalledWith(jwt)
  })
  it('UT-OGI-G01 · UT-OGI-G02: 초대를 받았어요 → Google 확인이면 OGA, 초대 코드면 Google을 묻지 않고 코드', async () => {
    const a = google({ found: 'invite' })
    await start(fakes({}, box({ incoming: [IN] })), a)
    await intro('O03-invited', 'OGI-code', 'OGI-next')
    expect(has('6자리 코드를 넣어 주세요')).toBe(true)
    expect(a.signIn).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(document.querySelector('.back')!))
    for (const id of ['OGI-google', 'OGI-agree', 'OGI-next']) await tap(id)
    await waitFor(() => expect(at()).toBe('OGA'))
  })
  it('UT-OGA-G01 · UT-OGM-V01 · IT-AC-025N: 네 줄 → 수락 → 기다림 → 확인되면 이름 · 알림 · 준비 완료', async () => {
    let linked = false
    const f = fakes(
      { state: vi.fn(async () => (linked ? LINKED : ({ state: 'waiting' } as const))) },
      box({ incoming: [IN] }),
    )
    const { ctx, onDone } = await start(f, google({ found: 'invite' }))
    await intro(...OG1, 'OG1-agree', 'OG1-next')
    await waitFor(() => expect(at()).toBe('OGA'))
    expect(screen.getByTestId('OGA-table').textContent).toBe(
      '보낸 사람하늘이나를 부른 이름엄마할 수 있는 일같이 보기 · 대신 적기약 알림약을 안 먹었을 때만',
    )
    expect(has('하늘이 님이 한 번 더 확인하면 연결돼요')).toBe(true)
    await tap('OGA-accept')
    expect(f.address.accept).toHaveBeenCalledWith('i1', { id_token: jwt })
    await waitFor(() => expect(at()).toBe('OGAw'))
    expect(has('하늘이 님이 확인하면 연결돼요')).toBe(true)
    expect((await ctx.store.select('person', {})).length).toBe(0) // 확인 전에는 사람도 기록도 없음
    expect(waiting()).toEqual({ id: 'i1', intro: true })
    linked = true
    await tap('OGAw-next')
    await waitFor(() => expect(at()).toBe('OGM'))
    expect(screen.getByTestId('OGM-chip-엄마').getAttribute('aria-pressed')).toBe('true')
    expect(has('바꿀 수 있어요')).toBe(true)
    expect(await consents(ctx)).toEqual(['account'])
    expect(document.activeElement).toBe(document.querySelector('[data-testid="OGM-name"]')) // 화면명세 2.6: 열리면 바로 커서
    await type('OGM-name', '서연')
    await tap('OGM-next')
    await waitFor(() => expect(at()).toBe('OG8'))
    await tap('OG8-skip')
    await tap('OG10-next')
    expect(onDone).toHaveBeenCalled()
  })
  it('기다리다 앱을 다시 켜면 기다림 화면부터. 취소되면 알려 주고 처음으로(UT-ACK-G02)', async () => {
    noteWait({ id: 'i1', intro: true })
    const f = fakes({}, box({ waiting: [IN] }))
    await start(f, google())
    expect(at()).toBe('OGAw')
    await soon('하늘이 님이 확인하면 연결돼요')
    f.address.state.mockResolvedValue({ state: 'cancelled' })
    await tap('OGAw-next')
    await waitFor(() => expect(at()).toBe('O03'))
    expect(has('초대가 취소됐어요')).toBe(true)
    expect(waiting()).toBeNull()
  })
  it('UT-OGA-G02 · G03: 두 건이면 목록에서 고르고, 모르는 사람이면 그것만 닫힘. 다 닫으면 들어온 길로', async () => {
    const f = fakes({}, box({ incoming: [IN, { ...IN, invite_id: 'i2', from: '별이', person_name: '별이' }] }))
    await start(f, google({ found: 'invite' }))
    await intro(...OG1, 'OG1-new', 'OG1-agree', 'OG1-next')
    await soon('초대가 2개 왔어요')
    await tap('OGA-invite-i1')
    await tap('OGA-unknown')
    expect(f.address.decline).toHaveBeenCalledWith('i1', jwt)
    await soon('별이 님이 초대했어요')
    await tap('OGA-unknown')
    await waitFor(() => expect(at()).toBe('OGN'))
  })
  it('UT-OGW-G01: 초대 확인하기 → 아직이면 안내, 왔으면 OGA', async () => {
    const f = fakes()
    const a = google()
    await start(f, a)
    await intro(...OG1, 'OG1-agree', 'OG1-next')
    await waitFor(() => expect(at()).toBe('OGW'))
    await tap('OGW-next')
    await soon('아직 온 초대가 없어요')
    vi.mocked(a.preview).mockResolvedValue({ found: 'invite' })
    f.address.inbox.mockResolvedValue(box({ incoming: [IN] }))
    await tap('OGW-next')
    await waitFor(() => expect(at()).toBe('OGA'))
  })
  it('IT-AC-027N: 환자 본인은 누가 등록했는지 보고 건강 정보 동의까지 → 이어지면 바로 시작', async () => {
    const f = fakes(
      { state: vi.fn(async () => ({ ...LINKED, role: 'patient_phone' as const, person_id: 'kid', me: 'kid' })) },
      box({ incoming: [TO_PATIENT] }),
    )
    const { ctx, onDone } = await start(f, google({ found: 'invite' }))
    await intro('O03-invited', 'OGI-agree', 'OGI-next')
    await soon('엄마(서연)님이 하늘이님을 먼저 등록했어요')
    expect(off('OGA-accept') && has('건강 정보 수집 · 서버 보관 동의')).toBe(true)
    await tap('OGA-agree')
    await tap('OGA-accept')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect((await consents(ctx)).sort()).toEqual(['account', 'overseas', 'sensitive', 'share'])
  })
  it('기존 사용자(O03g)로 들어온 사람은 가입 동의를 OGA에서 받는다', async () => {
    await start(fakes({}, box({ incoming: [IN] })), google({ found: 'invite' }))
    await intro('O03-move', 'O03-next', 'O03g-next')
    await waitFor(() => expect(at()).toBe('OGA'))
    expect(off('OGA-accept')).toBe(true)
    await tap('OGA-unknown')
    await waitFor(() => expect(at()).toBe('O03g'))
  })
})

describe('인트로: 가족 부르기', () => {
  const toOP5a = async () => {
    await intro('O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next')
    await type('OP2-year', String(new Date().getFullYear() - 40))
    for (const id of ['OP2-chip-female', 'OP2-next', 'OP7-unknown', 'MN1-later']) await tap(id)
    await waitFor(() => expect(at()).toBe('OP5a'))
  }
  const start = (f: ReturnType<typeof fakes>, a: Account) => {
    const ctx = makeCtx(f.invites, a)
    renderWith(<Onboarding onDone={vi.fn()} />, ctx)
    return ctx
  }
  it('UT-OP11-G01: 주소로 초대하면 다음으로 가고 O10에 남음. 알림 방식은 묻지 않음', async () => {
    const f = fakes()
    start(f, google())
    await toOP5a()
    for (const id of ['OP5a-agree', 'OP5a-next']) await tap(id)
    await waitFor(() => expect(at()).toBe('OP11'))
    expect(has('가족(보호자)를 초대해요') && !has('약 알림')).toBe(true)
    await tap('OP11-chip-엄마')
    for (const id of ['OP11-agree-share', 'OP11-other']) await tap(id)
    expect(at()).toBe('F2g')
    await type('F2g-email', 'seoyeon@example.com')
    for (const id of ['F2g-next', 'F2gc-send']) await tap(id)
    await waitFor(() => expect(at()).toBe('O10'))
    expect(f.address.create.mock.calls[0][0]).toMatchObject({ role: 'guardian_phone', relation: '엄마' })
    expect(f.address.create.mock.calls[0][0].alert_mode).toBeUndefined()
    expect(has('엄마 초대함')).toBe(true)
  })
  it('UT-OP11-G01: 다른 방법 › QR · 코드 보여 주기 → 코드 화면(OP11q)', async () => {
    const f = fakes()
    start(f, google())
    await toOP5a()
    for (const id of ['OP5a-agree', 'OP5a-next', 'OP11-chip-엄마', 'OP11-agree-share', 'OP11-other', 'F2g-code'])
      await tap(id)
    await soon('482 915')
    expect(at()).toBe('OP11q')
    expect(f.address.create).not.toHaveBeenCalled()
  })
  it('환자가 가입할 때 이미 온 초대가 있으면: 적던 기록으로 가입하고 OGA → XM', async () => {
    const f = fakes(
      {
        accept: vi.fn<AddressInvites['accept']>(async (_i, o) =>
          o.pick
            ? { state: 'waiting' }
            : {
                state: 'choose',
                mine: { meds: 3, days: 92, last: null },
                theirs: { meds: 2, days: 14, last: null },
              },
        ),
      },
      box({ incoming: [TO_PATIENT] }),
    )
    const a = google({ found: 'invite' })
    const ctx = start(f, a)
    await toOP5a()
    for (const id of ['OP5a-agree', 'OP5a-next']) await tap(id)
    await waitFor(() => expect(at()).toBe('OGA'))
    expect(a.link).toHaveBeenCalled()
    expect((await ctx.store.select('person', {})).length).toBe(1)
    ctx.store.sync = async () => true
    await tap('OGA-accept')
    await waitFor(() => expect(at()).toBe('XM'))
    // 환자는 자기 폰의 기록이 먼저 골라져 있고, 그걸로 나누려면 ④
    expect(screen.getByTestId('XM-mine').getAttribute('aria-pressed')).toBe('true')
    expect(off('XM-next')).toBe(true)
    await tap('XM-agree-share')
    await tap('XM-next')
    expect(f.address.accept).toHaveBeenLastCalledWith('i1', { pick: 'mine' })
    await waitFor(() => expect(at()).toBe('O10'))
    expect(waiting()).toEqual({ id: 'i1', intro: false })
  })
  it.each([
    ['어른', 'other', 40, true],
    ['청소년', 'child', 17, true],
    ['아이', 'child', 9, false],
  ] as const)('UT-OF1-G01: %s', async (_w, who, age, byMail) => {
    const f = fakes()
    start(f, google())
    await intro('O03-guardian', 'O03-next', 'OG1-new', 'OG1-agree', 'OG1-next')
    await waitFor(() => expect(at()).toBe('OGN'))
    await act(async () =>
      fireEvent.click(screen.getByText({ other: '다른 가족', child: '아이' }[who], { selector: 'b' })),
    )
    await tap('OGN-next')
    await tap('OP1-chip-첫째')
    await tap('OP1-next')
    await type('OP2-year', String(new Date().getFullYear() - age))
    await tap('OP2-chip-female')
    await tap('OP2-next')
    if (at() === 'OP4') for (const id of ['OP4-agree-all', 'OP4-chip-엄마', 'OP4-next']) await tap(id)
    for (const id of ['OP7-unknown', 'MN1-later']) await tap(id)
    await waitFor(() => expect(at()).toBe('OP5a'))
    for (const id of ['OP5a-agree-all', 'OP5a-next']) await tap(id)
    await waitFor(() => expect(at()).toBe('OP11'))
    await tap('OP11-later')
    await waitFor(() => expect(at()).toBe(byMail ? 'OF1a' : 'OF1'))
    expect(screen.queryByTestId('OF1-qr') !== null).toBe(!byMail)
    if (!byMail) return
    expect(screen.getByTestId('OF1a-kakao').textContent).toBe('카카오톡으로 초대')
    await tap('OF1a-other')
    await type('F2g-email', 'haneul@example.com')
    await tap('F2g-next')
    await tap('F2gc-send')
    await waitFor(() => expect(at()).toBe('O10'))
    expect(f.address.create.mock.calls[0][0].role).toBe('patient_phone')
  })
})

describe('이미 쓰는 폰', () => {
  const SENT: Sent = {
    invite_id: 's1',
    person_id: '',
    role: 'guardian_phone',
    state: 'confirm',
    relation: '엄마',
    person_name: '하늘이',
    hint: 'se***@example.com',
    expires_at: until,
    accepted_name: '서연',
  }
  const open = async (f: ReturnType<typeof fakes>, account = google(), who: 'patient' | 'guardian' = 'patient') => {
    const ctx = makeCtx(f.invites, account)
    ctx.store.sync = async () => true
    const ids = who === 'patient' ? { me: await patientPhone(ctx), kid: '' } : await guardianPhone(ctx)
    renderWith(<Shell firstTime={false} />, ctx, ids.me, ids.kid || ids.me)
    return { ctx, ...ids }
  }
  it('UT-ACK-G01: 앱을 열면 받은 사람이 적은 이름 · 가린 주소 · 관계 → 맞아요, 연결해요', async () => {
    const f = fakes({}, box({ sent: [SENT] }))
    const { me } = await open(f)
    f.address.confirm.mockResolvedValue({ state: 'linked', person_id: me, me, person_name: '하늘이' })
    await soon('엄마(서연) 님이 초대를 수락했어요. 맞나요?')
    expect(has('받은 사람이 적은 이름서연') && has('Google 주소se***@example.com') && has('관계엄마')).toBe(true)
    f.address.inbox.mockResolvedValue(box())
    await settled(() => tap('ACK-ok'))
    expect(f.address.confirm).toHaveBeenCalledWith('s1', undefined)
    await waitFor(() => expect(screen.queryByTestId('screen-ACK')).toBeNull())
  })
  it('UT-ACK-G02: 아니에요 → 초대 취소. 이름을 모르는 새 폰이면 관계와 주소만', async () => {
    const f = fakes({}, box({ sent: [{ ...SENT, accepted_name: '' }] }))
    await open(f)
    await soon('엄마 님이 초대를 수락했어요. 맞나요?')
    expect(has('받은 사람이 적은 이름')).toBe(false)
    await settled(() => tap('ACK-no'))
    // 한 번 더 묻는다: 그대로 두면 마지막 확인으로 돌아온다
    await soon('초대를 취소할까요?')
    expect(has('취소하면 엄마 님과 연결되지 않아요')).toBe(true)
    await tap('ACKc-back')
    expect(f.address.cancel).not.toHaveBeenCalled()
    expect(screen.getByTestId('screen-ACK')).toBeTruthy()
    await settled(() => tap('ACK-no'))
    await tap('ACKc-yes')
    expect(f.address.cancel).toHaveBeenCalledWith('s1')
    expect(f.address.confirm).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByTestId('screen-ACK')).toBeNull())
  })
  it('D-1226-20: 창이 저절로 뜬 직후에 닿은 눌림은 받지 않는다', async () => {
    const f = fakes({}, box({ sent: [SENT] }))
    await open(f)
    await soon('엄마(서연) 님이 초대를 수락했어요. 맞나요?')
    for (const id of ['ACK-no', 'ACK-ok']) await tap(id)
    expect(f.address.cancel).not.toHaveBeenCalled()
    expect(f.address.confirm).not.toHaveBeenCalled()
    expect(screen.getByTestId('screen-ACK')).toBeTruthy()
  })
  it.each(['patient', 'guardian'] as const)(
    'D-1226-18(IT-KKO-013N): %s 폰에서 수락 알림을 누르면 대화방 위에 마지막 확인',
    async (who) => {
      const f = fakes()
      const { me, kid } = await open(f, google(), who)
      const room = `room:${kid || me}`
      // 답할 초대가 없으면 대화방만
      await act(async () => void window.__danaOpen!(room))
      await waitFor(() => expect(f.address.inbox).toHaveBeenCalled())
      expect(screen.queryByTestId('screen-ACK')).toBeNull()
      f.address.inbox.mockResolvedValue(box({ sent: [SENT] }))
      for (let i = 0; i < 2; i++) {
        await act(async () => void window.__danaOpen!(room))
        await soon('엄마(서연) 님이 초대를 수락했어요. 맞나요?')
        // 닫으면 대화방이 남고, 알림을 다시 누르면 다시 뜬다
        await settled(async () => void fireEvent.click(screen.getByTestId('screen-ACK').parentElement!))
        await waitFor(() => expect(screen.queryByTestId('screen-ACK')).toBeNull())
        expect(screen.getByTestId('screen-C1')).toBeTruthy()
      }
      expect(f.address.cancel).not.toHaveBeenCalled()
    },
  )
  it("UT-C1v-01: 대화방 '초대를 수락했어요' 줄: 확인 전인 초대만 [확인하기] → 마지막 확인", async () => {
    const f = fakes({}, box({ sent: [SENT] }))
    const ctx = makeCtx(f.invites, google())
    ctx.store.sync = async () => true
    const me = await patientPhone(ctx)
    const room = (await ctx.store.select('chat_room', { person_id: me }))[0]
    for (const id of ['s0', 's1'])
      await ctx.store.write('chat_message', {
        id: crypto.randomUUID(),
        person_id: me,
        room_id: room?.id ?? 'r',
        sender_kind: 'system',
        kind: 'news',
        subject_key: `invite:ack:${id}`,
        body: '엄마 님이 초대를 수락했어요\n확인하면 연결돼요',
        quiet: false,
        created_at: new Date().toISOString(),
      })
    renderWith(<Shell firstTime={false} />, ctx, me, me)
    // 첫 화면은 홈 — 대화 목록에 방이 그려진 뒤(사람 읽기 끝) 알림을 누른다
    await tap('tab-C7')
    await waitFor(() => expect(document.querySelector('.room-list .list-row strong')?.textContent).toMatch(/ 방$/))
    await act(async () => void window.__danaOpen!(`room:${me}`))
    await soon('엄마(서연) 님이 초대를 수락했어요. 맞나요?')
    const close = () => settled(async () => void fireEvent.click(screen.getByTestId('screen-ACK').parentElement!))
    await close()
    await waitFor(() => expect(screen.getAllByTestId('C1-invite-ack')).toHaveLength(1))
    await tap('C1-invite-ack')
    await soon('엄마(서연) 님이 초대를 수락했어요. 맞나요?')
  })
  it.each(['ok', 'other'])('UT-XMC-G01: 환자 폰에서 %s', async (btn) => {
    const mine = { meds: 3, days: 92, last: null }
    const theirs = { meds: 2, days: 14, last: null }
    const f = fakes({}, box({ sent: [{ ...SENT, choice: { pick: 'mine', mine, theirs, can_change: true } }] }))
    await open(f)
    await soon("엄마(서연) 님이 '하늘이 폰의 약 목록'을 골랐어요")
    expect(screen.getByTestId('XMC-use').textContent).toBe('하늘이 폰 · 약 3개')
    expect(screen.getByTestId('XMC-keep').textContent).toBe('엄마가 적은 목록 · 약 2개')
    await settled(() => tap(`XMC-${btn}`))
    expect(f.address.confirm).toHaveBeenCalledWith('s1', btn === 'ok' ? undefined : 'theirs')
  })
  it('UT-ACKc-01: XMC 보호자 폰: 환자가 고른 것을 바꿀 수 없다', async () => {
    const s = { meds: 1, days: 1, last: null }
    const f = fakes(
      {},
      box({
        sent: [{ ...SENT, role: 'patient_phone', choice: { pick: 'theirs', mine: s, theirs: s, can_change: false } }],
      }),
    )
    await open(f, google(), 'guardian')
    await soon("하늘이 님이 '하늘이 폰의 약 목록'을 골랐어요")
    expect(screen.queryByTestId('XMC-other')).toBeNull()
    await settled(() => tap('XMC-no'))
    expect(f.address.cancel).not.toHaveBeenCalled()
    await tap('ACKc-yes')
    expect(f.address.cancel).toHaveBeenCalledWith('s1')
  })
  it('UT-XM-G01 · G02: 같은 사람인지 묻고 → 두 기록 → 취소하면 아무것도 안 바뀜 → 다시 열면 고르기부터', async () => {
    const f = fakes(
      {
        accept: vi.fn<AddressInvites['accept']>(async (_i, o) =>
          !o.same_person
            ? { state: 'ask_same', cared_name: '하늘이' }
            : o.pick
              ? { state: 'waiting' }
              : {
                  state: 'choose',
                  mine: { meds: 2, days: 14, last: '2026-12-01' },
                  theirs: { meds: 3, days: 92, last: null },
                },
        ),
      },
      box({ incoming: [IN] }),
    )
    const { ctx } = await open(f, google(), 'guardian')
    await soon('하늘이 님이 초대했어요')
    await tap('OGA-accept')
    await soon('등록해 둔 하늘이와 같은 사람인가요?')
    await tap('OGA-same')
    await waitFor(() => expect(at()).toBe('XM'))
    expect(screen.getByTestId('XM-theirs').textContent).toContain('하늘이 폰의 약 목록약 3개 · 기록 92일')
    expect(screen.getByTestId('XM-mine').textContent).toContain('내가 적은 약 목록약 2개 · 기록 14일 · 마지막 12월 1일')
    expect(screen.getByTestId('XM-theirs').getAttribute('aria-pressed')).toBe('true')
    await tap('XM-cancel')
    expect(at()).not.toBe('XM')
    expect(f.address.accept.mock.calls.every(([, o]) => !o.pick)).toBe(true)
    expect((await ctx.store.select('person', {})).length).toBe(2)
  })
  it('등록해 둔 환자와 다른 사람이면 연결하지 않는다. 안 올라간 기록이 있으면 수락 전에 멈춘다', async () => {
    const f = fakes(
      { accept: vi.fn(async () => ({ state: 'ask_same', cared_name: '별이' }) as const) },
      box({ incoming: [IN] }),
    )
    const { ctx } = await open(f, google(), 'guardian')
    await soon('하늘이 님이 초대했어요')
    ctx.store.sync = async () => false
    await tap('OGA-accept')
    await soon('인터넷에 연결되면 다시 눌러 주세요')
    expect(f.address.accept).not.toHaveBeenCalled()
    ctx.store.sync = async () => true
    await tap('OGA-accept')
    await soon('등록해 둔 별이와 같은 사람인가요?')
    await tap('OGA-different')
    await soon('이미 별이 님을 챙기고 있어요')
  })
  it('보호자 폰에 결과 안내: 환자가 다른 기록으로 정함 · 초대가 취소됨', async () => {
    noteWait({ id: 'i1', intro: false })
    const f = fakes()
    const { me } = await open(
      fakes({ state: vi.fn(async () => ({ ...LINKED, me: 'x', changed: true, kept: 'theirs' as const })) }),
      google(),
      'guardian',
    )
    expect(me && f).toBeTruthy()
    await soon("하늘이 님이 '하늘이 폰의 약 목록'으로 정했어요")
    await tap('OGAn-ok')
    expect(waiting()).toBeNull()
  })
  it('X7L: 수락 기다리는 중 · 취소, UT-F2-G05: 가입 전이면 AC1 먼저', async () => {
    const f = fakes()
    const ctx = makeCtx(f.invites, google({ found: 'none' }, false))
    const me = await patientPhone(ctx)
    f.address.inbox.mockResolvedValue(box({ sent: [{ ...SENT, person_id: me, state: 'waiting' }] }))
    renderWith(<Shell firstTime={false} after="familyList" />, ctx, me, me)
    await soon('수락 기다리는 중')
    expect(screen.getByTestId('X7L-sent').textContent).toContain('엄마')
    await tap('X7L-cancel')
    expect(f.address.cancel).toHaveBeenCalledWith('s1', true)
    await tap('X7L-invite')
    await soon('가족과 연결하려면 가입이 필요해요')
    await tap('AC1-cancel')
    expect(at()).toBe('X7L')
    await tap('X7L-invite')
    await tap('AC1-agree')
    await tap('AC1-google')
    await waitFor(() => expect(at()).toBe('F2'))
    // 보내면 연결 관리로 돌아온다(UT-F2-G02)
    for (const id of ['F2-chip-rel-엄마', 'F2-agree-share', 'F2-other']) await tap(id)
    await type('F2g-email', 'seoyeon@example.com')
    for (const id of ['F2g-next', 'F2gc-send']) await tap(id)
    await waitFor(() => expect(at()).toBe('X7L'))
  })
  it('예전에 가입한 계정(need_token)은 묻지 않고 한 번 더 확인', async () => {
    const f = fakes({ inbox: vi.fn(async (t) => (t ? box({ incoming: [IN] }) : box({ need_token: true }))) })
    await open(f, { ...google(), silent: async () => jwt })
    await soon('하늘이 님이 초대했어요')
  })
  it('초대가 없거나 서버에 못 닿으면 지금 화면 그대로(페르소나: 환자 혼자)', async () => {
    const f = fakes({ inbox: vi.fn(() => Promise.reject(new NeedNetwork('x'))) })
    await open(f)
    await waitFor(() => expect(at()).toBe('H1'))
    expect(f.address.state).not.toHaveBeenCalled()
  })
})

it('서버 답 → 안내: 취소 · 역할 충돌은 InviteError, 못 닿으면 인터넷 안내', async () => {
  const call = (status: number, data: unknown) => serverAddressInvites(async () => ({ status, data: data as never }))
  await expect(call(404, { code: 'FAM0003' }).accept('i', {})).rejects.toMatchObject({ code: 'FAM0003' })
  const e = await call(409, { code: 'FAM0011', role: '보호자', cared_name: '별이' })
    .accept('i', {})
    .catch((x: Error) => x)
  expect(e).toBeInstanceOf(InviteError)
  expect((e as Error).message).toContain('이미 별이 님을 챙기고 있어요')
  await expect(call(500, null).inbox()).rejects.not.toBeInstanceOf(InviteError)
  await expect(call(204, null).cancel('i')).resolves.toBeUndefined()
})
