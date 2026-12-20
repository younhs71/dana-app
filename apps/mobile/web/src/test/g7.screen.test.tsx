// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { SymptomRecord } from '../screens/Body'
import { makeCtx, renderWith } from './render'

/** 2차 G7 아픈 곳 기록 시트(다나_2차기준_G6G8G7 3장) */
describe('G7 아픈 곳 기록 시트', () => {
  it('아래 시트로 열리고 이름표(screen-S1 · S1-…)는 그대로 · 얼마나 오래는 한 줄에서 펼침', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    await ctx.store.write('symptom_place', {
      id: newId(),
      person_id: me,
      name: '시험곳',
      visible: true,
      important: false,
      sort_order: 99,
    })
    const onBack = vi.fn()
    renderWith(<SymptomRecord onBack={onBack} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me)
    const sheet = await screen.findByTestId('screen-S1')
    expect(sheet.getAttribute('role')).toBe('dialog')
    expect(sheet.className).toContain('sym-sheet')
    expect(screen.getByTestId('S1-photo')).toBeTruthy()
    fireEvent.click(screen.getByTestId('S1-photo'))
    expect(screen.getByTestId('S1-photo-hint').textContent).toContain('다음 업데이트')
    expect(screen.queryByText(/곳과 세기만 고르면/)).toBeNull()
    expect(screen.queryByRole('button', { name: '30분쯤' })).toBeNull()
    fireEvent.click(screen.getByTestId('S1-lasted'))
    fireEvent.click(screen.getByRole('button', { name: '30분쯤' }))
    expect(screen.getByTestId('S1-lasted').textContent).toContain('얼마나 오래: 30분쯤')
    fireEvent.click(await screen.findByRole('button', { name: '시험곳' }))
    fireEvent.click(document.querySelector('.scale button, .level5 button') as HTMLButtonElement)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '기록하기' }))
    })
    const rec = (await ctx.store.select('symptom_record', { person_id: me }))[0]
    expect(rec.duration_min).toBe(30)
    expect(onBack).toHaveBeenCalled()
  })
})
