// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { PlaceList, SymptomRecord } from '../screens/Body'
import { PrnTake } from '../screens/Meds'
import { PauseBand, PauseSheet } from '../screens/Pause'
import { memoryPeople } from '../data/people'
import { renderWith, OFF } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 단위 자동 시험 2차(아픈 곳 기록 S1 · 아픈 곳 목록 S9 · 필요할 때 약 M8 · 알림 쉬기 M10) */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const flush = () =>
  act(async () => {
    await settle()
  })
const recordBtn = () => screen.getByText('기록하기') as HTMLButtonElement

async function s1(opts: { onBack?: () => void; onImportant?: () => void; editList?: () => void } = {}) {
  const { ctx, me } = await selfCtx()
  const onBack = opts.onBack ?? vi.fn()
  renderWith(
    <SymptomRecord onBack={onBack} onImportant={opts.onImportant ?? vi.fn()} editList={opts.editList ?? vi.fn()} />,
    ctx,
    me,
    me,
  )
  await flush()
  return { ctx, me, onBack }
}

describe('S1 아픈 곳 기록 (2차)', () => {
  it('UT-S1-04 · IT-R-120E: 세기만 고름 → 기록하기 비활성', async () => {
    await s1()
    await click(screen.getByText('심함'))
    expect(recordBtn().matches(OFF)).toBe(true)
  })
  it('UT-S1-06: 세기는 5단계(1 약함 ~ 5 극심)', async () => {
    await s1()
    for (const w of ['약함', '중간', '심함', '매우 심함', '극심']) expect(screen.getByText(w)).toBeTruthy()
    expect(document.querySelectorAll('.level5 button')).toHaveLength(5)
  })
  it('UT-S1-07: 아이(어린이 세기) → 조금·많이·아주 많이(1·3·5)', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('person', { id: me, severity_scale: 'child3' })
    const r = renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me, me)
    await flush()
    expect(r.getByText('조금')).toBeTruthy()
    expect(r.getByText('아주 많이')).toBeTruthy()
    await click(r.getByText('머리'))
    await click(r.getByText('아주 많이'))
    await click(recordBtn())
    await waitFor(async () => expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1))
    expect((await ctx.store.select('symptom_record', { person_id: me }))[0].severity).toBe(5)
  })
  it('UT-S1-08 · UT-ELD-CMN-09: 전에 3칸으로 정해진 어르신도 5단계로 고른다(명세 v4.84 ②)', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('person', { id: me, severity_scale: 'elder3' })
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me, me)
    await flush()
    for (const w of ['약함', '중간', '심함', '매우 심함', '극심']) expect(screen.getByText(w)).toBeTruthy()
    expect(screen.queryByText('꽤')).toBeNull()
    await click(screen.getByText('머리'))
    await click(screen.getByText('매우 심함'))
    await click(recordBtn())
    await waitFor(async () => expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1))
    const saved = (await ctx.store.select('symptom_record', { person_id: me }))[0]
    expect([saved.severity, saved.severity_word]).toEqual([4, 'a4'])
  })
  it('UT-S1-09: 언제부터 "3시간 전" → 시작 시각 = 지금 − 3시간', async () => {
    const { ctx, me } = await s1()
    await click(screen.getByText('머리'))
    await click(screen.getByText('심함'))
    await click(screen.getByText('3시간 전'))
    const t0 = Date.now()
    await click(recordBtn())
    await waitFor(async () => expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1))
    const at = Date.parse(String((await ctx.store.select('symptom_record', { person_id: me }))[0].started_at))
    expect(Math.abs(t0 - at - 180 * 60_000)).toBeLessThan(5_000)
  })
  it('UT-S1-10: 처음 고른 것은 지금 · 잠깐, "3시간" → 180분, "오늘 아침" · "아직 아파요"는 없음', async () => {
    const { ctx, me } = await s1()
    await click(screen.getByText('머리'))
    await click(screen.getByText('심함'))
    expect(screen.getByRole('button', { name: '지금' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '잠깐' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByText('오늘 아침')).toBeNull()
    expect(screen.queryByText('아직 아파요')).toBeNull()
    await click(screen.getByRole('button', { name: '3시간 전' })) // 시작부터 지금까지보다 긴 칸은 못 누름
    await click(screen.getByRole('button', { name: '3시간' }))
    await click(recordBtn())
    await waitFor(async () => expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1))
    const r = (await ctx.store.select('symptom_record', { person_id: me }))[0]
    expect(r.duration_min).toBe(180)
    expect(r.duration_unknown).toBe(false)
  })
  it('UT-S1-11: 보호자 폰에서 저장 → 대신 적은 기록(entered_via=guardian)', async () => {
    const { ctx, me } = await selfCtx()
    const kid = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '아이',
      birth_year: 2018,
      relation: 'child',
      phone_kind: 'child',
    })
    ctx.me.id = me
    await ctx.store.write('care_link', { id: 'l1', person_id: kid, guardian_id: me, permission: 'manage' })
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me, kid)
    await flush()
    await click(screen.getAllByText('머리')[0])
    const lv = document.querySelectorAll('.level5 button, .scale button')
    await click(lv[2] as HTMLElement)
    await click(recordBtn())
    await waitFor(async () => expect(await ctx.store.select('symptom_record', { person_id: kid })).toHaveLength(1))
    expect((await ctx.store.select('symptom_record', { person_id: kid }))[0].entered_via).toBe('guardian')
  })
  it('UT-S1-13 UT-S1-14: 중요 곳은 세기 없이도 "중요 증상으로 기록하기"가 켜져 있고, 누르면 S3로', async () => {
    const { ctx, me } = await selfCtx()
    const place = (await ctx.store.select('symptom_place', { person_id: me })).find((p) => p.name === '머리')!
    await ctx.store.write('symptom_place', { id: place.id, important: true })
    const onImportant = vi.fn()
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={onImportant} editList={vi.fn()} />, ctx, me, me)
    await flush()
    await click(screen.getByText('머리'))
    const btn = await screen.findByTestId('S1-important')
    expect((btn as HTMLButtonElement).disabled).toBe(false)
    await click(btn)
    await waitFor(() => expect(onImportant).toHaveBeenCalled())
    expect((await ctx.store.select('symptom_record', { person_id: me }))[0].severity ?? null).toBeNull()
  })
  it('UT-S1-17: 아픈 곳 목록 고치기 → S9로', async () => {
    const editList = vi.fn()
    await s1({ editList })
    await click(screen.getByText('아픈 곳 목록 고치기'))
    expect(editList).toHaveBeenCalled()
  })
})

