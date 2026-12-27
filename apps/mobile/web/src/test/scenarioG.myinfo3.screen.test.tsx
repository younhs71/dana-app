// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { nowDate } from '../app/clock'
import { memoryPeople } from '../data/people'
import { MyInfo } from '../screens/Settings'
import { renderWith, OFF } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 3차(내 정보 X7): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const type = async (el: HTMLElement, value: string) => {
  await act(async () => {
    fireEvent.change(el, { target: { value } })
  })
}
const open = async (birth = 1985) => {
  const { ctx, me } = await selfCtx(birth, '하늘이')
  renderWith(<MyInfo onBack={vi.fn()} />, ctx, me, me)
  await settle()
  // 사람 줄이 다 올라온 뒤에 고친다(늦게 올라오면 칸을 되돌려 놓음)
  await waitFor(() => expect((screen.getByLabelText('부르는 이름') as HTMLInputElement).value).toBe('하늘이'))
  return { ctx, me }
}

describe('X7 내 정보', () => {
  it('UT-X7-02: 이름을 지우면 "고친 대로 저장"이 꺼짐', async () => {
    await open()
    await type(screen.getByLabelText('부르는 이름'), '')
    await waitFor(() => expect((screen.getByText('고친 대로 저장') as HTMLButtonElement).matches(OFF)).toBe(true))
  })
  it('UT-X7-03: 이름 고침 → 저장 → "고쳤어요", 사람 표에도 바뀜', async () => {
    const { ctx, me } = await open()
    await type(screen.getByLabelText('부르는 이름'), '하늘2')
    await click(screen.getByText('고친 대로 저장'))
    await waitFor(() => expect(screen.getByText('고쳤어요')).toBeTruthy())
    expect((await ctx.store.select('person', { id: me }))[0].display_name).toBe('하늘2')
  })
  it('UT-X7-04: 태어난 해를 누르면 연도 고르기 창 → ±1·10년 · 정하기 → "yyyy년 · n세"(명세 v4.24)', async () => {
    await open(1985)
    const y = nowDate().getFullYear()
    expect(screen.getByText(`1985년 · ${y - 1985}세`)).toBeTruthy()
    await click(screen.getByTestId('X7-year'))
    await click(screen.getByTestId('TPY-step--1'))
    await click(screen.getByTestId('TPY-step-10'))
    await click(screen.getByTestId('TPY-ok'))
    expect(screen.getByText(`1994년 · ${y - 1994}세`)).toBeTruthy()
    await click(screen.getByTestId('X7-year'))
    await click(screen.getByTestId('TPY-close'))
    expect(screen.queryByTestId('TPY-wheel')).toBeNull()
    expect(screen.getByText(`1994년 · ${y - 1994}세`)).toBeTruthy()
  })
  it('UT-X7-05: 태어난 해가 없으면 "태어난 해 고르기"', async () => {
    const { ctx, me } = await selfCtx(1985)
    await ctx.store.write('person', { id: me, birth_year: null })
    renderWith(<MyInfo onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByText('태어난 해 고르기')).toBeTruthy()
  })
  it('UT-X7-06: 전화번호에 글자를 넣으면 숫자·-만 들어감', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    renderWith(<MyInfo onBack={vi.fn()} />, ctx, me, kid)
    await settle()
    const tel = screen.getByLabelText('이 사람 전화번호') as HTMLInputElement
    await type(tel, 'abc010-1234-5678가')
    expect(tel.value).toMatch(/^[0-9-]*$/)
    expect(tel.value.replace(/-/g, '')).toBe('01012345678')
  })
  it('UT-X7-08: 보호자가 아이 정보를 열면 제목이 "하늘 정보"', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    renderWith(<MyInfo onBack={vi.fn()} />, ctx, me, kid)
    await settle()
    expect(screen.getByText('하늘 정보')).toBeTruthy()
  })
})
