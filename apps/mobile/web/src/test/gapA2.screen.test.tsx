// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { NightClose } from '../screens/Body'
import { sendGroups } from '../screens/Kid'
import { SEND_DEFAULT } from '../screens/KidSettings'
import { BundleEdit, PrnTake } from '../screens/Meds'
import { makeCtx, renderWith } from './render'

async function meCtx() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me }
}

describe('K4p · K10 보낼 말 묶음(B5 v4.5)', () => {
  it('기본 문구는 마음 · 지금 나는 · 엄마에게 세 묶음 4개씩, 묶음 없는 옛 말은 마음, 넘치면 4개까지', () => {
    const rows = [...SEND_DEFAULT.map((text) => ({ text })), { text: '학교 끝났어요' }]
    const g = sendGroups(rows, '엄마')
    expect(g.map((x) => x.name)).toEqual(['마음', '지금 나는', '엄마에게'])
    expect(g.map((x) => x.texts.length)).toEqual([4, 4, 4])
    const mine = sendGroups([{ text: '학교 끝났어요', grp: 'now' }], '엄마')
    expect(mine[1].texts).toEqual(['학교 끝났어요'])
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
      starts_date: todayIso(),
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
    expect(row.ends_date).toBe(todayIso())
    expect(addDays(String(row.ends_date), 1)).toBe(addDays(todayIso(), 1))
    expect(await screen.findByTestId('M7-until')).toBeTruthy()
  })
})

describe('t1312 3.3 재시험 확인(개발 쪽 재현)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('UT-M8-04 M8 · M8c(B3, 와이어프레임 B4 v4.5): 간격 안에서 지금 먹었어요 → 한 번 더 볼게요(막지 않음)', async () => {
    // 현재 시각이 자정 직후면 '한 시간 전'이 어제가 되어 깨지므로 낮으로 고정한다(Date만, 타이머는 그대로)
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-18T03:00:00Z') })
    const { ctx, me } = await meCtx()
    const m = newId()
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: 'b', name: '약A', is_prn: true })
    await ctx.store.write('prn_rule', { id: newId(), person_id: me, medication_id: m, interval_hint_min: 240 })
    await ctx.store.write('prn_dose', {
      id: newId(),
      person_id: me,
      medication_id: m,
      taken_at: new Date(Date.now() - 60 * 60_000).toISOString(),
    })
    renderWith(<PrnTake onBack={vi.fn()} addPrn={vi.fn()} />, ctx, me)
    expect((await screen.findByTestId('M8-med')).textContent).toContain('4시간 간격')
    await act(async () => {
      fireEvent.click(screen.getByTestId('M8-take'))
    })
    expect(screen.getByTestId('M8c-why').textContent).toContain('1시간 0분 전')
    // A-1 재결정(12/13): 와이어프레임 원본대로 빨강 경고 칸
    expect(screen.getByTestId('M8c-why').className).toContain('danger-box')
    await act(async () => {
      fireEvent.click(screen.getByTestId('M8c-yes'))
    })
    expect(await ctx.store.select('prn_dose', { person_id: me })).toHaveLength(2)
  })

  it('D-046 밤 정리: 먹었어요 기록이 있으면 흐린 줄 + 고치기', async () => {
    const { ctx, me } = await meCtx()
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음', status: 'active' })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: me,
      bundle_id: b,
      slot: null,
      fixed_time: '00:01',
      starts_date: todayIso(),
      ends_date: null,
    })
    const d = (await ctx.store.doses(todayIso(), me))[0]
    await ctx.store.answer(d.id, 'taken', { personId: me })
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me)
    expect(await screen.findByTestId('S8-fix-dose')).toBeTruthy()
  })
})