describe('S9 아픈 곳 목록 (2차)', () => {
  async function s9() {
    const { ctx, me } = await selfCtx()
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, me, me)
    await flush()
    return { ctx, me }
  }
  it('UT-S9-02: 빈 이름 → 더하기 비활성', async () => {
    await s9()
    expect((screen.getByTestId('S0-add') as HTMLButtonElement).disabled).toBe(true)
  })
  it('UT-S9-04: 중요 칩 → 켜고 끔(S1 타일에 "중요")', async () => {
    const { ctx, me } = await s9()
    const first = (await ctx.store.select('symptom_place', { person_id: me }, 'sort_order'))[0]
    await click(screen.getAllByText('중요')[0])
    await waitFor(async () =>
      expect((await ctx.store.select('symptom_place', { id: first.id }))[0].important).toBe(true),
    )
    await click(screen.getAllByText('중요')[0])
    await waitFor(async () =>
      expect((await ctx.store.select('symptom_place', { id: first.id }))[0].important).toBe(false),
    )
  })
  it('UT-S9-05: 보이기 끔 → S1에서 숨김, 지난 기록은 그대로', async () => {
    const { ctx, me } = await s9()
    const first = (await ctx.store.select('symptom_place', { person_id: me }, 'sort_order'))[0]
    const name = String(first.name)
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_id: first.id,
      place_name: name,
      severity: 3,
      severity_word: 'a3',
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
    })
    await click(screen.getAllByText('보이기')[0])
    await waitFor(async () =>
      expect((await ctx.store.select('symptom_place', { id: first.id }))[0].visible).toBe(false),
    )
    expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1)
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me, me)
    await flush()
    expect(document.querySelector('.tiles')?.textContent ?? '').not.toContain(name)
  })
})

