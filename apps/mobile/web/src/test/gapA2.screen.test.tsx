// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { NightClose } from '../screens/Body'
import { phraseGroups } from '../screens/Kid'
import { SEND_DEFAULT } from '../screens/KidSettings'
import { BundleEdit } from '../screens/Meds'
import { makeCtx, renderWith } from './render'

async function meCtx() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me }
}

describe('D-043 K4p 보낼 말 묶음', () => {
  it('기본 문구는 세 묶음, 고친 말은 내가 정한 말', () => {
    const g = phraseGroups([...SEND_DEFAULT, '학교 끝났어요'])
    expect(g.map((x) => x.name)).toEqual(['마음 전하기', '지금 나는', '부탁해요', '내가 정한 말'])
    expect(g.flatMap((x) => x.texts)).toHaveLength(SEND_DEFAULT.length + 1)
  })
})

describe('D-046 S8 밤 정리', () => {
  it('낮에 적은 아픈 곳은 흐린 줄 + 고치기 ›로 R3 창을 연다', async () => {
    const { ctx, me } = await meCtx()
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_id: 'p1',
      place_name: '머리',
      severity: 3,
      severity_word: 'mid',
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
    })
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me)
    const fix = await screen.findByTestId('S8-fix-record')
    await act(async () => {
      fireEvent.click(fix)
    })
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})

describe('D-045 M9 언제부터 그만', () => {
  it('내일부터 고르면 일정 끝날을 오늘로, 그 전에는 M7에 까지 줄', async () => {
    const { ctx, me } = await meCtx()
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '12/6 병원', status: 'active' })
    const sc = newId()
    await ctx.store.write('dose_schedule', {
      id: sc,
      person_id: me,
      bundle_id: b,
      slot: 'morning',
      starts_on: todayIso(),
    })
    renderWith(<BundleEdit bundleId={b} onBack={vi.fn()} />, ctx, me)
    const stopBtn = await screen.findByText('그만 먹기')
    await act(async () => {
      fireEvent.click(stopBtn)
    })
    await act(async () => {
      fireEvent.click(screen.getByText('내일부터'))
    })
    await act(async () => {
      fireEvent.click(screen.getByTestId('M9-stop'))
    })
    const row = (await ctx.store.select('dose_schedule', { id: sc }))[0]
    expect(row.ends_on).toBe(todayIso())
    expect(addDays(String(row.ends_on), 1)).toBe(addDays(todayIso(), 1))
    expect(await screen.findByTestId('M7-until')).toBeTruthy()
  })
})
