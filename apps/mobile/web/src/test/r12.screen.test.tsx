// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { sev } from '../app/time'
import { memoryPeople } from '../data/people'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { PlaceList, SymptomRecord } from '../screens/Body'
import { LaterSheet } from '../screens/Dose'
import { VisitSheet } from '../screens/Visit'
import { makeCtx, renderWith } from './render'

/** 통합 이어서(R12 뒤) D-088~D-092 개발 쪽 화면 시험 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null

async function me() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const id = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = id
  return { ctx, id }
}

describe('R12 뒤', () => {
  it('D-088 같은 이름(대소문자 · 칸 무시)이 있으면 더하기 막고 안내', async () => {
    const { ctx, id } = await me()
    await ctx.store.write('symptom_place', { id: newId(), person_id: id, name: '무릎', sort_order: 99, visible: true })
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, id)
    await settle()
    fireEvent.change(screen.getByLabelText('새 아픈 곳'), { target: { value: ' 무 릎 ' } })
    expect(byId('S0-add')!.disabled).toBe(true)
    expect(byId('S0-dup')!.textContent).toContain('이미 무릎이 있어요')
    fireEvent.change(screen.getByLabelText('새 아픈 곳'), { target: { value: '발목' } })
    expect(byId('S0-add')!.disabled).toBe(false)
  })
  it('D-089 보이는 곳이 없으면 S1 안내', async () => {
    const { ctx, id } = await me()
    for (const p of await ctx.store.select('symptom_place', { person_id: id }))
      await ctx.store.write('symptom_place', { id: p.id, visible: false })
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={vi.fn()} />, ctx, id)
    await settle()
    expect(byId('S1-no-place')!.textContent).toContain('보이는 아픈 곳이 없어요')
  })
  it('D-090 세기 말: 아이 · 어르신 3단계는 말, 성인은 n/5, 모름', () => {
    expect(sev({ severity: 1, severity_word: 'c_little' })).toBe('조금')
    expect(sev({ severity: 3, severity_word: 'e_quite' })).toBe('꽤')
    expect(sev({ severity: 4, severity_word: 'a4' })).toBe('매우 심함 4/5')
    expect(sev({ severity: null, severity_word: null })).toBe('세기 모름')
  })
  it('UT-C9-04 · IT-R-111E D-091 조금 뒤에 직접 칸: 빈칸 · 0이면 꺼지고 안내', async () => {
    const onPick = vi.fn()
    renderWith(<LaterSheet onPick={onPick} onClose={vi.fn()} />)
    fireEvent.click(byId('C9-direct')!)
    expect(document.activeElement).toBe(screen.getByLabelText('직접(분)')) // 화면명세 2.6: 열리면 바로 커서
    const field = screen.getByLabelText('직접(분)')
    fireEvent.change(field, { target: { value: '' } })
    expect(byId('C9-custom')!.disabled).toBe(true)
    expect(byId('C9-custom-hint')).not.toBeNull()
    fireEvent.change(field, { target: { value: '0' } })
    expect(byId('C9-custom')!.disabled).toBe(true)
    fireEvent.change(field, { target: { value: '15' } })
    fireEvent.click(byId('C9-custom')!)
    expect(onPick).toHaveBeenCalledWith(15)
  })
  it('D-092 다음 진료 한 장에 지난 진료 메모(긴 글도 줄바꿈)', async () => {
    const { ctx, id } = await me()
    const memo = '물을 많이 마시게 하세요. ' + 'ㄱ'.repeat(480)
    await ctx.store.write('visit', {
      id: newId(),
      person_id: id,
      starts_at: `${addDays(todayIso(), -10)}T10:00:00+09:00`,
      memo,
    })
    const next = newId()
    await ctx.store.write('visit', { id: next, person_id: id, starts_at: `${addDays(todayIso(), 10)}T10:00:00+09:00` })
    renderWith(<VisitSheet visitId={next} onBack={vi.fn()} />, ctx, id, id)
    await settle()
    const box = byId('X9-prev-memo')!
    expect(box.textContent).toContain('때 들은 말')
    expect(box.textContent).toContain('물을 많이 마시게 하세요')
    expect((box.querySelector('p') as HTMLElement).style.overflowWrap).toBe('anywhere')
  })
})
