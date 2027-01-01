// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Onboarding } from '../screens/Onboarding'
import { InviteError, INVITE_ERRORS, offlineInvites, type Invites } from '../data/invites'
import { NeedNetwork } from '../data/people'
import { KID_PREVIEW, PREVIEW, makeCtx, renderWith, OFF } from './render'

/** 시나리오 단위 자동 시험(인트로 · 보호자 길 · 초대 코드): 시험 제목에 시나리오 ID를 둔다 */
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
/** 꺼진 버튼: disabled, 또는 이유 글이 있는 꺼짐(aria-disabled — 명세 2.6 눌림은 받고 빠진 칸으로) */
const off = (id: string) => {
  const b = screen.getByTestId(id) as HTMLButtonElement
  return b.matches(OFF)
}
const THIS_YEAR = new Date().getFullYear()

async function toO03(props: Partial<React.ComponentProps<typeof Onboarding>> = {}) {
  const r = renderWith(<Onboarding onDone={vi.fn()} {...props} />)
  await tap('O00-next')
  await tap('O01-next')
  await tap('O02-next')
  return r
}
async function toOP2(year?: number) {
  await toO03()
  await tap('O03-patient')
  await tap('O03-next')
  await tap('OP1s-chip-첫째')
  await tap('OP1s-next')
  expect(at()).toBe('OP2')
  if (year) await type('OP2-year', String(year))
}

describe('인트로 · 직접 해보기', () => {
  it('UT-O00-04 · UT-OGC-02 · IT-V4-040N: 가족초대 링크로 열면 O00 · O03 · 역할 선택 없이 OGL(받은 링크)부터(명세 v4.21)', () => {
    renderWith(<Onboarding onDone={vi.fn()} link="tok-1" />)
    expect(at()).toBe('OGC')
    expect(screen.getByText('가족(보호자)가 보낸 초대예요')).toBeTruthy()
  })

  it('UT-O02-05: 곳·정도를 고르고 저장하면 완료 문구가 뜨고 서버·폰 DB에 증상 기록이 생기지 않는다(연습)', async () => {
    const ctx = makeCtx()
    renderWith(<Onboarding onDone={vi.fn()} />, ctx)
    await tap('O00-next')
    await tap('O01-next')
    await tap('O02-chip-3')
    fireEvent.click(screen.getByText('머리가 아파요'))
    await act(async () => {
      fireEvent.click(screen.getByText('저장하기'))
    })
    expect(at()).toBe('O02b')
    expect(screen.getByText(/잘했어요/)).toBeTruthy()
    expect(screen.getByText(/연습이라 기록에는 남지 않아요/)).toBeTruthy()
    for (const t of ['symptom_record', 'symptom_place']) expect((await ctx.store.select(t, {})).length).toBe(0)
  })
})

describe('보호자 · 시작(OG1)', () => {
  async function toOG1() {
    await toO03()
    await tap('O03-guardian')
    await tap('O03-next')
    expect(at()).toBe('OG1')
  }
  it('UT-OG1-02: 제가 먼저 시작할게요 → 동의하고 가입 → OGN(누구를 챙기나요)', async () => {
    await toOG1()
    fireEvent.click(screen.getByText('제가 먼저 시작할게요'))
    await tap('OG1-agree')
    await tap('OG1-next')
    expect(at()).toBe('OGN')
  })
  it('UT-OG1-04: 환자가 이미 다나를 써요 → 동의하고 가입 → OGC 코드 칸', async () => {
    await toOG1()
    fireEvent.click(screen.getByText('환자가 이미 다나를 써요'))
    await tap('OG1-agree')
    await tap('OG1-next')
    expect(at()).toBe('OGC')
    expect(screen.getByTestId('OGC-code')).toBeTruthy()
  })
})

