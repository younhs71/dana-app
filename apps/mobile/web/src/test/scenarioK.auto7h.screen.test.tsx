// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { MedNew } from '../screens/MedNew'
import { makeCtx, renderWith } from './render'

const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}

/** 약A를 먹는 중인데 MNA1로 약A를 다시 적고 저장 → MN33 */
async function again() {
  const ctx = makeCtx()
  const old = newId()
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: 'p1', kind: 'bundle', name: '지난 처방', status: 'active' })
  await ctx.store.write('medication', {
    id: old,
    person_id: 'p1',
    bundle_id: b,
    name: '약A',
    source: 'manual',
    prescribed_date: addDays(todayIso(), -3),
    days_supply: 10,
    ends_date: addDays(todayIso(), 6),
  })
  const sc = newId()
  await ctx.store.write('dose_schedule', {
    id: sc,
    person_id: 'p1',
    bundle_id: b,
    slot: 'morning',
    fixed_time: '08:00',
    starts_date: addDays(todayIso(), -3),
  })
  await ctx.store.write('schedule_item', {
    id: newId(),
    person_id: 'p1',
    schedule_id: sc,
    medication_id: old,
    amount: 1,
  })
  renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, 'p1', 'p1')
  await tap('MN1-manual')
  fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: '약A' } })
  await tap('MNA1-slot-morning')
  await tap('MNA1-done')
  await tap('MN31-save')
  expect(screen.getByTestId('screen-MN33')).toBeTruthy()
  return { ctx, old }
}

describe('MN33 겹치는 약', () => {
  it('UT-MN33-V02 · IT-R-023N: 겹치는 약 안내, 세 가지 중 하나를 고르면 저장이 이어짐', async () => {
    for (const how of ['replace', 'after', 'both']) {
      const { ctx, old } = await again()
      expect(screen.getByText('이미 먹고 있는 약이 있어요')).toBeTruthy()
      for (const t of ['새 처방으로 바꾸기', '남은 약 먼저 먹고 이어서', '둘 다 두기'])
        expect(screen.getByText(t)).toBeTruthy()
      await tap(`MN33-${how}`)
      await tap('MN34-save')
      await waitFor(async () => expect(await ctx.store.select('medication', { person_id: 'p1' })).toHaveLength(2))
      const meds = await ctx.store.select('medication', { person_id: 'p1' })
      const items = await ctx.store.select('schedule_item', { person_id: 'p1' })
      const was = items.find((i) => i.medication_id === old)!
      const now = meds.find((m) => m.id !== old)!
      // 바꾸기 = 지난 약의 일정 줄을 어제까지, 나머지는 그대로
      if (how === 'replace') expect(was.ends_date).toBe(addDays(todayIso(), -1))
      else expect(was.ends_date ?? null).toBeNull()
      if (how === 'after') {
        const item = items.find((i) => i.medication_id === now.id)
        expect(item?.starts_date).toBe(addDays(todayIso(), 7))
      }
      cleanup()
    }
  })
})
