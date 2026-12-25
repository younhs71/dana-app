// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createApi } from '../api/client'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { DayRecords, NightClose, SymptomRecord } from '../screens/Body'
import { DoseCard } from '../screens/Dose'
import { VisitHome } from '../screens/Visit'
import { makeCtx, renderWith } from './render'

/** 재시험 R3(시험 지시문 v0.5 · v0.6) 개발 쪽 화면 시험 */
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

async function schedule(ctx: ReturnType<typeof makeCtx>, person: string, at: string) {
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

describe('D-050 약 카드 답 말풍선', () => {
  it('아이가 답한 것은 왼쪽 · 이름, 내가 답한 것은 오른쪽', async () => {
    const { ctx, me, kid } = await family()
    const d = await schedule(ctx, kid, '00:01')
    // 아이 폰이 적은 줄(같은 저장소에 아이가 쓴 것처럼)
    await ctx.store.write('dose_occurrence', {
      id: d.id,
      person_id: kid,
      status: 'taken',
      taken_at: new Date().toISOString(),
      entered_by: kid,
      entered_via: 'child_phone',
    })
    const dose = (await ctx.store.doses(todayIso(), kid))[0]
    const r = renderWith(<DoseCard dose={dose} />, ctx, me)
    const bubble = await screen.findByTestId('C2-answer')
    expect(bubble.className).toBe('bubble')
    expect(bubble.textContent).toContain('하늘이 답함')
    r.unmount()
    await ctx.store.write('dose_occurrence', { id: d.id, entered_by: me, entered_via: 'guardian' })
    renderWith(<DoseCard dose={dose} />, ctx, me)
    expect((await screen.findByTestId('C2-answer')).className).toBe('bubble me')
  })
})

describe('S8 오늘 정리', () => {
  it('D-051: 고치기 시트는 흐린 줄 밖(화면 아래)에 한 번', async () => {
    const { ctx, me } = await solo()
    const d = await schedule(ctx, me, '00:01')
    await ctx.store.answer(d.id, 'taken', { personId: me })
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me)
    fireEvent.click(await screen.findByTestId('S8-fix-dose'))
    const sheet = await screen.findByRole('dialog', { name: '언제 먹었어요?' })
    expect(sheet.closest('.done-line')).toBeNull()
  })

  it('DEC-015: 아직 안 온 회차는 미등록(아직 안 옴) · 먹었어요 버튼 없음', async () => {
    const { ctx, me } = await family()
    const d = await schedule(ctx, me, '23:59')
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me)
    const line = await screen.findByTestId(`S8-notyet-${d.id}`)
    expect(line.textContent).toContain('미등록(아직 안 옴)')
    expect(screen.queryByRole('button', { name: '먹었어요' })).toBeNull()
  })

  it('I-031: 먹은 시각만 고치면 처음 적은 사람(아이)이 그대로', async () => {
    const { ctx, kid } = await family()
    const d = await schedule(ctx, kid, '00:01')
    await ctx.store.write('dose_occurrence', {
      id: d.id,
      person_id: kid,
      status: 'taken',
      taken_at: new Date().toISOString(),
      entered_by: kid,
      entered_via: 'child_phone',
    })
    const { takenAt } = await import('../screens/Dose')
    const dose = (await ctx.store.doses(todayIso(), kid))[0]
    await takenAt(ctx.store, dose, new Date(Date.now() - 60_000).toISOString(), kid)
    const row = (await ctx.store.select('dose_occurrence', { id: d.id }))[0]
    expect(row.entered_by).toBe(kid)
    expect(row.entered_via).toBe('child_phone')
  })
})

describe('R1 지난 기록', () => {
  it('DEC-015: 아직 안 온 회차 줄은 미등록(아직 안 옴)', async () => {
    const { ctx, me } = await family()
    await schedule(ctx, me, '23:59')
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    expect((await screen.findAllByText('미등록(아직 안 옴)')).length).toBe(1)
  })
})

describe('D-1225-02 S1 얼마나 오래(D-053 대체)', () => {
  it("손대지 않으면 '잠깐'(5분) — 곳 기본값 30분으로 채우지 않음", async () => {
    const { ctx, me } = await solo()
    await ctx.store.write('symptom_place', {
      id: newId(),
      person_id: me,
      name: '시험곳',
      sort_order: 99,
      default_duration_min: 30,
    })
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me)
    fireEvent.click(await screen.findByRole('button', { name: '시험곳' }))
    const scale = document.querySelector('.scale button, .level5 button') as HTMLButtonElement
    fireEvent.click(scale)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '기록하기' }))
    })
    const rec = (await ctx.store.select('symptom_record', { person_id: me }))[0]
    expect(rec.duration_min).toBe(5)
    expect(rec.duration_unknown).toBe(false)
  })
})

describe('X2 진료(더보기 안, 아래 탭 5칸에는 없음)', () => {
  it('‹ 있고 아래 탭 없음', async () => {
    const { ctx, me } = await family()
    renderWith(<VisitHome onBack={vi.fn()} edit={vi.fn()} sheet={vi.fn()} />, ctx, me)
    expect(await screen.findByLabelText('뒤로')).toBeTruthy()
    expect(screen.queryByTestId('tab-X1')).toBeNull()
  })
})

describe('D-054 서버 응답이 없을 때', () => {
  it('정해진 시간이 지나면 끊는다(연결 안내로)', async () => {
    const hang = (_u: string, init: RequestInit) =>
      new Promise<{ status: number; text(): Promise<string> }>((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
    const call = createApi('http://x', async () => ({ token: null, appHeader: 't' }), hang)
    await expect(call({ method: 'POST', path: '/v1/invites/accept', timeoutMs: 20 })).rejects.toThrow('aborted')
  })
})

describe('D-056 시각 이후 모두', () => {
  it('오늘 이미 적은 회차가 있으면 일정을 나눠 오늘 기록은 원래 시각 그대로', async () => {
    const { BundleEdit } = await import('../screens/Meds')
    const { ctx, me } = await solo()
    const d = await schedule(ctx, me, '00:01')
    await ctx.store.answer(d.id, 'taken', { personId: me })
    renderWith(<BundleEdit bundleId={d.bundleId} onBack={vi.fn()} />, ctx, me)
    // TP1 시각 고르기: 시각 칸 → 휠 오후 · 2시 · 0분 → 정하기(00:01 → 14:00)
    fireEvent.click(await screen.findByTestId(`M7-time-${d.scheduleId}`))
    fireEvent.click(screen.getByTestId('TP1-오전 오후-pm'))
    fireEvent.click(screen.getByTestId('TP1-시-2'))
    fireEvent.click(screen.getByTestId('TP1-분-0'))
    fireEvent.click(screen.getByTestId('TP1-ok'))
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: '이후 모두' }))
    })
    const today = (await ctx.store.doses(todayIso(), me)).find((x) => x.id === d.id)!
    expect(today.plannedAt.slice(11, 16)).toBe('00:01')
    const all = await ctx.store.select('dose_schedule', { bundle_id: d.bundleId })
    expect(all).toHaveLength(2)
    expect(all.find((x) => x.id === d.scheduleId)!.ends_date).toBe(todayIso())
    expect(all.find((x) => x.id !== d.scheduleId)!.fixed_time).toBe('14:00')
  })
})
