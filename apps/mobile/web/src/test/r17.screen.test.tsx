// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { josa, ro } from '../app/josa'
import { writeOnboardMeds, type OnboardMemo } from '../data/onboardMeds'
import { memoryPeople } from '../data/people'
import { memoryStore, newId, todayIso, type Store } from '../data/store'
import { DayRecords } from '../screens/Body'
import { makeCtx, renderWith } from './render'

/** 재시험 R16 회신(시험 지시문 v0.38) 개발 쪽 시험 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

/** 표 하나의 쓰기를 n번 실패시키는 저장소(시험 훅 __danaFailWrite와 같은 꼴) */
function failing(store: Store, fails: Record<string, number>): Store {
  return new Proxy(store, {
    get(t, prop, recv) {
      const v = Reflect.get(t, prop, recv)
      if (prop !== 'write') return v
      return (table: string, ...rest: unknown[]) => {
        if ((fails[table] ?? 0) > 0) {
          fails[table]--
          return Promise.reject(new Error(`실패(${table})`))
        }
        return (v as (...a: unknown[]) => unknown).call(t, table, ...rest)
      }
    },
  })
}

describe('v0.38', () => {
  it('D-119: 약 저장이 도중에 실패한 뒤 다시 눌러도 묶음 · 약 · 일정은 하나씩', async () => {
    const mem = memoryStore('p1')
    const fails = { medication: 1, dose_schedule: 1 }
    const s = failing(mem, fails)
    const input = {
      meds: [{ id: newId(), name: 'Meca', amount: 1, unit: '정' }],
      slots: ['morning', 'dinner'] as ('morning' | 'dinner')[],
      slotTimes: {},
      days: null,
      received: todayIso(),
    }
    let memo: OnboardMemo | undefined
    const keep = (m: OnboardMemo) => (memo = m)
    await expect(writeOnboardMeds(s, 'p1', input, memo, keep)).rejects.toThrow() // 묶음만 써짐
    await expect(writeOnboardMeds(s, 'p1', input, memo, keep)).rejects.toThrow() // 약까지 써짐
    await writeOnboardMeds(s, 'p1', input, memo, keep)
    await writeOnboardMeds(s, 'p1', input, memo, keep) // 한 번 더 눌러도 그대로
    expect(await mem.select('med_bundle', { person_id: 'p1' })).toHaveLength(1)
    expect(await mem.select('medication', { person_id: 'p1' })).toHaveLength(1)
    expect(await mem.select('dose_schedule', { person_id: 'p1' })).toHaveLength(2)
    expect(await mem.select('schedule_item', { person_id: 'p1' })).toHaveLength(2)
  })

  it('D-119: 고른 약이 바뀌었으면 반쯤 써진 묶음을 지우고 새로', async () => {
    const mem = memoryStore('p1')
    const s = failing(mem, { medication: 1 })
    const base = { slots: ['morning'] as 'morning'[], slotTimes: {}, days: null, received: todayIso() }
    let memo: OnboardMemo | undefined
    const keep = (m: OnboardMemo) => (memo = m)
    await expect(
      writeOnboardMeds(s, 'p1', { ...base, meds: [{ id: newId(), name: 'A', amount: 1, unit: '정' }] }, memo, keep),
    ).rejects.toThrow()
    await writeOnboardMeds(s, 'p1', { ...base, meds: [{ id: newId(), name: 'B', amount: 1, unit: '정' }] }, memo, keep)
    const bundles = await mem.select('med_bundle', { person_id: 'p1' })
    expect(bundles.map((b) => b.name)).toEqual(['B'])
  })

  it('D-120: 괄호 · 따옴표로 끝나는 이름은 그 앞 글자로', () => {
    expect(josa('메파정(시험)', '를')).toBe('메파정(시험)을')
    expect(josa('메파(정)', '가')).toBe('메파(정)이')
    expect(josa("'하얀 약'", '는')).toBe("'하얀 약'은")
    expect(josa('엄마 ', '가')).toBe('엄마 가')
    expect(ro('메파정(시험)')).toBe('메파정(시험)으로')
    expect(ro('서울(시)')).toBe('서울(시)로')
    expect(ro('호박(달)')).toBe('호박(달)로')
  })

  it("D-121: 서버에 올라가지 않은 '나' 기록도 고치면 '고침'", async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    const place = (await ctx.store.select('symptom_place', { person_id: me }))[0]
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_id: place.id,
      place_name: String(place.name),
      severity: 5,
      severity_word: 'a5',
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
      seq: 0,
    })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    await settle()
    expect(document.body.textContent).not.toContain('고침')
    fireEvent.click(screen.getByRole('button', { name: '고치기' }))
    fireEvent.click(screen.getByRole('button', { name: '30분' }))
    fireEvent.click(screen.getByRole('button', { name: '고친 대로 저장' }))
    await settle()
    expect(document.body.textContent).toContain('직접 적음 · 고침')
  })
})
