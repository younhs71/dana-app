// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { MyInfo } from '../screens/Settings'
import { VisitHome, VisitSheet } from '../screens/Visit'
import { renderWith, OFF } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 3차(병 이름 X7d · 진료 목록 X2): 시험 제목에 시나리오 ID를 둔다 */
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
const open = async () => {
  const { ctx, me } = await selfCtx()
  renderWith(<MyInfo focus="cond" onBack={vi.fn()} />, ctx, me, me)
  await settle()
  return { ctx, me }
}
const add = () => screen.getByRole('button', { name: '병 이름 더하기' }) as HTMLButtonElement

describe('X7d 병 이름', () => {
  it('UT-X7d-01: 병이 없으면 안내', async () => {
    await open()
    expect(screen.getByText(/아직 적지 않았어요/)).toBeTruthy()
  })
  it('UT-X7d-02: 이름이 비면 "병 이름 더하기" 꺼짐', async () => {
    await open()
    expect(add().matches(OFF)).toBe(true)
  })
  it('UT-X7d-03: 진단 해 1899면 더하기 꺼짐', async () => {
    await open()
    await type(screen.getByLabelText('병 이름'), '[병 이름 1]')
    await type(screen.getByLabelText('처음 진단받은 해'), '1899')
    expect(add().matches(OFF)).toBe(true)
  })
  it('UT-X7d-04: 진단 해를 비우면 켜지고 "진단받은 해 모름"으로 적힘', async () => {
    await open()
    await type(screen.getByLabelText('병 이름'), '[병 이름 1]')
    expect(add().disabled).toBe(false)
    await click(add())
    expect(await screen.findByText('진단받은 해 모름')).toBeTruthy()
  })
  it('UT-X7d-05: 병을 더하고 빼면 진료 한 장 맨 위에 반영', async () => {
    const { ctx, me } = await open()
    await type(screen.getByLabelText('병 이름'), '[병 이름 1]')
    await type(screen.getByLabelText('처음 진단받은 해'), '2020')
    await click(add())
    await screen.findByText('[병 이름 1]')
    const visit = newId()
    await ctx.store.write('visit', { id: visit, person_id: me, starts_at: `${addDays(todayIso(), 3)}T10:00:00+09:00` })
    const first = renderWith(<VisitSheet visitId={visit} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(first.container.textContent).toContain('[병 이름 1](2020년 진단)')
    cleanup()
    renderWith(<MyInfo focus="cond" onBack={vi.fn()} />, ctx, me, me)
    await settle()
    await click(screen.getByRole('button', { name: '빼기' }))
    await waitFor(() => expect(screen.queryByText('[병 이름 1]')).toBeNull())
    const again = renderWith(<VisitSheet visitId={visit} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    expect(again.container.textContent).not.toContain('[병 이름 1]')
  })
})

describe('X2 진료', () => {
  const home = () => <VisitHome onBack={vi.fn()} edit={vi.fn()} sheet={vi.fn()} />
  it('UT-X2-02: 진료가 없으면 빈 상태', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(home(), ctx, me, me)
    await settle()
    expect(screen.getByText('다음 진료가 아직 없어요')).toBeTruthy()
  })
  it('UT-X2-03: 보호자가 아이 진료를 열면 제목이 "진료 · 하늘"', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    renderWith(home(), ctx, me, kid)
    await settle()
    expect(screen.getByText('진료 · 하늘')).toBeTruthy()
  })
  it('UT-X2-04: 지난 진료 메모는 앞 24자 미리보기, 없으면 "의사가 말한 것 적기"', async () => {
    const { ctx, me } = await selfCtx()
    const long = '가나다라마바사아자차카타파하'.repeat(3)
    await ctx.store.write('visit', {
      id: newId(),
      person_id: me,
      starts_at: `${addDays(todayIso(), -5)}T10:00:00+09:00`,
      memo: long,
    })
    const a = renderWith(home(), ctx, me, me)
    await settle()
    expect(screen.getByText(long.slice(0, 24))).toBeTruthy()
    a.unmount()
    const { ctx: c2, me: m2 } = await selfCtx()
    await c2.store.write('visit', {
      id: newId(),
      person_id: m2,
      starts_at: `${addDays(todayIso(), -5)}T10:00:00+09:00`,
    })
    renderWith(home(), c2, m2, m2)
    await settle()
    expect(screen.getByText('의사가 말한 것 적기')).toBeTruthy()
  })
})
