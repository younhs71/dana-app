// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newId } from '../data/store'
import { ChatRoom } from '../screens/ChatRoom'
import type { Ctx } from './render'
import { renderWith } from './render'
import { selfCtx } from './scenarioKit'

/** R-1228-06(명세 v4.123 · B4 v4.120 C2t): 대화방 응원 말풍선의 '고마움 보내기'. 이름은 지어낸 것 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const roomOf = async (ctx: Ctx, me: string) =>
  String((await ctx.store.select('chat_room', { person_id: me, kind: 'family' }))[0].id)
const say = async (ctx: Ctx, me: string, sender: string, body: string, min: number) =>
  ctx.store.write('chat_message', {
    id: newId(),
    person_id: me,
    room_id: await roomOf(ctx, me),
    sender_kind: sender === me ? 'person' : 'guardian',
    sender_id: sender,
    kind: 'cheer',
    body,
    created_at: new Date(Date.now() - (60 - min) * 60_000).toISOString(),
  })
const link = (ctx: Ctx, me: string) =>
  ctx.store.write('care_link', { id: newId(), person_id: me, guardian_id: 'mom', guardian_name: '엄마' })
const show = async (ctx: Ctx, me: string, viewer = me) => {
  renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, viewer, me)
  await settle()
}
afterEach(cleanup)

describe('C2t 응원에 고마움 보내기', () => {
  it('UT-C2t-01: 가족의 마지막 응원에만 버튼, 보내면 말풍선이 남고 버튼은 사라짐', async () => {
    const { ctx, me } = await selfCtx()
    await link(ctx, me)
    await say(ctx, me, 'mom', '잘했어!', 0)
    await say(ctx, me, 'mom', '오늘도 힘내!', 5)
    await show(ctx, me)
    const btn = screen.getAllByTestId('C1-thanks')
    expect(btn).toHaveLength(1)
    expect(within(btn[0].closest('.bubble') as HTMLElement).getByText('오늘도 힘내!')).toBeTruthy()
    fireEvent.click(btn[0])
    await settle()
    expect(screen.getByText('엄마에게 보내기')).toBeTruthy()
    fireEvent.click(screen.getByTestId('F4t-thanks-0'))
    fireEvent.click(screen.getByRole('button', { name: '보내기' }))
    await settle()
    expect(screen.queryByTestId('C1-thanks')).toBeNull()
    const mine = (await ctx.store.select('chat_message', { person_id: me, kind: 'cheer' })).filter(
      (m) => m.sender_id === me,
    )
    expect(mine).toHaveLength(1)
  })
  it('UT-C2t-02: 연결된 가족이 없거나 보호자 폰이면 버튼이 없음', async () => {
    const { ctx, me } = await selfCtx()
    await say(ctx, me, 'mom', '오늘도 힘내!', 5)
    await show(ctx, me)
    expect(screen.getByText('오늘도 힘내!')).toBeTruthy()
    expect(screen.queryByTestId('C1-thanks')).toBeNull()
    cleanup()
    await link(ctx, me)
    await show(ctx, me, 'mom')
    expect(screen.queryByTestId('C1-thanks')).toBeNull()
  })
})
