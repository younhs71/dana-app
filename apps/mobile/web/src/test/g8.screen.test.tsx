// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { ChatRoom } from '../screens/ChatRoom'
import { makeCtx, renderWith } from './render'

/** 2차 G8 대화방 답 고정(다나_2차기준_G6G8G7 2장) */
async function setup() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음', status: 'active' })
  // 00:00 — 오늘 언제 열어도 이미 지난 물음(답할 수 있음)
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: me,
    bundle_id: b,
    slot: null,
    fixed_time: '00:00',
    starts_date: todayIso(),
    ends_date: null,
  })
  return { ctx, me }
}
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

describe('G8 대화방', () => {
  it('답은 아래 고정 답 줄에서, 카드에는 약 이름·시각만 · 답하면 원래 아래 줄', async () => {
    const { ctx, me } = await setup()
    renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, me)
    await settle()
    const bar = screen.getByTestId('C1-answer-bar')
    expect(bar.textContent).toContain("'먹었어요?'에 답하기")
    expect(
      within(bar.querySelector('.ab-btns') as HTMLElement)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['먹었어요', '안 먹어요', '조금 있다가'])
    expect(within(screen.getByTestId('C1-ask')).queryByRole('button')).toBeNull()
    expect(screen.queryByLabelText('여남이에게 적기')).toBeNull()
    // D-074: 답 줄이 있어도 원래 버튼 줄(＋ 등)은 그대로
    expect(within(bar).getByLabelText('더 하기')).toBeTruthy()
    expect(screen.getByTestId('C1-sum').textContent).toContain('답 안 한 물음 1')
    fireEvent.click(within(bar).getByText('먹었어요'))
    await settle()
    expect(screen.queryByTestId('C1-answer-bar')).toBeNull()
    expect(screen.getByLabelText('여남이에게 적기')).toBeTruthy()
    expect(screen.getByTestId('C2-answer')).toBeTruthy()
  })
})
