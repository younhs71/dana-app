// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { ChatRoom } from '../screens/ChatRoom'
import { DayRecords } from '../screens/Body'
import { FamilyList } from '../screens/Settings'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 v4.12 문구 정리(희성님 12/20 '추천대로'): 시나리오를 앱 문구에 맞춘 뒤 잇는다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const room = (go = vi.fn()) => <ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={go} />

describe('C1 대화방 제목', () => {
  it('UT-C1-01: 본인 방 제목은 "하늘이 방", 위 띠(다음·오늘)와 오늘 날짜 줄, 아래 ＋', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(room(), ctx, me, me)
    await settle()
    expect(screen.getAllByText('하늘이 방').length).toBeGreaterThan(0)
    expect(screen.getByTestId('C1-sum')).toBeTruthy()
    expect(document.querySelector('.day-line')?.textContent).toMatch(/^오늘 /)
    expect(screen.getByTestId('C1-plus')).toBeTruthy()
  })
  it('UT-C1-02: 보호자가 아이 방을 열면 제목 "하늘 · 나 방", 대신 적기·응원 보내기 버튼', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    renderWith(room(), ctx, me, kid)
    await settle()
    expect(screen.getByText('하늘 · 나 방')).toBeTruthy()
    expect(screen.getByTestId('C1-record').textContent).toBe('대신 적기')
    expect(screen.getByTestId('C1-cheer').textContent).toBe('응원 보내기')
  })
})

describe('F4 응원 보내기 시트(D-758-05)', () => {
  it('UT-F4-01: 보호자 방에서 응원 보내기 → 전체 화면이 아니라 대화방 위 아래 시트, 취소하면 닫힘', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'none',
    })
    const go = vi.fn()
    renderWith(room(go), ctx, me, kid)
    await settle()
    await click(screen.getByTestId('C1-cheer'))
    expect(go).not.toHaveBeenCalled()
    expect(screen.getByTestId('screen-F4')).toBeTruthy()
    expect(screen.getByText('하늘에게 응원')).toBeTruthy()
    expect(screen.getByText('응원 문구 고치기 ›')).toBeTruthy()
    expect(screen.getByLabelText('직접 쓰기')).toBeTruthy()
    // 방 위에 떠 있다(방 머리 제목이 그대로)
    expect(screen.getByTestId('C1-record')).toBeTruthy()
    await click(screen.getByText('취소'))
    expect(screen.queryByTestId('screen-F4')).toBeNull()
  })
})

describe('R2 문구', () => {
  it('UT-R2-03: 지난 진료가 없으면 "지난 진료 뒤"가 보이지 않음(명세 v4.35)', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<DayRecords onBack={vi.fn()} initial="pain" />, ctx, me, me)
    await settle(60)
    expect(screen.getByRole('button', { name: '주별' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '지난 진료 뒤' })).toBeNull()
  })
  it('UT-R2-06: 날짜 나눔 띠 "아픈 날 n일 · 없었어요 n일 · 안 적은 날 m일"', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('no_symptom_day', { id: newId(), person_id: me, local_date: addDays(todayIso(), -2) })
    renderWith(<DayRecords onBack={vi.fn()} initial="pain" />, ctx, me, me)
    await settle(60)
    // 주별 = 앞 3주 + 이번 주 오늘까지
    const days = 22 + new Date(`${todayIso()}T00:00`).getDay()
    expect(screen.getByTestId('HX-band').textContent).toContain(`없었어요 1일`)
    expect(screen.getByTestId('HX-band').textContent).toContain(`안 적은 날 ${days - 1}일`)
  })
})

describe('X3 빼기 제목', () => {
  it('UT-X3-11: 이름 받침에 맞춰 "하늘을 뺄까요?"', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    const g = newId()
    await ctx.store.write('person', {
      id: g,
      display_name: '하늘',
      birth_year: 1960,
      relation: 'parent',
      phone_kind: 'own',
    })
    await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: g, permission: 'view' })
    renderWith(<FamilyList onBack={vi.fn()} invite={vi.fn()} />, ctx, me, kid)
    await settle()
    const row = screen.getAllByText(/^하늘$/)[0].closest('.place-row') as HTMLElement
    await click(Array.from(row.querySelectorAll('button')).find((b) => b.textContent === '빼기') as HTMLElement)
    await waitFor(() => expect(screen.getByText('하늘을 뺄까요?')).toBeTruthy())
  })
})
