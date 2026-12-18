// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { newId, todayIso } from '../data/store'
import { DoseAnswerBar, DoseCard } from '../screens/Dose'
import { renderWith } from './render'
import { selfCtx } from './scenarioKit'

/** D-617-10: 답 안 한 약이 둘이면 답 칸에 어느 회차인지 보이고, 대화의 약 카드를 눌러 고른다 */
describe('D-617-10 답 칸 회차 고르기', () => {
  it('답 칸은 이른 약부터 · 고른 약(pick)으로 바뀌고, 그 약에 기록된다', async () => {
    const { ctx, me } = await selfCtx()
    for (const hm of ['09:00', '10:00']) {
      const b = newId()
      await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: hm, status: 'active' })
      await ctx.store.write('dose_schedule', {
        id: newId(),
        person_id: me,
        bundle_id: b,
        slot: null,
        fixed_time: hm,
        starts_date: todayIso(),
        ends_date: null,
      })
    }
    const doses = await ctx.store.doses(todayIso(), me)
    const now = () => new Date(`${todayIso()}T10:05:00`)
    const later = doses.find((d) => d.plannedAt.includes('T10:00'))!
    const view = renderWith(<DoseAnswerBar doses={doses} now={now} />, ctx, me, me)
    expect((await screen.findByTestId('C1-answer-for')).textContent).toMatch(/9:00 · '먹었어요\?'에 답하기 · 1\/2/)
    view.unmount()
    renderWith(<DoseAnswerBar doses={doses} now={now} pick={later.id} />, ctx, me, me)
    expect((await screen.findByTestId('C1-answer-for')).textContent).toMatch(/10:00 · '먹었어요\?'에 답하기 · 2\/2/)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '먹었어요' }))
    })
    await waitFor(async () => {
      const got = await ctx.store.doses(todayIso(), me)
      expect(got.find((d) => d.id === later.id)?.status).toBe('taken')
      expect(got.find((d) => d.id !== later.id)?.status ?? null).toBeNull()
    })
  })

  it('대화의 약 카드를 누르면 onPick', async () => {
    const { ctx, me } = await selfCtx()
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: 'x', status: 'active' })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: me,
      bundle_id: b,
      slot: null,
      fixed_time: '09:00',
      starts_date: todayIso(),
      ends_date: null,
    })
    const d = (await ctx.store.doses(todayIso(), me))[0]
    let picked = ''
    renderWith(
      <DoseCard dose={d} bar now={() => new Date(`${todayIso()}T10:05:00`)} onPick={() => (picked = d.id)} />,
      ctx,
      me,
      me,
    )
    fireEvent.click(await screen.findByTestId('C1-ask'))
    expect(picked).toBe(d.id)
  })
})
