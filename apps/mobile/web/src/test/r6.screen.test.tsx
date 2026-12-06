// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ro } from '../app/josa'
import { memoryPeople } from '../data/people'
import { runScenarios } from '../data/scenarioRun'
import { memoryStore, newId, todayIso } from '../data/store'
import { DayRecords, ongoingTimer } from '../screens/Body'
import { Display } from '../screens/Display'
import { FamilyRoom } from '../screens/Kid'
import { LifeTime } from '../screens/LifeTime'
import { VisitEdit } from '../screens/Visit'
import { makeCtx, renderWith } from './render'

/** 재시험 R6(시험 지시문 v0.9) 개발 쪽 시험 */
async function me1() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me }
}
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

describe('R6', () => {
  it("D-065 S3 '끝났어요'로 걸린 시간만 적으면 '고침'이 없음", async () => {
    const { ctx, me } = await me1()
    const place = (await ctx.store.select('symptom_place', { person_id: me }))[0]
    const id = newId()
    const at = new Date().toISOString()
    await ctx.store.write('symptom_record', {
      id,
      person_id: me,
      place_id: place.id,
      place_name: String(place.name),
      severity: 3,
      severity_word: 'a3',
      started_at: at,
      timer_started_at: at,
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
    })
    expect((await ongoingTimer(ctx.store))?.id).toBe(id) // D-067 다시 켜면 이 기록으로 S3
    await ctx.store.write('symptom_record', { id, duration_min: 4 })
    expect(await ongoingTimer(ctx.store)).toBeNull()
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    await settle()
    expect(document.body.textContent).toContain('4분쯤')
    expect(document.body.textContent).not.toContain('고침')
  })
  it('D-066 으로/로', () => {
    expect(ro('하얀 둥근 약')).toBe('하얀 둥근 약으로')
  })
  it('D-068 본인 폰 가족 방 첫 안내', async () => {
    const { ctx, me } = await me1()
    renderWith(<FamilyRoom onBack={vi.fn()} />, ctx, me)
    await settle()
    expect(screen.getByText(/가족에게 말을 보내 보세요/)).toBeTruthy()
  })
  it('D-069 두 번 불려도 같은 안내는 한 번', async () => {
    const day = '2026-12-06'
    const s = memoryStore('me', () => new Date(`${day}T08:30:00`))
    await s.write('scenario_def', {
      id: 'd12',
      code: 'SC12',
      priority: 1,
      enabled: true,
      bypass_quiet: false,
      text: '알림이 늦게 올 수 있어요',
      buttons: ['고치기', '나중에'],
    })
    await s.write('chat_room', { id: 'room', person_id: 'me', kind: 'yeonami' })
    const now = new Date(`${day}T08:30:00`)
    await Promise.all([runScenarios(s, 'me', { now, alarmOk: false }), runScenarios(s, 'me', { now, alarmOk: false })])
    await runScenarios(s, 'me', { now, alarmOk: false, lastKey: {} })
    expect(
      (await s.select('chat_message', { person_id: 'me' })).filter((m) => m.scenario_code === 'SC12'),
    ).toHaveLength(1)
  })
  it('I-037 이름표 나누기', async () => {
    const { ctx, me } = await me1()
    renderWith(<Display onBack={vi.fn()} />, ctx, me)
    await settle()
    expect(screen.getByTestId('X6-chip-motion-auto')).toBeTruthy()
    expect(screen.getByTestId('X6-chip-size-normal')).toBeTruthy()
    expect(screen.queryByTestId('X6-chip-normal')).toBeNull()
  })
  it('I-037 MR1 시각 칸 이름표', async () => {
    const { ctx, me } = await me1()
    renderWith(<LifeTime onBack={vi.fn()} />, ctx, me)
    await settle()
    expect(screen.getByTestId('MR1-time-morning')).toBeTruthy()
  })
  it('I-040 진료 일정 지우기는 한 번 묻기', async () => {
    const { ctx, me } = await me1()
    const id = newId()
    await ctx.store.write('visit', { id, person_id: me, starts_at: new Date().toISOString(), remind: ['week'] })
    const done = vi.fn()
    renderWith(<VisitEdit visitId={id} onDone={done} />, ctx, me, me)
    await settle()
    fireEvent.click(screen.getByTestId('X8-remove'))
    expect(screen.getByText('이 진료 일정을 지울까요?')).toBeTruthy()
    expect(done).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(screen.getByTestId('X8-remove-yes'))
    })
    expect(done).toHaveBeenCalled()
  })
})
