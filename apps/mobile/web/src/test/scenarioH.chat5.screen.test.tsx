// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { todayIso } from '../data/store'
import { renderWith, OFF } from './render'
import { selfCtx, settle } from './scenarioKit'
import { click, room } from './scenarioH.kit'
import { fireEvent } from '@testing-library/react'

/** 시나리오 연결 4차(대화방 메모 C6 · ＋ 기능 판 C5): 시험 제목에 시나리오 ID를 둔다 */
const memos = async (ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], me: string) =>
  (await ctx.store.select('chat_message', { person_id: me, kind: 'memo' })).filter((m) => !m.deleted_at)
const type = async (el: HTMLElement, value: string) => {
  fireEvent.change(el, { target: { value } })
}
const openPlus = async (item?: string) => {
  await click(await screen.findByTestId('C1-plus'))
  if (item) await click(await screen.findByText(item))
}

describe('C6 메시지 적기', () => {
  it('UT-C6-01: 적기 칸이 비면 보내기 버튼이 없고(눌러도 보낼 수 없음) 메모가 안 쌓임', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(room(), ctx, me, me)
    await settle()
    const input = await screen.findByLabelText('메시지 적기')
    expect(screen.queryByRole('button', { name: '보내기' })).toBeNull()
    await type(input, '   ')
    expect(screen.queryByRole('button', { name: '보내기' })).toBeNull()
    expect(await memos(ctx, me)).toHaveLength(0)
  })
  it('UT-C6-02: "오늘 졸려" 보내기 → 내 말 줄(시각), 여남이 답 없음', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(room(), ctx, me, me)
    await settle()
    await type(await screen.findByLabelText('메시지 적기'), '오늘 졸려')
    await click(await screen.findByRole('button', { name: '보내기' }))
    expect(await screen.findByText('오늘 졸려')).toBeTruthy()
    expect(document.querySelector('.msg-row.me')!.textContent).toMatch(/^오늘 졸려.*\d{1,2}:\d{2}$/)
    expect(document.body.textContent).not.toContain('메모 ·')
    const rows = await memos(ctx, me)
    expect(rows).toHaveLength(1)
    expect(rows[0].body).toBe('오늘 졸려')
    // 여남이는 메모에 답하지 않는다: 여남이가 보낸 새 말이 없다
    const said = (await ctx.store.select('chat_message', { person_id: me })).filter(
      (m) => m.sender_kind === 'yeonami' && m.body && String(m.body).includes('졸려'),
    )
    expect(said).toHaveLength(0)
  })
  it('UT-C6-03 · UT-C6-04: 메모 시트는 빈칸이면 남기기가 꺼져 있고 "지난 기록에서 다시 볼 수 있어요" 안내가 보임', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(room(), ctx, me, me)
    await settle()
    await openPlus('메시지 적기')
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('지난 기록에서 다시 볼 수 있어요')).toBeTruthy()
    const save = within(sheet).getByRole('button', { name: '남기기' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    await type(within(sheet).getByLabelText('메시지'), '진료 때 물어볼 것')
    expect((within(sheet).getByRole('button', { name: '남기기' }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('C5 ＋ 기능 판 · 물 · 잠 · 몸 상태', () => {
  const healthRows = async (ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], me: string, kind: string) =>
    (await ctx.store.select('health_log', { person_id: me, local_date: todayIso(), kind })).filter((r) => !r.deleted_at)
  it('UT-C5-02 · UT-C5-03: 물 2잔 → 오늘 물 2잔, 다시 1잔 → 3잔(더함)', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(room(), ctx, me, me)
    await settle()
    await openPlus('물 · 잠 기록')
    expect(await screen.findByText('마신 만큼 눌러요. 오늘 적은 잔 수에 더해요')).toBeTruthy()
    await click(screen.getByRole('button', { name: '2잔' }))
    await waitFor(async () => expect(Number((await healthRows(ctx, me, 'water'))[0]?.value)).toBe(2))
    await openPlus('물 · 잠 기록')
    expect((await screen.findByTestId('C5-water-today')).textContent).toBe('오늘 지금까지 2잔')
    await click(screen.getByRole('button', { name: '1잔' }))
    await waitFor(async () => expect(Number((await healthRows(ctx, me, 'water'))[0]?.value)).toBe(3))
    expect((await healthRows(ctx, me, 'water')).length).toBe(1) // 한 줄에 더함
  })
  it('UT-C5-04 · UT-C5-05 · IT-R-064E: 잠 시간 안 고르면 적기 비활성, 7시간 → 420분, 다시 적으면 고침', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(room(), ctx, me, me)
    await settle()
    await openPlus('물 · 잠 기록')
    await click(await screen.findByRole('tab', { name: '잠' }))
    const save = await screen.findByTestId('C5-sleep-save')
    expect(save.getAttribute('aria-disabled') === 'true' || (save as HTMLButtonElement).matches(OFF)).toBe(true)
    await click(screen.getByRole('button', { name: '7시간' }))
    await click(screen.getByTestId('C5-sleep-save'))
    await waitFor(async () => expect(Number((await healthRows(ctx, me, 'sleep'))[0]?.value)).toBe(420))
    // 다시 적으면 한 줄을 고침
    await openPlus('물 · 잠 기록')
    await click(await screen.findByRole('tab', { name: '잠' }))
    await click(screen.getByRole('button', { name: '8시간' }))
    await click(screen.getByTestId('C5-sleep-save'))
    await waitFor(async () => expect(Number((await healthRows(ctx, me, 'sleep'))[0]?.value)).toBe(480))
    expect((await healthRows(ctx, me, 'sleep')).length).toBe(1)
  })
  it('UT-C5-06 · IT-R-126E: 몸 상태 고르기 → 하루 한 줄, 다시 고르면 고침', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(room(), ctx, me, me)
    await settle()
    await openPlus('몸 상태')
    await click(await screen.findByTestId('S4-good'))
    await waitFor(async () => expect((await healthRows(ctx, me, 'body'))[0]?.value).toBe('good'))
    await openPlus('몸 상태')
    await click(await screen.findByTestId('S4-bad'))
    await waitFor(async () => expect((await healthRows(ctx, me, 'body'))[0]?.value).toBe('bad'))
    expect((await healthRows(ctx, me, 'body')).length).toBe(1)
  })
})
