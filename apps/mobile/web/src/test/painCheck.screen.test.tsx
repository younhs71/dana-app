// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { ChatRoom } from '../screens/ChatRoom'
import { makeCtx, renderWith, type Ctx } from './render'

/** 아픈 곳 기록 30분쯤 뒤 '지금은 괜찮아요?'(희성님 12/26 17:22) */
async function solo() {
  const ctx = makeCtx()
  const me = await memoryPeople(ctx.store, ctx.me).createMe({
    display_name: '하늘이',
    birth_year: 1980,
    relation: 'self',
    phone_kind: 'own',
  })
  ctx.me.id = me
  return { ctx, me }
}
async function record(ctx: Ctx, me: string, ago: number, more: Record<string, unknown> = {}) {
  const id = newId()
  const at = new Date(Date.now() - ago * 60_000).toISOString()
  await ctx.store.write('symptom_record', {
    id,
    person_id: me,
    place_name: '시험곳',
    severity: 3,
    started_at: at,
    created_at: at,
    duration_min: 5,
    local_date: todayIso(),
    entered_by: me,
    entered_via: 'self',
    ...more,
  })
  return id
}
const room = (ctx: Ctx, me: string) => renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, me)
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })))
const rec = async (ctx: Ctx, id: string) => (await ctx.store.select('symptom_record', { id }))[0]

describe("'지금은 괜찮아요?'", () => {
  // 오늘 기록만 묻는다: 자정 직후에 돌면 '40분 전'이 어제가 되어 낮 시각으로 고정
  const noon = () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 26, 14, 0))
  }
  afterEach(() => vi.useRealTimers())

  it('UT-C2-PAIN-01N: 30분 뒤 묻고, 이제 괜찮아요면 지속 시간을 채운다', async () => {
    noon()
    const { ctx, me } = await solo()
    const id = await record(ctx, me, 40)
    room(ctx, me)
    await screen.findByText('지금은 괜찮아요?')
    expect(screen.queryByText('적어 뒀어요')).toBeNull()
    await press('이제 괜찮아요')
    await screen.findByTestId('pain-answer')
    expect((await rec(ctx, id)).duration_min).toBe(40)
    expect(screen.queryByRole('button', { name: '아직 아파요' })).toBeNull()
  })

  it('UT-C2-PAIN-02E: 아직 아파요면 그대로 두고 다시 묻지 않는다', async () => {
    noon()
    const { ctx, me } = await solo()
    const id = await record(ctx, me, 40)
    room(ctx, me)
    await screen.findByText('지금은 괜찮아요?')
    await press('아직 아파요')
    await waitFor(() => expect(screen.getByTestId('pain-answer').textContent).toBe('아직 아파요'))
    expect((await rec(ctx, id)).duration_min).toBe(5)
  })

  it('UT-C2-PAIN-03E: 30분 전 · 길이를 직접 고른 기록 · 중요 증상은 묻지 않고, 여러 개면 최근 하나만', async () => {
    noon()
    const { ctx, me } = await solo()
    await record(ctx, me, 10)
    await record(ctx, me, 60, { duration_min: 60 })
    await record(ctx, me, 70, { duration_min: null, timer_started_at: new Date().toISOString() })
    const first = room(ctx, me)
    await screen.findAllByTestId('C2-symptom-line')
    expect(screen.queryByText('지금은 괜찮아요?')).toBeNull()
    first.unmount()
    await record(ctx, me, 45)
    await record(ctx, me, 80)
    room(ctx, me)
    await waitFor(() => expect(screen.getAllByText('지금은 괜찮아요?')).toHaveLength(1))
  })

  it("UT-C2-PAIN-04E: '몸 상태 묻기'를 끄면 묻지 않는다", async () => {
    noon()
    const { ctx, me } = await solo()
    await record(ctx, me, 40)
    await ctx.store.write('person_setting', { id: me, person_id: me, body_ask: false })
    room(ctx, me)
    await screen.findByTestId('C2-symptom-line')
    expect(screen.queryByText('지금은 괜찮아요?')).toBeNull()
  })
})
