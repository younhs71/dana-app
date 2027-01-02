// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { currentSchedules } from '../data/planner'
import { newId, todayIso } from '../data/store'
import { NightClose } from '../screens/Body'
import { DoseCard } from '../screens/Dose'
import { InviteAccept } from '../screens/Family'
import { makeCtx, renderWith } from './render'

/** 재시험 R4(시험 지시문 v0.7) 개발 쪽 화면 시험 */
/** 설계 v4.1 R-01: 본인 기록 시험은 환자 폰(혼자)에서 — 보호자 폰에는 보호자 본인 자리가 없다 */
async function solo() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me }
}

async function family() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const kid = await people.createOther({
    display_name: '하늘',
    birth_year: 2016,
    relation: 'child',
    phone_kind: 'child',
  })
  return { ctx, me, kid }
}

async function dose(ctx: ReturnType<typeof makeCtx>, person: string, at: string) {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: person, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: person,
    bundle_id: b,
    slot: null,
    fixed_time: at,
    starts_date: todayIso(),
    ends_date: null,
  })
  return (await ctx.store.doses(todayIso(), person))[0]
}

describe('D-060 · G-02(12/19 약 시각부터만 묻기, 옛 DEC-017 ① 대신)', () => {
  it('UT-C1-03: 약 시각 전 회차는 시각만, 답 버튼 없음 · 일찍 먹었어요 입구', async () => {
    const { ctx, me } = await family()
    const d = await dose(ctx, me, '12:00')
    renderWith(<DoseCard dose={d} now={() => new Date(`${todayIso()}T07:00:00`)} />, ctx, me)
    expect(await screen.findByTestId('C1-later')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '먹었어요' })).toBeNull()
    expect(screen.getByTestId('C1-early')).toBeTruthy()
  })
  it('UT-C1-04: D-617-06 약 시각 1시간 안이어도 아직 묻지 않음, 시각이 되면 답 버튼', async () => {
    const { ctx, me } = await family()
    const d = await dose(ctx, me, '12:00')
    renderWith(<DoseCard dose={d} now={() => new Date(`${todayIso()}T11:10:00`)} />, ctx, me)
    expect(await screen.findByTestId('C1-later')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '먹었어요' })).toBeNull()
    cleanup()
    renderWith(<DoseCard dose={d} now={() => new Date(`${todayIso()}T12:00:00`)} />, ctx, me)
    expect(await screen.findByRole('button', { name: '먹었어요' })).toBeTruthy()
  })
  it('일찍 먹었어요 → 아직 시간 전이에요 · 적을게요 → 먹었어요 기록', async () => {
    const { ctx, me } = await solo()
    const d = await dose(ctx, me, '12:00')
    renderWith(<DoseCard dose={d} now={() => new Date(`${todayIso()}T07:00:00`)} />, ctx, me)
    fireEvent.click(await screen.findByTestId('C1-early'))
    fireEvent.click(await screen.findByRole('button', { name: '적을게요' }))
    await waitFor(async () => expect((await ctx.store.doses(todayIso(), me))[0].status).toBe('taken'))
  })
  it("D-1226-68: '이번만'으로 앞당긴 시각이 지나면 '아직 시간 전이에요'를 묻지 않고 바로 적는다", async () => {
    const { ctx, me } = await solo()
    const d = await dose(ctx, me, '12:00')
    const moved = { ...d, status: 'postponed' as const, movedAt: new Date(`${todayIso()}T07:00:00`).toISOString() }
    renderWith(<DoseCard dose={moved} now={() => new Date(`${todayIso()}T07:01:00`)} />, ctx, me)
    fireEvent.click(await screen.findByRole('button', { name: '먹었어요' }))
    await waitFor(async () => expect((await ctx.store.doses(todayIso(), me))[0].status).toBe('taken'))
    expect(screen.queryByText('아직 시간 전이에요')).toBeNull()
  })
})

