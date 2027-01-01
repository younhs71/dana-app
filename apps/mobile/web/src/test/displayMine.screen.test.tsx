// @vitest-environment jsdom
import { act, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { Display } from '../screens/Display'
import { makeCtx, phoneBack, renderWith } from './render'

/** 화면과 잠금은 늘 내 폰 설정(명세 v4.140, 희성님 1/1). 챙기는 사람 폰의 글자는 맨 아래 줄 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)
const tap = async (id: string) => {
  fireEvent.click(byId(id)!)
  await settle()
}

async function family(cared: { name: string; kind: 'own' | 'child' }[], level: 'manage' | 'view' = 'manage') {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '보호자', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const ids: string[] = []
  for (const c of cared) {
    const id = await people.createMe({ display_name: c.name, birth_year: 2010, relation: 'child', phone_kind: c.kind })
    await ctx.store.write('care_link', { id: `l-${id}`, person_id: id, guardian_id: me, permission: level })
    ids.push(id)
  }
  ctx.me.id = me
  return { ctx, me, ids }
}

async function open(ctx: ReturnType<typeof makeCtx>, me: string, person: string) {
  const onBack = vi.fn()
  renderWith(<Display onBack={onBack} />, ctx, me, person)
  await settle()
  return onBack
}

const mine = () => {
  expect(document.querySelector('[data-testid^="X6-pal-"]')).not.toBeNull()
  expect(byId('X6-chip-size-normal')).not.toBeNull()
  expect(byId('X6-capture')).not.toBeNull()
  expect(byId('X6-person-large')).toBeNull()
}

describe('화면과 잠금', () => {
  it('UT-X6-30 환자 혼자: 내 설정만, 다른 폰 줄 없음', async () => {
    const { ctx, me } = await family([])
    await open(ctx, me, me)
    mine()
    expect(byId('X6-person')).toBeNull()
  })

  it('UT-X6-31 환자+보호자의 환자 폰: 내 설정만, 다른 폰 줄 없음', async () => {
    const { ctx, me } = await family([])
    await ctx.store.write('care_link', { id: 'l-g', person_id: me, guardian_id: 'g1', permission: 'manage' })
    await open(ctx, me, me)
    mine()
    expect(byId('X6-person')).toBeNull()
  })

  it('UT-X6-32 한 명을 챙기는 보호자: 내 설정이 열리고, 맨 아래 줄로 그 사람 화면에 갔다가 돌아온다', async () => {
    const { ctx, me, ids } = await family([{ name: '단이', kind: 'own' }])
    const onBack = await open(ctx, me, ids[0])
    mine()
    expect(byId('X6-person')?.textContent).toContain('단이 폰 글자 크기')
    await tap('X6-person')
    expect(document.body.textContent).toContain('단이 폰 · 글자')
    expect(byId('X6-person-large')?.disabled).toBe(false)
    await act(async () => void phoneBack())
    await settle()
    mine()
    expect(onBack).not.toHaveBeenCalled()
  })

  it('UT-X6-33 여러 명: 지금 고른 사람의 줄', async () => {
    const { ctx, me, ids } = await family([
      { name: '단이', kind: 'own' },
      { name: '어머님', kind: 'own' },
    ])
    await open(ctx, me, ids[1])
    mine()
    expect(byId('X6-person')?.textContent).toContain('어머님 폰 글자 크기')
  })

  it('UT-X6-34 아이 폰을 챙길 때: 내 설정만, 아이 폰 줄 없음', async () => {
    const { ctx, me, ids } = await family([{ name: '아이', kind: 'child' }])
    await open(ctx, me, ids[0])
    mine()
    expect(byId('X6-person')).toBeNull()
  })

  it('UT-X6-35 보기만 하는 보호자: 내 설정은 바꾸고, 그 사람 것은 못 바꾼다', async () => {
    const { ctx, me, ids } = await family([{ name: '단이', kind: 'own' }], 'view')
    await open(ctx, me, ids[0])
    mine()
    await tap('X6-person')
    expect(byId('X6-person-large')?.disabled).toBe(true)
  })
})
