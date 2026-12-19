// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Invites } from '../data/invites'
import { memoryPeople } from '../data/people'
import { FamilyInvite } from '../screens/Family'
import { makeCtx, renderWith } from './render'

/** I-024: ④ 가족과 기록 나누기 — 보호자 폰 초대를 만들 때마다 따로 받는다 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 20)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement

async function setup() {
  const order: string[] = []
  const invites: Invites = {
    create: vi.fn(async () => {
      order.push('invite')
      return { invite_id: 'i', link_token: 't', code: '123456', link_expires_at: '', code_expires_at: '' }
    }),
    accept: vi.fn(),
  } as unknown as Invites
  const ctx = makeCtx(invites)
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const kid = await people.createOther({
    display_name: '하늘',
    birth_year: 2016,
    relation: 'child',
    phone_kind: 'child',
  })
  renderWith(<FamilyInvite onBack={vi.fn()} />, ctx, me, kid)
  await settle()
  return { ctx, kid, invites, order }
}

describe('I-024', () => {
  it('가족 폰 초대는 ④를 체크해야 만들 수 있고, 동의 줄(share_guardian)을 먼저 남김', async () => {
    const { ctx, kid, invites } = await setup()
    expect(byId('X3i-next').disabled).toBe(true)
    // 설계 v4.1 R-03: 관계(초대에 담김)부터 고른다
    expect(byId('X3i-next').textContent).toContain('관계를 고르면 켜져요')
    fireEvent.click(screen.getByRole('button', { name: '엄마' }))
    // 12/19: 꺼진 이유를 버튼에 보임 · '할 수 있는 일' 칸은 없음(처음 값 manage)
    expect(byId('X3i-next').textContent).toContain('④에 동의하면 켜져요')
    expect(screen.queryByText('할 수 있는 일')).toBeNull()
    expect(screen.getByText(/④ 엄마와 기록 나누기 · 필수/)).toBeTruthy()
    fireEvent.click(byId('X3i-agree-share'))
    expect(byId('X3i-next').disabled).toBe(false)
    expect(byId('X3i-next').textContent).toBe('초대 만들기')
    fireEvent.click(byId('X3i-next'))
    await settle()
    const rows = await ctx.store.select('consent', { person_id: kid })
    expect(rows.some((r) => r.kind === 'share_guardian' && r.granted)).toBe(true)
    // 설계 v4.1 R-08: ④가 곧 가족과 나누기 동의(share · sensitive · overseas '동의함')
    for (const k of ['share', 'sensitive', 'overseas']) expect(rows.some((r) => r.kind === k && r.granted)).toBe(true)
    // 설계 v4.0 2.1: 처음 값은 '대신 적기 켬'(manage) · v4.1: 관계를 초대에 담음
    expect(invites.create).toHaveBeenCalledWith(kid, 'guardian_phone', 'manage', '엄마')
  })
  it('아이 폰(본인 폰) 초대는 ④ 없이', async () => {
    const { ctx, kid, invites } = await setup()
    fireEvent.click(screen.getByText('하늘 폰'))
    expect(document.querySelector('[data-testid="X3i-agree-share"]')).toBeNull()
    fireEvent.click(byId('X3i-next'))
    await settle()
    const rows = await ctx.store.select('consent', { person_id: kid })
    expect(rows.some((r) => r.kind === 'share_guardian')).toBe(false)
    expect(invites.create).toHaveBeenCalledWith(kid, 'patient_phone', undefined, undefined)
  })
})