describe('D-050(R4) 다른 보호자 답', () => {
  it('다른 보호자는 챙김 관계의 부르는 말로', async () => {
    const { ctx, me, kid } = await family()
    const dad = newId()
    await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: dad, guardian_name: 'Dad' })
    const d = await dose(ctx, kid, '00:01')
    await ctx.store.write('dose_occurrence', {
      id: d.id,
      person_id: kid,
      status: 'taken',
      taken_at: new Date().toISOString(),
      entered_by: dad,
      entered_via: 'guardian',
    })
    const got = (await ctx.store.doses(todayIso(), kid))[0]
    renderWith(<DoseCard dose={got} />, ctx, me, kid)
    expect((await screen.findByTestId('C2-answer')).textContent).toMatch(/Dad(이|가) 대신 적음/) // 설계 v4.0 2장 '엄마가 대신 적음'
  })
})

describe('D-054(R4) → 설계 v4.1 R-03 · 명세 2.6 연결 화면', () => {
  it('OG2: 이름 칸은 없고(OGM에서 받음) 6자리가 비면 이유 한 줄', async () => {
    renderWith(<InviteAccept onBack={vi.fn()} onDone={vi.fn()} onWaiting={vi.fn()} onNone={vi.fn()} />)
    expect(screen.queryByLabelText('부르는 말')).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: '연결하기' }))
    expect((await screen.findByText('6자리를 모두 넣어 주세요')).className).toContain('next-why')
  })
})

describe('D-058 나뉜 일정', () => {
  it('앞 일정(오늘까지)은 숨기고 새 일정은 내일부터', () => {
    const today = todayIso()
    const rows = currentSchedules(
      [
        { id: 'a', bundle_id: 'b', starts_date: addDays(today, -3), ends_date: today, fixed_time: '13:00' },
        { id: 'c', bundle_id: 'b', starts_date: addDays(today, 1), ends_date: null, fixed_time: '14:00' },
        { id: 'm', bundle_id: 'b', starts_date: addDays(today, -3), ends_date: null, slot: 'morning' },
        { id: 'x', bundle_id: 'b', starts_date: addDays(today, -9), ends_date: addDays(today, -1), slot: 'dinner' },
      ],
      today,
    )
    expect(rows.map((r) => r.id).sort()).toEqual(['c', 'm'])
    expect(rows.find((r) => r.id === 'c')!.from).toBe(addDays(today, 1))
  })
  it('그만 먹기(끝날만 있고 이어지는 일정 없음)는 끝날까지 보임', () => {
    const today = todayIso()
    const rows = currentSchedules(
      [{ id: 'a', bundle_id: 'b', starts_date: today, ends_date: addDays(today, 2) }],
      today,
    )
    expect(rows).toHaveLength(1)
  })
})

describe('I-032 오늘 정리 적힌 줄', () => {
  it('아이가 직접 적은 줄은 먹었어요 · 이름 직접', async () => {
    const { ctx, me, kid } = await family()
    const d = await dose(ctx, kid, '00:01')
    await ctx.store.write('dose_occurrence', {
      id: d.id,
      person_id: kid,
      local_date: todayIso(),
      status: 'taken',
      taken_at: new Date().toISOString(),
      entered_by: kid,
      entered_via: 'child_phone',
    })
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, kid)
    expect((await screen.findByTestId(`S8-done-${d.id}`)).textContent).toContain('먹었어요 · 하늘 직접')
  })
})

describe('R5(시험 지시문 v0.8)', () => {
  it('D-062: 그만 먹은 묶음의 약은 남은 양에서 빠짐', async () => {
    const { supply } = await import('../data/supply')
    const today = todayIso()
    const meds = [{ id: 'm', bundle_id: 'b', ends_date: addDays(today, 6) }]
    expect(supply(meds, [], today).left).toBe(7)
    expect(supply(meds, [], today, undefined, [{ id: 'b', status: 'ended' }]).left).toBeNull()
  })
  it('I-036: 색 7종 이름이 보임', async () => {
    const { Display } = await import('../screens/Display')
    renderWith(<Display onBack={vi.fn()} />)
    for (const v of ['apricot', 'record', 'forest', 'ocean', 'lavender', 'rose', 'milk'])
      expect(await screen.findByTestId(`X6-pal-${v}`)).toBeTruthy()
  })
})