describe('M8 필요할 때 약 (2차)', () => {
  async function prn(takenMinAgo: number | null) {
    const { ctx, me } = await selfCtx()
    const m = newId()
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: 'b', name: '약A', is_prn: true })
    await ctx.store.write('prn_rule', {
      id: newId(),
      person_id: me,
      medication_id: m,
      max_per_day: 4,
      interval_hint_min: 360,
    })
    if (takenMinAgo !== null)
      await ctx.store.write('prn_dose', {
        id: newId(),
        person_id: me,
        medication_id: m,
        taken_at: new Date(Date.now() - takenMinAgo * 60_000).toISOString(),
        entered_by: me,
        entered_via: 'self',
      })
    return { ctx, me }
  }
  it('UT-M8-02: 적어 둔 약이 없으면 빈 상태 + "필요할 때 약 넣기"', async () => {
    const { ctx, me } = await selfCtx()
    const addPrn = vi.fn()
    renderWith(<PrnTake onBack={vi.fn()} addPrn={addPrn} />, ctx, me, me)
    expect(await screen.findByText('적어 둔 필요할 때 약이 없어요')).toBeTruthy()
    await click(screen.getByText('필요할 때 약 넣기'))
    expect(addPrn).toHaveBeenCalled()
  })
  // 간격(6시간) 안에서 누르면 한 번 더 묻는 시트 — 한밤 시계 경계를 피하려고 5분 전 기록으로 둔다
  it('UT-M8-05 · UT-M8-08 · IT-R-014E: 간격 안에서 지금 먹었어요 → 한 번 더 묻는 시트에 간격 안내', async () => {
    const { ctx, me } = await prn(5)
    renderWith(<PrnTake onBack={vi.fn()} addPrn={vi.fn()} />, ctx, me, me)
    await click(await screen.findByTestId('M8-take'))
    expect((await screen.findByTestId('M8c-why')).textContent).toMatch(/적어 둔 간격은 6시간/)
    expect(await ctx.store.select('prn_dose', { person_id: me })).toHaveLength(1)
  })
  it('UT-M8-06 · IT-R-014E: 그래도 먹었다고 적기 → 기록됨', async () => {
    const { ctx, me } = await prn(5)
    renderWith(<PrnTake onBack={vi.fn()} addPrn={vi.fn()} />, ctx, me, me)
    await click(await screen.findByTestId('M8-take'))
    await click(await screen.findByTestId('M8c-yes'))
    await waitFor(async () => expect(await ctx.store.select('prn_dose', { person_id: me })).toHaveLength(2))
  })
  it('UT-M8-07 · IT-R-014E: 안 적을게요 → 기록 안 됨', async () => {
    const { ctx, me } = await prn(5)
    renderWith(<PrnTake onBack={vi.fn()} addPrn={vi.fn()} />, ctx, me, me)
    await click(await screen.findByTestId('M8-take'))
    await click(await screen.findByTestId('M8c-no'))
    await flush()
    expect(await ctx.store.select('prn_dose', { person_id: me })).toHaveLength(1)
  })
  it('UT-M8-09: 보호자 폰에서 기록 → entered_via=guardian', async () => {
    const { ctx, me } = await selfCtx()
    const kid = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '아이',
      birth_year: 2018,
      relation: 'child',
      phone_kind: 'child',
    })
    ctx.me.id = me
    await ctx.store.write('medication', { id: newId(), person_id: kid, bundle_id: 'b', name: '약B', is_prn: true })
    renderWith(<PrnTake onBack={vi.fn()} addPrn={vi.fn()} />, ctx, me, kid)
    await click(await screen.findByTestId('M8-take'))
    await waitFor(async () => expect(await ctx.store.select('prn_dose', { person_id: kid })).toHaveLength(1))
    expect((await ctx.store.select('prn_dose', { person_id: kid }))[0].entered_via).toBe('guardian')
  })
})

describe('M10 알림 쉬기 (2차 · 와이어프레임 B4 "내일 아침까지" 한 가지)', () => {
  it('UT-M10-02: 기간은 "내일 아침까지"가 기본으로 골라져 있어 쉬기 시작이 켜져 있다', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<PauseSheet person={me} onClose={vi.fn()} />, ctx, me, me)
    expect(screen.getByText('내일 아침까지').getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByText('쉬기 시작') as HTMLButtonElement).disabled).toBe(false)
  })
  it('UT-M10-03: 쉬기 시작 → "m월 d일까지 알림이 오지 않아요" 안내, 내 약 위 띠', async () => {
    const { ctx, me } = await selfCtx()
    const onClose = vi.fn()
    const r = renderWith(<PauseSheet person={me} onClose={onClose} />, ctx, me, me)
    expect(screen.getByText(/\d+월 \d+일까지 알림이 오지 않아요/)).toBeTruthy()
    await click(screen.getByText('쉬기 시작'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const rows = await ctx.store.select('med_pause', { person_id: me })
    expect(rows).toHaveLength(1)
    expect(String(rows[0].ends_date) >= addDays(todayIso(), 0)).toBe(true)
    r.unmount()
    renderWith(<PauseBand person={me} />, ctx, me, me)
    expect((await screen.findByText(/모든 약 알림 쉬는 중/)).textContent).toMatch(/\d+월 \d+일\s*까지/)
  })
})
