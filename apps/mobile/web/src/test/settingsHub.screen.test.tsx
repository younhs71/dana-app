// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { Home } from '../screens/Home'
import { SelfFirstCard } from '../screens/HomeFirst'
import { SettingsHub } from '../screens/More'
import { makeCtx, renderWith } from './render'

/** 홈 톱니바퀴 → X18 설정(B4 v4.103 · 명세 v4.98, 희성님 12/27) */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null

async function me() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const id = await people.createMe({ display_name: '하늘이', birth_year: 1990, relation: 'self', phone_kind: 'own' })
  ctx.me.id = id
  return ctx
}
const hubProps = () => ({
  onBack: vi.fn(),
  profile: vi.fn(),
  alarm: vi.fn(),
  personAlarm: vi.fn(),
  lifeTime: vi.fn(),
  places: vi.fn(),
  display: vi.fn(),
  chat: vi.fn(),
})

describe('홈 머리 버튼', () => {
  it('달력 버튼은 없고 톱니바퀴는 설정을 연다', async () => {
    const ctx = await me()
    const go = vi.fn()
    renderWith(<Home tab={vi.fn()} openRoom={vi.fn()} addMed={vi.fn()} go={go} />, ctx, ctx.me.id, ctx.me.id)
    await settle()
    expect(byId('H1-calendar')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '설정' }))
    expect(go).toHaveBeenCalledWith('settings')
  })
})

describe('X18 설정', () => {
  it('줄마다 지금 있는 화면으로 이어진다', async () => {
    const ctx = await me()
    const p = hubProps()
    renderWith(<SettingsHub {...p} />, ctx, ctx.me.id, ctx.me.id)
    await settle()
    for (const [id, go] of [
      ['X18-alarm', p.alarm],
      ['X18-life', p.lifeTime],
      ['X18-places', p.places],
      ['X18-display', p.display],
      ['X18-chat', p.chat],
    ] as const) {
      fireEvent.click(byId(id)!)
      expect(go).toHaveBeenCalledTimes(1)
    }
    fireEvent.click(screen.getByText('프로필'))
    expect(p.profile).toHaveBeenCalledTimes(1)
    expect(p.personAlarm).not.toHaveBeenCalled()
  })
})

describe('D-1226-50 오늘 먹을 약이 없는 날', () => {
  it("'다 했어요'라고 하지 않는다", async () => {
    const ctx = await me()
    const bundle = newId()
    await ctx.store.write('med_bundle', {
      id: bundle,
      person_id: ctx.me.id,
      kind: 'bundle',
      name: '묶음',
      status: 'active',
    })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: ctx.me.id,
      bundle_id: bundle,
      slot: null,
      fixed_time: '12:00',
      starts_date: addDays(todayIso(), 1),
      ends_date: null,
    })
    renderWith(<SelfFirstCard addMed={vi.fn()} />, ctx, ctx.me.id, ctx.me.id)
    await settle()
    expect(byId('H1-first')?.textContent).toContain('오늘 먹을 약이 없어요')
    expect(byId('H1-first')?.textContent).not.toContain('다 했어요')
  })
})
