// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { Home } from '../screens/Home'
import { makeCtx, renderWith } from './render'

/** 2차 G6 홈 첫 카드(다나_2차기준_G6G8G7 1장) */
/** 설계 v4.1 R-01: 본인 기록 시험은 환자 폰(혼자)에서 — 보호자 폰에는 보호자 본인 자리가 없다 */
async function solo() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me }
}

async function family() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const kid = await people.createOther({
    display_name: '하늘',
    birth_year: 2016,
    relation: 'child',
    phone_kind: 'child',
  })
  return { ctx, me, kid }
}
async function med(ctx: ReturnType<typeof makeCtx>, person: string, at: string) {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: person, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: person,
    bundle_id: b,
    slot: null,
    fixed_time: at,
    starts_date: todayIso(),
    ends_date: null,
  })
}
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const home = () => <Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={vi.fn()} />

describe('G6 홈', () => {
  // 23:59 약이 '1시간 넘게 남음'이 되게 낮 시각으로 고정(CI가 밤 11시대에 돌면 실패하던 시계 의존)
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 7, 9, 30))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  it('보호자 홈: 첫 카드 하나(다음 약) · 오늘 아픈 곳 · 오늘 약(빠른 칸 없음), 약 물음 카드는 홈에 없음', async () => {
    const { ctx, me, kid } = await family()
    await med(ctx, kid, '23:59')
    renderWith(home(), ctx, me, kid)
    await settle()
    expect(screen.getAllByTestId('H1-first')).toHaveLength(1)
    expect(screen.getByTestId('H1-first').textContent).toMatch(/^하늘 · 다음 약 · .*23:59.*오늘 약 0\/1$/)
    expect(screen.queryByTestId('H1-took')).toBeNull() // 답은 본인 폰 · 대화방에서
    expect(screen.getByTestId('H1-pain').textContent).toContain('오늘 아픈 곳 0번')
    expect(document.querySelectorAll('.quick4 .q4')).toHaveLength(0) // B6: 빠른 버튼 4개 삭제
    expect(screen.queryByTestId('H1-q-phone')).toBeNull()
    expect(screen.getByTestId('H1-today').textContent).toContain('하늘 방 ›')
    expect(screen.queryByLabelText(/물음$/)).toBeNull()
    expect(screen.getByTestId('H1-cheer')).toBeTruthy()
  })
  it('본인 홈: 다음 약 시각 크게, 1시간 넘게 남으면 버튼 없이 안내', async () => {
    const { ctx, me } = await solo()
    await med(ctx, me, '23:59')
    renderWith(home(), ctx, me)
    await settle()
    const card = screen.getByTestId('H1-first')
    expect(card.textContent).toContain('23:59')
    expect(screen.queryByTestId('H1-took')).toBeNull()
    expect(screen.queryByTestId('H1-q-add')).toBeNull()
  })
})
