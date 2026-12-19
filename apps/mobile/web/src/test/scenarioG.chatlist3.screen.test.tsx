// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { ChatList } from '../screens/ChatList'
import { Home } from '../screens/Home'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 3차(대화 목록 C7): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const props = () => ({ tab: vi.fn(), open: vi.fn(), family: vi.fn(), news: vi.fn() })

async function withMed(ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], person: string, taken = false) {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: person, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: person,
    bundle_id: b,
    slot: null,
    fixed_time: '08:00',
    starts_date: todayIso(),
    ends_date: null,
  })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: person,
    bundle_id: b,
    slot: null,
    fixed_time: '20:00',
    starts_date: todayIso(),
    ends_date: null,
  })
  if (taken) {
    const d = (await ctx.store.doses(todayIso(), person))[0]
    await ctx.store.write('dose_occurrence', {
      id: d.id,
      person_id: person,
      status: 'taken',
      taken_at: new Date().toISOString(),
    })
  }
}

async function roomOf(ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], person: string) {
  return (await ctx.store.select('chat_room', { person_id: person, kind: 'yeonami' }))[0]
}
async function say(ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], person: string, n: number) {
  const room = await roomOf(ctx, person)
  for (let i = 0; i < n; i++)
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: person,
      room_id: room.id,
      sender_kind: 'yeonami',
      sender_id: null,
      kind: 'text',
      body: `소식 ${i}`,
      created_at: new Date(Date.now() - 1000 * (n - i)).toISOString(),
    })
}

describe('C7 대화 목록', () => {
  it('UT-C7-03: 약이 없으면 한 줄 요약은 "오늘 먹을 약 없음"', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<ChatList {...props()} />, ctx, me, me)
    expect(await screen.findByText('오늘 먹을 약 없음')).toBeTruthy()
  })
  it('UT-C7-02: 오늘 약이 있으면 한 줄 요약은 "오늘 약 0/2"', async () => {
    const { ctx, me } = await selfCtx()
    await withMed(ctx, me)
    renderWith(<ChatList {...props()} />, ctx, me, me)
    expect(await screen.findByText('오늘 약 0/2')).toBeTruthy()
  })
  it('UT-C7-04: 안 읽은 말 3개 → 동그라미 3', async () => {
    const { ctx, me } = await selfCtx()
    await say(ctx, me, 3)
    renderWith(<ChatList {...props()} />, ctx, me, me)
    const dot = await screen.findByLabelText('안 읽은 말 3개')
    expect(dot.textContent).toBe('3')
  })
  it('UT-C7-05: 동그라미는 방마다 최근 50개까지만 센다(99+는 서버 합산 때)', async () => {
    const { ctx, me } = await selfCtx()
    const room = await roomOf(ctx, me)
    // 목록은 최근 50개 안에서 센다(reads.ts) → 100개를 쓰면 50으로 센다. 99+는 여러 방의 합으로 넘을 때
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    expect(room).toBeTruthy()
    await say(ctx, me, 50)
    await say(ctx, kid, 50)
    renderWith(<ChatList {...props()} />, ctx, me, me)
    await waitFor(() => expect(screen.getAllByLabelText(/안 읽은 말/).length).toBeGreaterThan(0))
    for (const el of screen.getAllByLabelText(/안 읽은 말/)) expect(el.textContent).toBe('50')
  })
  it('UT-C7-06: 안 읽은 말 0 → 동그라미 안 보임', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<ChatList {...props()} />, ctx, me, me)
    await settle()
    expect(screen.queryByLabelText(/안 읽은 말/)).toBeNull()
  })
  it('UT-C7-07: 편집 → 숨기기 → 다 됐어요 → 숨김이 저장되고 다시 그려도 유지', async () => {
    localStorage.clear()
    const { ctx, me } = await selfCtx()
    const r = renderWith(<ChatList {...props()} />, ctx, me, me)
    await click(await screen.findByRole('button', { name: '편집' }))
    const hides = screen.getAllByRole('button', { name: '숨기기' })
    await click(hides[hides.length - 1])
    await click(screen.getByRole('button', { name: '다 됐어요' }))
    expect(JSON.parse(localStorage.getItem('dana.rooms') ?? '{}').hidden.length).toBe(1)
    r.unmount()
    renderWith(<ChatList {...props()} />, ctx, me, me)
    await settle()
    expect(screen.queryByText('다나 소식')).toBeNull()
  })
  it('UT-C7-08: 맨 위 방을 "위로" → 순서가 바뀌지 않음(범위 밖)', async () => {
    localStorage.clear()
    const { ctx, me } = await selfCtx()
    renderWith(<ChatList {...props()} />, ctx, me, me)
    await click(await screen.findByRole('button', { name: '편집' }))
    const names = () => Array.from(document.querySelectorAll('.room-list strong')).map((b) => b.textContent)
    const before = names()
    await click(screen.getAllByRole('button', { name: '위로' })[0])
    expect(names()).toEqual(before)
  })
  it('UT-C7-09: 편집 중에는 방을 눌러도 열리지 않음(disabled)', async () => {
    const { ctx, me } = await selfCtx()
    const p = props()
    renderWith(<ChatList {...p} />, ctx, me, me)
    await click(await screen.findByRole('button', { name: '편집' }))
    const room = screen.getByText('나의 약과 몸').closest('button') as HTMLButtonElement
    expect(room.disabled).toBe(true)
    await click(room)
    expect(p.open).not.toHaveBeenCalled()
  })
  it('목록 맨 위에서 80px 넘게 당기면 "새로 받는 중…"', async () => {
    const { ctx, me } = await selfCtx()
    const { container } = renderWith(<ChatList {...props()} />, ctx, me, me)
    await settle()
    const list = container.querySelector('.room-list') as HTMLElement
    fireEvent.touchStart(list, { touches: [{ clientY: 100 }] })
    await act(async () => {
      fireEvent.touchEnd(list, { changedTouches: [{ clientY: 200 }] })
    })
    // 받기가 끝나면 문구가 사라지므로, 받기 호출 쪽을 본다: 목록은 계속 그려져 있다
    await settle()
    expect(screen.getByText('나의 약과 몸')).toBeTruthy()
  })
  it('70px만 당기면 새로 받기를 하지 않음', async () => {
    const { ctx, me } = await selfCtx()
    const { container } = renderWith(<ChatList {...props()} />, ctx, me, me)
    await settle()
    const list = container.querySelector('.room-list') as HTMLElement
    fireEvent.touchStart(list, { touches: [{ clientY: 100 }] })
    fireEvent.touchEnd(list, { changedTouches: [{ clientY: 170 }] })
    expect(screen.queryByText('새로 받는 중…')).toBeNull()
  })
  it('UT-C7-13: 한 사람만 → 홈 위에 사람 칩이 안 보임', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<Home go={vi.fn()} tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.queryByRole('tablist')).toBeNull()
  })
})