describe('태어난 해(OP2) · 보호자 확인(OP4)', () => {
  it('UT-OP2-09: 10살 → 다음 → OP4(법정대리인)', async () => {
    await toOP2(THIS_YEAR - 10)
    await tap('OP2-chip-female') // 성별 필수(12/19)
    await tap('OP2-next')
    expect(at()).toBe('OP4')
  })
  it('UT-OP2-10: 어른 → 다음 → OP4 없이 OP7(명세 v4.21 OP5 삭제)', async () => {
    await toOP2(THIS_YEAR - 40)
    await tap('OP2-chip-female') // 성별 필수(12/19)
    await tap('OP2-next')
    expect(at()).toBe('OP7')
  })
  it('UT-OP2-11: 법정대리인 판단 경계 — 14세까지는 OP4, 15세부터는 OP7', async () => {
    await toOP2(THIS_YEAR - 14)
    await tap('OP2-chip-female') // 성별 필수(12/19)
    await tap('OP2-next')
    expect(at()).toBe('OP4')
    await tap('OP4-back')
    await type('OP2-year', String(THIS_YEAR - 15))
    await tap('OP2-chip-female') // 성별 필수(12/19)
    await tap('OP2-next')
    expect(at()).toBe('OP7')
  })
  async function toOP4() {
    await toOP2(THIS_YEAR - 10)
    await tap('OP2-chip-female') // 성별 필수(12/19)
    await tap('OP2-next')
    expect(at()).toBe('OP4')
  }
  it('UT-OP4-02 · IT-R-134E: 아무것도 안 함 → 확인했어요 비활성', async () => {
    await toOP4()
    expect(off('OP4-next')).toBe(true)
  })
  it('UT-OP4-03 · IT-R-134E: 체크만 → 비활성', async () => {
    await toOP4()
    await tap('OP4-agree-all')
    expect(off('OP4-next')).toBe(true)
  })
  it('UT-OP4-04 · IT-R-134E: 관계만 → 비활성', async () => {
    await toOP4()
    await tap('OP4-chip-엄마')
    expect(off('OP4-next')).toBe(true)
  })
  it('UT-OP4-05: 체크 + 엄마 → 확인했어요 → OP7(명세 v4.21 OP5 삭제)', async () => {
    await toOP4()
    await tap('OP4-agree-all')
    await tap('OP4-chip-엄마')
    expect(off('OP4-next')).toBe(false)
    await tap('OP4-next')
    expect(at()).toBe('OP7')
  })
})

describe('동의(OP5a, 명세 v4.21: OP5를 합쳐 늘 나옴)', () => {
  async function toOP5() {
    await toOP2(THIS_YEAR - 40)
    await tap('OP2-chip-female') // 성별 필수(12/19)
    await tap('OP2-next')
    expect(at()).toBe('OP7')
  }
  /** OP5 → OP7(병 건너뛰기) → MN1 나중에 → (나누면) OP5a */
  async function toOP5a() {
    await toOP5()
    await tap('OP7-unknown')
    await tap('MN1-later')
    await waitFor(() => expect(at()).toBe('OP5a'))
  }
  it('UT-OP5-04 · IT-V4-061N: OP5a 가입 없이 혼자 쓸게요 → 나누기 동의 거절로 저장 → O10(가족 초대 없음)', async () => {
    await toOP5()
    await tap('OP7-unknown')
    await tap('MN1-later')
    // 명세 v4.21: OP5 삭제 — '혼자만'은 OP5a의 '가입 없이 혼자 쓸게요'
    await waitFor(() => expect(at()).toBe('OP5a'))
    await tap('OP5a-alone')
    await waitFor(() => expect(at()).toBe('O10'))
  })
  it('UT-O10-08: 준비 완료에서 화면 색을 고름 → 바로 바뀌고 단계는 그대로(명세 v4.142)', async () => {
    await toOP5a()
    await tap('OP5a-alone')
    await waitFor(() => expect(at()).toBe('O10'))
    const on = (v: string) => screen.getByTestId(`O10-pal-${v}`).getAttribute('aria-checked')
    expect(on('apricot')).toBe('true')
    await tap('O10-pal-ocean')
    expect(on('ocean')).toBe('true')
    expect(document.documentElement.dataset.pal).toBe('ocean')
    expect(at()).toBe('O10')
    await tap('O10-pal-apricot')
  })
  it('UT-OP5a-02: 아무것도 체크 안 함 → 동의 버튼 비활성', async () => {
    await toOP5a()
    expect(off('OP5a-next')).toBe(true)
  })
  it('UT-OP5a-03 · UT-OP5a-04 · UT-OP5a-05: 동의 한 줄(⓪ · ① · ②를 자세히에서 모두 읽음) → 체크, 버튼 활성', async () => {
    await toOP5a()
    await tap('OP5a-agree-more')
    for (const v of [/가입한 사람을 알아보고/, /약을 제때 챙기고/, /기록 보관 서버는 일본에/])
      expect(screen.getByText(v)).toBeTruthy()
    await tap('OP5a-agree')
    expect(screen.getByTestId('OP5a-agree').getAttribute('aria-pressed')).toBe('true')
    expect(off('OP5a-next')).toBe(false)
  })
  it('UT-OP5a-09: 동의하고 Google로 가입하기 → 사람·동의 저장 → OP11', async () => {
    const ctx = makeCtx()
    renderWith(<Onboarding onDone={vi.fn()} />, ctx)
    await tap('O00-next')
    await tap('O01-next')
    await tap('O02-next')
    await tap('O03-patient')
    await tap('O03-next')
    await tap('OP1s-chip-첫째')
    await tap('OP1s-next')
    await type('OP2-year', String(THIS_YEAR - 40))
    await tap('OP2-chip-female') // 성별 필수(12/19)
    await tap('OP2-next')
    await tap('OP7-unknown')
    await tap('MN1-later')
    await waitFor(() => expect(at()).toBe('OP5a'))
    await tap('OP5a-agree')
    await tap('OP5a-next')
    await waitFor(() => expect(at()).toBe('OP11'))
    expect((await ctx.store.select('person', {})).length).toBe(1)
  })
})

