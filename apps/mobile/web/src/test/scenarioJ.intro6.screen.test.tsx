// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppProvider } from '../app/context'
import { memoryPeople } from '../data/people'
import type { Invite } from '../data/invites'
import { offlineInvites } from '../data/invites'
import { Onboarding } from '../screens/Onboarding'
import { makeCtx, phoneBack, renderWith } from './render'

/** 시나리오 연결 6차(인트로 · 보호자 길 · 뒤로) */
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
const back = async () => {
  await act(async () => {
    expect(phoneBack()).toBe(true)
  })
}
const Y = new Date().getFullYear()
const INV: Invite = {
  invite_id: 'i1',
  link_token: 'tok',
  code: '482915',
  link_expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
  code_expires_at: new Date(Date.now() + 10 * 60e3).toISOString(),
}

/** 보호자 길: 아이(이름 하늘)를 등록해 OP4까지 */
async function toOP4(kidName = '하늘') {
  const ctx = makeCtx({ ...offlineInvites, create: vi.fn(async () => INV) })
  renderWith(<Onboarding onDone={vi.fn()} />, ctx)
  for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-guardian', 'O03-next']) await tap(id)
  fireEvent.click(screen.getByText('제가 먼저 시작할게요'))
  await tap('OG1-agree')
  await tap('OG1-next')
  fireEvent.click(screen.getByText('아이'))
  await tap('OGN-next')
  const name = document.querySelector('input') as HTMLInputElement
  await act(async () => {
    fireEvent.change(name, { target: { value: kidName } })
  })
  await tap('OP1-next')
  return ctx
}
async function toOP4screen(kidName = '하늘') {
  const ctx = await toOP4(kidName)
  await type('OP2-year', String(Y - 10))
  await tap('OP2-chip-female')
  await tap('OP2-next')
  expect(at()).toBe('OP4')
  return ctx
}
/** 보호자 길: 새 가족(아이 '하늘') 등록 → 아이 폰 초대(OF1)까지 */
async function toOF1() {
  for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-guardian', 'O03-next']) await tap(id)
  fireEvent.click(screen.getByText('제가 먼저 시작할게요'))
  await tap('OG1-agree')
  await tap('OG1-next')
  fireEvent.click(screen.getByText('아이'))
  await tap('OGN-next')
  await act(async () => {
    fireEvent.change(document.querySelector('input') as HTMLInputElement, { target: { value: '하늘' } })
  })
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
async function toOGM(relation: string) {
  await toOP4screen()
  await tap('OP4-agree-all')
  await tap(`OP4-chip-${relation}`)
  await tap('OP4-next')
  await tap('OP7-unknown')
  await tap('MN1-later')
  await waitFor(() => expect(at()).toBe('OP5a'))
  await tap('OP5a-agree-all')
  await tap('OP5a-next')
  await waitFor(() => expect(at()).toBe('OP11'))
  await tap('OP11-later')
  await waitFor(() => expect(at()).toBe('OF1'))
  await tap('OF1-none')
  await tap('O10-next')
  expect(at()).toBe('OGM')
}

describe('보호자 길: 조사 · 부르는 말', () => {
  it('UT-OP2-14: 이름 받침이 있으면 "은", 없으면 "는" — 질문의 조사가 맞음', async () => {
    await toOP4('하늘')
    expect(screen.getByText('하늘은 언제 태어났어요?')).toBeTruthy()
    document.body.innerHTML = ''
    await toOP4('지수')
    expect(screen.getByText('지수는 언제 태어났어요?')).toBeTruthy()
  })
  it('UT-OP4-08: 이름 하늘 → 체크 문구 · 관계 문구의 조사가 맞음', async () => {
    await toOP4screen('하늘')
    expect(document.body.textContent).toContain('저는 하늘의 법정대리인(부모·후견인)이에요')
    expect(screen.getByText('하늘과의 관계')).toBeTruthy()
  })
  it('UT-OP4-06: 관계를 아빠로 고르면 뒤의 내 이름 단계(OGM)에서 아빠가 미리 골라져 있음', async () => {
    await toOGM('아빠')
    expect(screen.getByRole('button', { name: '아빠' }).getAttribute('aria-pressed')).toBe('true')
    expect(document.body.textContent).toContain("'아빠(이름)'으로 보여요")
  })
  it('UT-O10-03: 아이 폰이 코드로 이어졌으면 준비 완료 가족 줄에 "폰 연결됨"', async () => {
    const ctx = makeCtx({ ...offlineInvites, create: vi.fn(async () => INV) })
    const people = { ...memoryPeople(ctx.store, ctx.me), patientPhone: vi.fn(async () => true) }
    render(
      <AppProvider store={ctx.store} people={people} invites={ctx.invites} me={null} person={null}>
        <Onboarding onDone={vi.fn()} />
      </AppProvider>,
    )
    await toOF1()
    await tap('OF1-qr')
    expect(await screen.findByText('하늘 폰에 넣을 코드')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '다음' }))
    })
    expect(await screen.findByText('하늘 폰 연결됨')).toBeTruthy()
  })
})

describe('인트로 뒤로', () => {
  it('UT-OALL-01: 약 읽은 결과(MN31)에서 폰 뒤로 3번 → 한 칸씩 앞으로, 적은 값은 그대로', async () => {
    renderWith(<Onboarding onDone={vi.fn()} />, makeCtx())
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next'])
      await tap(id)
    await type('OP2-year', String(Y - 40))
    await tap('OP2-chip-female')
    await tap('OP2-next')
    fireEvent.click(document.querySelector('#op7-conds button') as HTMLElement)
    await tap('OP7-next')
    await tap('OP8-next')
    await tap('MN1-manual')
    await type('MNA1-name', 'A약')
    await tap('MNA1-slot-morning')
    await tap('MNA1-done')
    expect(at()).toBe('MN31')
    await back()
    expect(at()).toBe('MNA1')
    expect(document.body.textContent).toContain('A약')
    await back()
    expect(at()).toBe('MN1')
    await back()
    expect(at()).toBe('OP8')
  })
})
