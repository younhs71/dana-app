// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { AddMed } from '../screens/AddMed'
import { makeCtx, phoneBack, renderWith } from './render'

const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)

describe('D-040 MD1b 모양으로 찾기 뒤로', () => {
  it('위 뒤로 · 폰 뒤로 모두 창만 닫고 MD1에 남는다', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    const onClose = vi.fn()
    renderWith(<AddMed onClose={onClose} onDone={vi.fn()} />, ctx, me)
    await act(async () => {
      fireEvent.click(screen.getByText(/직접 적기/))
    })
    expect(at()).toBe('MD1')
    const openFinder = async () =>
      act(async () => {
        fireEvent.click(screen.getByText(/이름을 몰라요/))
      })
    // 폰 뒤로: 창만 닫힘
    await openFinder()
    expect(screen.getByRole('dialog', { name: '모양으로 찾기' })).toBeTruthy()
    await act(async () => {
      phoneBack()
    })
    expect(screen.queryByRole('dialog', { name: '모양으로 찾기' })).toBeNull()
    expect(at()).toBe('MD1')
    // 창 바깥(위 '‹' 자리) 누름: 창만 닫힘
    await openFinder()
    await act(async () => {
      fireEvent.click(document.querySelector('.sheet-bg') as HTMLElement)
    })
    expect(screen.queryByRole('dialog', { name: '모양으로 찾기' })).toBeNull()
    expect(at()).toBe('MD1')
    // 창이 없을 때 폰 뒤로: MD1 → MA1(약 추가 안에서 한 단계)
    await act(async () => {
      phoneBack()
    })
    expect(at()).toBe('MA1')
    expect(onClose).not.toHaveBeenCalled()
  })
})
