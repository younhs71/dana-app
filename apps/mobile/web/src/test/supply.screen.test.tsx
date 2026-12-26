// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { ChatRoom } from '../screens/ChatRoom'
import { Home } from '../screens/Home'
import { MyMeds } from '../screens/MyMeds'
import { makeCtx, renderWith } from './render'

/** 갭분석 A1-6: 3일분 약 + 다음 주 진료면 H2·M6·C11에 '약 3일치 남음 · 다음 진료 D-7' */
async function withSupply() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const today = todayIso()
  const bundle = newId()
  await ctx.store.write('med_bundle', {
    id: bundle,
    person_id: me,
    kind: 'bundle',
    name: '12/6 소아과',
    status: 'active',
  })
  await ctx.store.write('medication', {
    id: newId(),
    person_id: me,
    bundle_id: bundle,
    name: '약A',
    source: 'manual',
    prescribed_date: today,
    days_supply: 3,
    ends_date: addDays(today, 2),
  })
  await ctx.store.write('visit', { id: newId(), person_id: me, starts_at: `${addDays(today, 7)}T10:00:00+09:00` })
  return { ctx, me }
}
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 40))
  })

describe('남은 약 · 다음 진료(A1-6)', () => {
  it('H2 홈', async () => {
    const { ctx, me } = await withSupply()
    renderWith(<Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={vi.fn()} />, ctx, me)
    await settle()
    expect(document.body.textContent).toMatch(/3일치/)
    expect(document.body.textContent).toMatch(/D-7/)
  })

  it('M6 내 약', async () => {
    const { ctx, me } = await withSupply()
    renderWith(<MyMeds tab={vi.fn()} addMed={vi.fn()} open={vi.fn()} editTime={vi.fn()} prn={vi.fn()} />, ctx, me)
    await settle()
    expect(screen.getByRole('status').textContent).toMatch(
      /약A 3일치 남았어요 · \d+\/\d+쯤 떨어져요 · 미리 받아 두세요/,
    )
  })

  it('C11 대화방', async () => {
    const { ctx, me } = await withSupply()
    renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, me)
    await settle()
    // B4 C11: 머리 요약 대신 대화 속 '지금 챙길 것' 카드(약 3일치 · 내일 진료)
    expect(screen.getByText('약이 3일치 남았어요')).toBeTruthy()
  })
})
