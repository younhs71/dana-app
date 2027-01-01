// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { OVERSEAS, SENSITIVE } from '../data/consentText'
import { Onboarding } from '../screens/Onboarding'
import { InviteError, INVITE_ERRORS, offlineInvites, type Invite, type Invites } from '../data/invites'
import { NeedNetwork, ServerError } from '../data/people'
import { KID_PREVIEW, PREVIEW, makeCtx, renderWith, OFF } from './render'

/** 시나리오 연결 3차(OP5a 저장 실패 · OP11 · OF1 · O10 · OG8 · OG10 · OGC): 시험 제목에 시나리오 ID를 둔다 */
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
const off = (id: string) => {
  const b = screen.getByTestId(id) as HTMLButtonElement
  return b.matches(OFF)
}
const Y = new Date().getFullYear()
const INV: Invite = {
  invite_id: 'i1',
  link_token: 'tok',
  code: '482915',
  link_expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
  code_expires_at: new Date(Date.now() + 10 * 60e3).toISOString(),
}
const withInv = (over: Partial<Invites>): Invites => ({ ...offlineInvites, ...over })

/** 환자 본인 길로 OP5a(동의)까지 */
async function toOP5a(ctx = makeCtx(), opts: { cond?: boolean; meds?: boolean } = {}) {
  renderWith(<Onboarding onDone={vi.fn()} />, ctx)
  for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next'])
    await tap(id)
  await type('OP2-year', String(Y - 40))
  await tap('OP2-chip-female')
  await tap('OP2-next')
  if (opts.cond) {
    fireEvent.click(document.querySelector('#op7-conds button') as HTMLElement)
    await tap('OP7-next')
    await tap('OP8-next')
    await tap('MN1-later')
  } else {
    await tap('OP7-unknown')
    await tap('MN1-later')
  }
  await waitFor(() => expect(at()).toBe('OP5a'))
  await tap('OP5a-agree')
}
/** 보호자 길: 새 가족(아이)을 등록해 OP5a까지 */
async function toGuardOP5a(ctx = makeCtx()) {
  renderWith(<Onboarding onDone={vi.fn()} />, ctx)
  for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-guardian', 'O03-next']) await tap(id)
  fireEvent.click(screen.getByText('제가 먼저 시작할게요'))
  await tap('OG1-agree')
  await tap('OG1-next')
  fireEvent.click(screen.getByText('아이'))
  await tap('OGN-next')
  await tap('OP1-chip-첫째')
  await tap('OP1-next')
  await type('OP2-year', String(Y - 10))
  await tap('OP2-chip-female')
  await tap('OP2-next')
  await tap('OP4-agree-all')
  await tap('OP4-chip-엄마')
  await tap('OP4-next')
  await tap('OP7-unknown')
  await tap('MN1-later')
  await waitFor(() => expect(at()).toBe('OP5a'))
  await tap('OP5a-agree-all')
}

