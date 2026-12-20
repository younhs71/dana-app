// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { PlaceList, SymptomRecord } from '../screens/Body'
import { Home } from '../screens/Home'
import { makeCtx, renderWith } from './render'

/** 재시험 R7(시험 지시문 v0.10~v0.12) · 검수 t1808 개발 쪽 시험 */
async function me1() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me, people }
}
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

describe('R7', () => {
  it('D-071 모든 약 알림 쉬는 중이면 첫 카드가 "알림 쉬는 중 · n월 n일까지"', async () => {
    const { ctx, me } = await me1()
    await ctx.store.write('med_pause', {
      id: newId(),
      person_id: me,
      bundle_id: null,
      starts_date: todayIso(),
      ends_date: addDays(todayIso(), 6),
    })
    renderWith(<Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={vi.fn()} />, ctx, me)
    await settle()
    const card = screen.getByTestId('H1-first')
    expect(card.textContent).toContain('알림 쉬는 중')
    expect(card.textContent).not.toContain('약 추가')
    expect(screen.getByTestId('H1-pause-stop')).toBeTruthy()
  })
  it('D-072 보기만 보호자는 아픈 곳 목록을 바꿀 수 없음(안내 + 꺼짐)', async () => {
    const { ctx, me, people } = await me1()
    const kid = await people.createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    const link = (await ctx.store.select('care_link', { person_id: kid, guardian_id: me }))[0]
    await ctx.store.write('care_link', { id: link.id, permission: 'view' })
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, me, kid)
    await settle()
    expect(screen.getByTestId('S0-readonly').textContent).toContain('보기만이라 바꿀 수 없어요')
    const chip = document.querySelector('.place-row .chip') as HTMLButtonElement
    expect(chip.closest('fieldset')?.disabled).toBe(true)
  })
  it('D-1220-MED1 같이 기록 보호자는 역할을 읽는 동안에도 보기만 안내가 뜨지 않음', async () => {
    const { ctx, me, people } = await me1()
    const kid = await people.createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    const link = (await ctx.store.select('care_link', { person_id: kid, guardian_id: me }))[0]
    await ctx.store.write('care_link', { id: link.id, permission: 'manage' })
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, me, kid)
    expect(screen.queryByTestId('S0-readonly')).toBeNull() // 첫 그림(읽기 전)
    await settle()
    expect(screen.queryByTestId('S0-readonly')).toBeNull()
  })
  it('검수 t1808 ① 중요 증상은 세기 없이 바로 S3(세기 모름)', async () => {
    const { ctx, me } = await me1()
    await ctx.store.write('symptom_place', {
      id: newId(),
      person_id: me,
      name: '경련곳',
      visible: true,
      important: true,
      sort_order: 99,
    })
    const onImportant = vi.fn()
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={onImportant} editList={vi.fn()} />, ctx, me)
    fireEvent.click(await screen.findByRole('button', { name: /경련곳/ }))
    await act(async () => {
      fireEvent.click(screen.getByTestId('S1-important'))
    })
    expect(onImportant).toHaveBeenCalled()
    const rec = (await ctx.store.select('symptom_record', { person_id: me }))[0]
    expect(rec.severity ?? null).toBeNull()
    expect(rec.timer_started_at).toBeTruthy()
  })
})