describe('초대 코드 연결(OGC)', () => {
  const invitesOf = (accept: Invites['accept'], preview = KID_PREVIEW): Invites => ({
    ...offlineInvites,
    accept,
    preview: async () => preview,
  })
  async function toOGC(accept: Invites['accept'], preview = KID_PREVIEW) {
    const onDone = vi.fn()
    renderWith(<Onboarding onDone={onDone} />, makeCtx(invitesOf(accept, preview)))
    await tap('O00-next')
    await tap('O01-next')
    await tap('O02-next')
    await tap('O03-guardian')
    await tap('O03-next')
    await tap('OG1-agree')
    await tap('OG1-next')
    expect(at()).toBe('OGC')
    return onDone
  }
  const ok = (role: string) => vi.fn(async () => ({ person_id: 'p1', role }))

  it('UT-OGC-03: 5자리 → 연결하기 비활성', async () => {
    await toOGC(ok('patient_phone'))
    await type('OGC-code', '12345')
    expect(off('OGC-next')).toBe(true)
  })
  it('UT-OGC-07: 연결하기를 누르면 연결하는 동안 비활성(중복 누름 막음)', async () => {
    let release: (v: { person_id: string; role: string }) => void = () => undefined
    const accept = vi.fn(() => new Promise<{ person_id: string; role: string }>((r) => (release = r)))
    await toOGC(accept)
    await type('OGC-code', '123456')
    await tap('OGC-next')
    expect(off('OGC-next')).toBe(true)
    expect(screen.getByTestId('OGC-next').textContent).toMatch(/연결하는 중/)
    await act(async () => release({ person_id: 'p1', role: 'patient_phone' }))
    expect(accept).toHaveBeenCalledTimes(1)
  })
  it('UT-OGC-08: 코드 → OGL(누가 불렀는지 · 내 이름) → 수락 → 보낸 쪽 확인을 기다림(명세 v4.54)', async () => {
    const accept = vi.fn(async () => ({ state: 'waiting' }) as const)
    await toOGC(accept, PREVIEW)
    await type('OGC-code', '123456')
    await tap('OGC-next')
    await waitFor(() => expect(at()).toBe('OGL'))
    expect(accept).not.toHaveBeenCalled()
    await type('OGL-name', '서연')
    await tap('OGL-accept')
    await waitFor(() => expect(at()).toBe('OGAw'))
    // 정의 v4.2 1.1: 보호자 길 코드는 보호자 초대만
    expect(accept).toHaveBeenCalledWith({ code: '123456', expect: 'guardian_phone', name: '서연' })
  })
  it('UT-OGC-09 · IT-V4-043E: 초대를 받았어요 › 코드 → 폰 연결 초대로 이어지고 인트로 끝(아이 화면 K1 · 가상 환자 방)', async () => {
    const accept = ok('patient_phone')
    const onDone = vi.fn()
    renderWith(<Onboarding onDone={onDone} />, makeCtx(invitesOf(accept)))
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-invited']) await tap(id)
    expect(at()).toBe('OGC')
    await type('OGC-code', '123456')
    await tap('OGC-next')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(accept).toHaveBeenCalledWith({ code: '123456' })
  })
  it('UT-OGC-10: 틀린 코드 → 오류 문구, 칸 유지', async () => {
    await toOGC(vi.fn(async () => Promise.reject(new InviteError(INVITE_ERRORS.FAM0003))))
    await type('OGC-code', '123456')
    await tap('OGC-next')
    expect(await screen.findByText(INVITE_ERRORS.FAM0003)).toBeTruthy()
    expect((screen.getByTestId('OGC-code') as HTMLInputElement).value).toBe('123456')
  })
  it('UT-OGC-11: 연결 안 됨(인터넷) → 오류 문구, 화면 그대로', async () => {
    await toOGC(vi.fn(async () => Promise.reject(new NeedNetwork('서버 없음'))))
    await type('OGC-code', '123456')
    await tap('OGC-next')
    await waitFor(() => expect(document.querySelector('.notice, .notice-box')).toBeTruthy())
    expect(at()).toBe('OGC')
  })
  it('UT-OGC-12: 6번째 틀림 → 잠김 문구(10분 뒤)', async () => {
    await toOGC(vi.fn(async () => Promise.reject(new InviteError(INVITE_ERRORS.FAM0005))))
    await type('OGC-code', '123456')
    await tap('OGC-next')
    expect(await screen.findByText(/10분 뒤에 다시/)).toBeTruthy()
  })
})