describe('동의(OP5a) · 저장 실패와 다시 누름', () => {
  it('UT-OP5a-11: (보호자 길) 동의하고 다음 → ME(보호자 이름 단계)로 가는 OP11이 아니라 가족 초대 화면(OP11)', async () => {
    await toGuardOP5a()
    expect(screen.getByTestId('OP5a-next').textContent).toBe('동의하고 다음')
    await tap('OP5a-next')
    await waitFor(() => expect(at()).toBe('OP11'))
  })
  it('UT-OP5a-12: (보호자 길) 동의하고 혼자만 볼게요 → 가족 초대(OP11) 없이 저장', async () => {
    const ctx = makeCtx()
    await toGuardOP5a(ctx)
    fireEvent.click(screen.getByText('동의하고 혼자만 볼게요'))
    await waitFor(() => expect(at()).not.toBe('OP5a'))
    expect(at()).not.toBe('OP11')
    expect((await ctx.store.select('person', {})).length).toBe(2)
  })
  it('UT-OP5a-13: 버튼 연타 → "저장 중…" 비활성, 사람 한 번만 생성', async () => {
    const ctx = makeCtx()
    await toOP5a(ctx)
    const next = screen.getByTestId('OP5a-next')
    fireEvent.click(next)
    fireEvent.click(next)
    await waitFor(() => expect(at()).toBe('OP11'))
    expect((await ctx.store.select('person', {})).length).toBe(1)
  })
  it('UT-OP5a-16: 동의 저장 단계만 실패 → 어느 단계인지 보이는 안내, 화면 유지', async () => {
    const ctx = makeCtx()
    const w = ctx.store.write.bind(ctx.store)
    ctx.store.write = ((t: string, v: never) =>
      t === 'consent' ? Promise.reject(new Error('x')) : w(t, v)) as typeof w
    await toOP5a(ctx)
    await tap('OP5a-next')
    expect(await screen.findByText(/저장하지 못했어요\. 다시 눌러 주세요 \(동의 저장/)).toBeTruthy()
    expect(at()).toBe('OP5a')
  })
  it('UT-OP5a-17·UT-OP5a-19: 병 이름 저장 단계만 실패 → 단계 표시, 다시 누르면 같은 사람을 또 만들지 않음', async () => {
    const ctx = makeCtx()
    const w = ctx.store.write.bind(ctx.store)
    let fail = true
    ctx.store.write = ((t: string, v: { conditions?: string }) =>
      t === 'person' && v.conditions && fail ? Promise.reject(new Error('x')) : w(t, v as never)) as typeof w
    await toOP5a(ctx, { cond: true })
    await tap('OP5a-next')
    expect(await screen.findByText(/저장하지 못했어요\. 다시 눌러 주세요 \(병 이름 저장/)).toBeTruthy()
    expect((await ctx.store.select('person', {})).length).toBe(1)
    fail = false
    await tap('OP5a-next')
    await waitFor(() => expect(at()).toBe('OP11'))
    expect((await ctx.store.select('person', {})).length).toBe(1)
  })
  it('UT-OP5a-14·UT-OP5a-15: 서버 꺼짐/500 → 연결 안내와 서버 오류 안내가 서로 다름, 화면 유지', async () => {
    for (const [err, msg] of [
      [new NeedNetwork('x'), '인터넷에 연결되면 다시 눌러 주세요'],
      [new ServerError('x'), '잠시 뒤 다시 해 주세요 · 계속되면 알려 주세요'],
    ] as const) {
      const ctx = makeCtx()
      const w = ctx.store.write.bind(ctx.store)
      ctx.store.write = ((t: string, v: never) => (t === 'person' ? Promise.reject(err) : w(t, v))) as typeof w
      await toOP5a(ctx)
      await tap('OP5a-next')
      expect(await screen.findByText(msg)).toBeTruthy()
      expect(at()).toBe('OP5a')
      document.body.innerHTML = ''
    }
  })
})

describe('OP5a 동의 문구 · 단계 표시(7차)', () => {
  const body = () => document.body.textContent ?? ''
  const more = (i: number) =>
    act(async () => void fireEvent.click(document.querySelectorAll('button.more')[i] as HTMLElement))
  it('UT-OP5a-07: ① 자세히 → 동의 문구 전문(SENSITIVE) 펼침, 접기 → 접힘, 아래 버튼은 그대로', async () => {
    await toGuardOP5a()
    await more(0)
    expect(body()).toContain(SENSITIVE.lead)
    expect(body()).toContain(SENSITIVE.note)
    expect(screen.getByTestId('OP5a-next')).toBeTruthy()
    await more(0)
    expect(body()).not.toContain(SENSITIVE.lead)
  })
  it('UT-OP5a-08 · IT-R-097N: ② 자세히 → 국외 이전 문구 전문, 동의하면 문구 판(text_version)이 기록됨', async () => {
    const ctx = makeCtx()
    await toGuardOP5a(ctx)
    await more(1)
    expect(body()).toContain(OVERSEAS.lead)
    for (const row of OVERSEAS.rows)
      for (const cell of Object.values(row))
        for (const part of String(cell).split(/\{\w+\}/)) expect(body()).toContain(part)
    await tap('OP5a-next')
    await waitFor(() => expect(at()).not.toBe('OP5a'))
    const consents = await ctx.store.select('consent', {})
    const overseas = consents.find((c) => JSON.stringify(c).includes('overseas'))
    expect(overseas?.text_version).toBeTruthy()
  })
  it('UT-OP1-02: 가족 새로 등록의 이름 화면 제목 "환자를 뭐라고 부를까요?"', async () => {
    renderWith(<Onboarding onDone={vi.fn()} />)
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-guardian', 'O03-next']) await tap(id)
    fireEvent.click(screen.getByText('제가 먼저 시작할게요'))
    await tap('OG1-agree')
    await tap('OG1-next')
    fireEvent.click(screen.getByText('아이'))
    await tap('OGN-next')
    expect(body()).toContain('환자를 뭐라고 부를까요?')
    expect(screen.getByLabelText('부르는 이름')).toBeTruthy()
  })
  it('UT-OP5a-18: 동의하고 저장할 때 약 저장 단계만 실패 → "저장하지 못했어요. 다시 눌러 주세요 (약 저장)"', async () => {
    const ctx = makeCtx()
    const w = ctx.store.write.bind(ctx.store)
    ctx.store.write = ((t: string, v: never) =>
      t === 'medication' ? Promise.reject(new Error('x')) : w(t, v)) as typeof w
    renderWith(<Onboarding onDone={vi.fn()} />, ctx)
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next'])
      await tap(id)
    await type('OP2-year', String(Y - 40))
    await tap('OP2-chip-female')
    await tap('OP2-next')
    await tap('OP7-unknown')
    await tap('MN1-manual')
    await type('MNA1-name', '약A')
    await tap('MNA1-slot-morning')
    for (const id of ['MNA1-done', 'MN31-save', 'MN7-next', 'MN34-save']) await tap(id)
    if (at() === 'MN8') await tap('MN8-skip')
    await waitFor(() => expect(at()).toBe('OP5a'))
    await tap('OP5a-agree')
    await tap('OP5a-next')
    expect(await screen.findByText(/저장하지 못했어요\. 다시 눌러 주세요 \(약 저장/)).toBeTruthy()
  })
})

describe('가족 초대(OP11) · 아이 초대(OF1) · 준비 완료(O10)', () => {
  const create = vi.fn(async () => INV)
  async function toOP11(invites: Invites = withInv({ create })) {
    await toOP5a(makeCtx(invites))
    await tap('OP5a-next')
    await waitFor(() => expect(at()).toBe('OP11'))
  }
  it('UT-OP11-02: 관계 안 고름 → "카카오톡으로 초대" 비활성', async () => {
    await toOP11()
    expect(off('OP11-kakao')).toBe(true)
    await tap('OP11-kakao')
    expect(screen.getByText('관계를 골라 주세요')).toBeTruthy()
  })
  it('UT-OP11-03: 배우자 → 동의 → QR · 코드로 초대 → 같은 자리에 6자리 코드(3+3)·카카오톡 보내기, 권한은 묻지 않고 "대신 적기 켬"으로 만듦', async () => {
    const mk = vi.fn(async () => INV)
    await toOP11(withInv({ create: mk as never }))
    await tap('OP11-chip-배우자')
    await tap('OP11-agree-share')
    await tap('OP11-other')
    expect(await screen.findByText('같이 챙길 가족을 초대해 주세요')).toBeTruthy()
    expect(screen.getByText('482 915')).toBeTruthy()
    expect((mk.mock.calls as unknown as unknown[][]).some((c) => c[1] === 'guardian_phone' && c[2] === 'manage')).toBe(
      true,
    )
    expect(document.body.textContent).toContain('받은 폰에 넣은 뒤, 내가 확인하면 연결돼요')
  })
  it('UT-OP11-K01(명세 v4.54): 카카오톡으로 초대 → 공유 창에 글과 링크(병 · 약 이름 없음) → 다음 화면, O10에 남음', async () => {
    const share = vi.fn<(d: { text: string }) => Promise<void>>(async () => undefined)
    ;(navigator as unknown as { share: unknown }).share = share
    await toOP11()
    await tap('OP11-chip-엄마')
    expect(screen.getByTestId('OP11-kakao').textContent).toBe('카카오톡으로 초대 · ④에 동의하면 켜져요')
    await tap('OP11-agree-share')
    await tap('OP11-kakao')
    await waitFor(() => expect(at()).toBe('O10'))
    expect(share.mock.calls.map(([d]) => d.text)).toEqual([
      '첫째의 약을 같이 봐요. 아래를 눌러 주세요\nhttps://dana.yoonmaru.com/i/tok',
    ])
    expect(screen.getByText('엄마 초대함')).toBeTruthy()
  })
  it('UT-OP11-K02: 공유 창을 못 열면 화면에 남아 안내, 다시 눌러도 초대는 하나', async () => {
    ;(navigator as unknown as { share: unknown }).share = vi.fn(() => Promise.reject(new Error('x')))
    const mk = vi.fn(async () => INV)
    await toOP11(withInv({ create: mk }))
    await tap('OP11-chip-엄마')
    await tap('OP11-agree-share')
    await tap('OP11-kakao')
    expect(await screen.findByText(/링크를 보내지 못했어요/)).toBeTruthy()
    await tap('OP11-kakao')
    expect(at()).toBe('OP11')
    expect(mk).toHaveBeenCalledTimes(1)
  })
  it('UT-OP11-03b(D-758-07): 엄마를 고르면 초대 만들기에 관계 "엄마"를 보냄, 기타는 안 보냄', async () => {
    const mk = vi.fn(async () => INV)
    await toOP11(withInv({ create: mk as never }))
    await tap('OP11-chip-엄마')
    await tap('OP11-agree-share')
    await tap('OP11-other')
    await waitFor(() => expect(mk).toHaveBeenCalled())
    expect((mk.mock.calls as unknown as unknown[][])[0][3]).toBe('엄마')
  })
  it('UT-OP11-03c(D-758-07): 기타는 관계를 안 보냄(Family와 같은 규칙)', async () => {
    const mk = vi.fn(async () => INV)
    await toOP11(withInv({ create: mk as never }))
    await tap('OP11-chip-기타')
    await tap('OP11-agree-share')
    await tap('OP11-other')
    await waitFor(() => expect(mk).toHaveBeenCalled())
    expect((mk.mock.calls as unknown as unknown[][])[0][3]).toBeUndefined()
  })
  it('UT-OP11-04: 서버 꺼짐 → 오류 문구, 화면 유지', async () => {
    await toOP11(withInv({ create: () => Promise.reject(new Error('x')) }))
    await tap('OP11-chip-배우자')
    await tap('OP11-agree-share')
    await tap('OP11-other')
    expect(await screen.findByText('초대를 만들지 못했어요. 다시 눌러 주세요')).toBeTruthy()
    expect(at()).toBe('OP11')
  })
  it('UT-OP11-06: 그 밖 → 나중에 할게요 → O10으로, "나중에 초대"', async () => {
    await toOP11()
    await tap('OP11-later')
    expect(at()).toBe('O10')
    expect(screen.getByText('나중에 초대')).toBeTruthy()
  })
  it('UT-O10-02·UT-O10-05: 준비 완료 각 줄 값 → 이름·나이·태어난 해와 앞에서 고른 것이 같음, 안 만들었으면 "나중에 잇기"가 아니라 "나중에 초대"', async () => {
    await toOP11()
    await tap('OP11-later')
    expect(screen.getByText(`첫째 · 40세`)).toBeTruthy()
    expect(screen.getByText(`${Y - 40}년생`)).toBeTruthy()
    expect(screen.getByText('약')).toBeTruthy()
    expect(screen.getByText('나중에 등록')).toBeTruthy()
  })
  it('UT-O10-07: 시작하기 → 인트로를 끝내고 대화 목록(C7)으로(onDone 호출)', async () => {
    const onDone = vi.fn()
    renderWith(<Onboarding onDone={onDone} />, makeCtx())
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next'])
      await tap(id)
    await type('OP2-year', String(Y - 40))
    await tap('OP2-chip-female')
    await tap('OP2-next')
    await tap('OP7-unknown')
    await tap('MN1-later')
    // 명세 v4.21: OP5 삭제 — '혼자만'은 OP5a의 '가입 없이 혼자 쓸게요'
    await waitFor(() => expect(at()).toBe('OP5a'))
    await tap('OP5a-alone')
    await waitFor(() => expect(at()).toBe('O10'))
    await tap('O10-next')
    expect(onDone).toHaveBeenCalled()
  })
  it('UT-O10-06: 약 줄 고치기 › → 가입을 마치고 약 추가 화면으로(onDone("add"))', async () => {
    const onDone = vi.fn()
    renderWith(<Onboarding onDone={onDone} />, makeCtx())
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next'])
      await tap(id)
    await type('OP2-year', String(Y - 40))
    await tap('OP2-chip-female')
    await tap('OP2-next')
    await tap('OP7-unknown')
    await tap('MN1-later')
    // 명세 v4.21: OP5 삭제 — '혼자만'은 OP5a의 '가입 없이 혼자 쓸게요'
    await waitFor(() => expect(at()).toBe('OP5a'))
    await tap('OP5a-alone')
    await waitFor(() => expect(at()).toBe('O10'))
    fireEvent.click(screen.getAllByText('고치기 ›')[1])
    expect(onDone).toHaveBeenCalledWith('add')
  })
})

describe('아이 폰 초대(OF1) · 보호자 알림(OG8·OG10)', () => {
  async function toOF1(invites: Invites) {
    const ctx = makeCtx(invites)
    renderWith(<Onboarding onDone={vi.fn()} />, ctx)
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-guardian', 'O03-next']) await tap(id)
    fireEvent.click(screen.getByText('제가 먼저 시작할게요'))
    await tap('OG1-agree')
    await tap('OG1-next')
    fireEvent.click(screen.getByText('아이'))
    await tap('OGN-next')
    await tap('OP1-chip-첫째')
    await tap('OP1-next')
    await type('OP2-year', String(Y - 10))
    await tap('OP2-chip-female')
    await tap('OP2-next')
    await tap('OP4-agree-all')
    await tap('OP4-chip-엄마')
    await tap('OP4-next')
    await tap('OP7-unknown')
    await tap('MN1-later')
    await waitFor(() => expect(at()).toBe('OP5a'))
    await tap('OP5a-agree-all')
    await tap('OP5a-next')
    await waitFor(() => expect(at()).toBe('OP11'))
    await tap('OP11-later')
    await waitFor(() => expect(at()).toBe('OF1'))
  }
  it('UT-OP11-05·UT-OF1-04: 아이 폰·14세 미만 → 나중에 할게요 → OF1로 / 폰이 없어요 · 나중에 → O10으로', async () => {
    await toOF1(withInv({ create: vi.fn(async () => INV) }))
    await tap('OF1-none')
    expect(at()).toBe('O10')
    expect(screen.getByText('나중에 초대')).toBeTruthy()
  })
  it('UT-OF1-02: QR 보여 주기 → 코드·링크 생성(아이 폰 역할 patient_phone)', async () => {
    const create = vi.fn(async () => INV)
    await toOF1(withInv({ create }))
    await tap('OF1-qr')
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls.at(-1)).toEqual([expect.any(String), 'patient_phone'])
    expect(await screen.findByText(/링크는 7일 동안 한 번 쓸 수 있어요/)).toBeTruthy()
  })
  it('UT-OF1-05: 인터넷 끊김 → 공통 끊김 문구, 공유 창 안 뜸', async () => {
    const share = vi.fn()
    ;(navigator as unknown as { share: unknown }).share = share
    await toOF1(withInv({ create: () => Promise.reject(new NeedNetwork('x')) }))
    await tap('OF1-share')
    expect(await screen.findByText('인터넷에 연결되면 다시 눌러 주세요')).toBeTruthy()
    expect(share).not.toHaveBeenCalled()
  })
  it('UT-OF1-06: 공유 창 취소 → 오류 없이 화면 유지(catch)', async () => {
    ;(navigator as unknown as { share: unknown }).share = vi.fn(() =>
      Promise.reject(Object.assign(new Error('cancel'), { name: 'AbortError' })),
    )
    await toOF1(withInv({ create: vi.fn(async () => INV) }))
    await tap('OF1-share')
    await waitFor(() => expect((navigator.share as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1))
    expect(at()).toBe('OF1')
    expect(document.querySelector('.notice')).toBeNull()
  })
})

describe('초대받은 보호자(OGC → OGM → OG8 → OG10)', () => {
  async function toOGC(accept: Invites['accept'], preview = KID_PREVIEW) {
    const onDone = vi.fn()
    const state = vi.fn(async () => ({
      state: 'linked' as const,
      role: 'guardian_phone' as const,
      person_id: 'p1',
      me: 'g1',
      person_name: '민지',
      relation: preview.relation,
      my_name: '서연',
    }))
    const address = { ...offlineInvites.address, state }
    renderWith(
      <Onboarding onDone={onDone} />,
      makeCtx(withInv({ accept, preview: async (k) => (k.code ? preview : PREVIEW), address })),
    )
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-guardian', 'O03-next', 'OG1-agree', 'OG1-next'])
      await tap(id)
    expect(at()).toBe('OGC')
    return { onDone, address }
  }
  /** 코드 → OGL에 이름 → 수락 → 보낸 쪽이 확인함 */
  async function join(preview = MINJI) {
    const r = await toOGC(
      vi.fn(async () => ({ state: 'waiting' }) as const),
      preview,
    )
    await type('OGC-code', '123456')
    await tap('OGC-next')
    await waitFor(() => expect(at()).toBe('OGL'))
    await type('OGL-name', '서연')
    await tap('OGL-accept')
    return r
  }
  const MINJI = { ...PREVIEW, from: '민지', person_name: '민지' }
  const guardian = vi.fn(async () => ({ state: 'waiting' }) as const)
  it('UT-OGL-02 · D-758-06: 초대 링크로 열면 "○○ 님이 초대했어요"와 나를 부른 이름 · 할 수 있는 일 · 약 알림 표', async () => {
    const preview = vi.fn(async () => MINJI)
    renderWith(<Onboarding onDone={vi.fn()} link="tok-1" />, makeCtx(withInv({ preview })))
    expect(await screen.findByText('민지 님이 초대했어요')).toBeTruthy()
    expect(preview).toHaveBeenCalledWith({ link_token: 'tok-1' })
    expect(screen.getByTestId('OGL-table').textContent).toBe(
      '나를 부른 이름엄마할 수 있는 일같이 보기 · 대신 적기약 알림약을 안 먹었을 때만',
    )
    expect(screen.getByText('민지 님에게 보일 내 이름')).toBeTruthy()
  })
  it('UT-OGL-03 · D-758-06: 보기만 초대는 "같이 보기"', async () => {
    const preview = vi.fn(async () => ({ ...MINJI, permission: 'view' }))
    renderWith(<Onboarding onDone={vi.fn()} link="tok-2" />, makeCtx(withInv({ preview })))
    await screen.findByText('민지 님이 초대했어요')
    expect(screen.getByTestId('OGL-table').textContent).not.toContain('대신 적기')
  })
  it('UT-OGM-V01: OGM 내 이름(보호자) 그림의 글 · 필수 · 관계 칩, 이름이 비면 [다음]이 꺼지고 이유 글', async () => {
    await join({ ...MINJI, relation: '' })
    await waitFor(() => expect(at()).toBe('OGM'))
    const t = () => document.body.textContent ?? ''
    for (const w of ['보호자님 이름을 알려 주세요', '민지 님 폰에', '내 이름', '필수', '민지 님에게 나는', '그 밖에'])
      expect(t()).toContain(w)
    for (const w of ['엄마', '아빠', '배우자', '자녀', '형제자매', '그 밖에']) expect(t()).toContain(w)
    await type('OGM-name', '')
    expect(off('OGM-next')).toBe(true)
    await tap('OGM-next')
    expect(t()).toContain('이름을 적어 주세요')
    fireEvent.click(screen.getByText('엄마'))
    await type('OGM-name', '서연')
    await tap('OGM-next')
    await waitFor(() => expect(at()).toBe('OG8'))
  })
  it('UT-OGM-04 · D-758-02: 관계가 없는 초대만 OGM에서 묻고, 적은 이름은 채워져 있다', async () => {
    await join({ ...MINJI, relation: '' })
    await waitFor(() => expect(at()).toBe('OGM'))
    expect(document.body.textContent).toContain('민지 님에게 나는')
    expect((screen.getByTestId('OGM-name') as HTMLInputElement).value).toBe('서연')
  })
  it('UT-OGC-05: 7자리 입력 시도 → 6자리에서 멈춤', async () => {
    await toOGC(guardian)
    await type('OGC-code', '1234567')
    expect((screen.getByTestId('OGC-code') as HTMLInputElement).value).toBe('123456')
  })
  it('UT-OGC-14: 서버 꺼짐 → 연결 안내', async () => {
    await toOGC(vi.fn(async () => Promise.reject(new NeedNetwork('x'))))
    await type('OGC-code', '123456')
    await tap('OGC-next')
    expect(await screen.findByText('인터넷에 연결되면 다시 눌러 주세요')).toBeTruthy()
  })
  it('UT-OGC-15: 서버 오류 → 서버 오류 공통 문구', async () => {
    await toOGC(vi.fn(async () => Promise.reject(new ServerError('x'))))
    await type('OGC-code', '123456')
    await tap('OGC-next')
    expect(await screen.findByText('잠시 뒤 다시 해 주세요 · 계속되면 알려 주세요')).toBeTruthy()
  })
  it('UT-OGC-16: 연결하기 연타 → "연결하는 중…" 비활성, 한 번만', async () => {
    const accept = vi.fn(() => new Promise<never>(() => undefined))
    await toOGC(accept)
    await type('OGC-code', '123456')
    fireEvent.click(screen.getByTestId('OGC-next'))
    fireEvent.click(screen.getByTestId('OGC-next'))
    await waitFor(() => expect(accept).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('OGC-next').textContent).toMatch(/연결하는 중/)
  })
  it('UT-OG8-02·UT-OG8-03: 이름을 적고 수락했으니 OGM 없이 알림으로 / 알림 없이 계속 → OG10(알림 꺼짐 표시)', async () => {
    await join()
    await waitFor(() => expect(at()).toBe('OG8'))
    await tap('OG8-skip')
    expect(at()).toBe('OG10')
    expect(screen.getByText('알림 꺼짐 · 설정에서 켤 수 있어요')).toBeTruthy()
  })
  it('UT-OG10-02: 시작하기 → 인트로를 끝내고 대화 목록으로(onDone 호출)', async () => {
    const { onDone } = await join()
    await waitFor(() => expect(at()).toBe('OG8'))
    await tap('OG8-skip')
    await tap('OG10-next')
    expect(onDone).toHaveBeenCalled()
  })
})
void InviteError
void INVITE_ERRORS
