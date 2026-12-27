// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { newId, todayIso } from '../data/store'
import { ImportantTimer, NightClose, ongoingTimer, PlaceList, SymptomRecord } from '../screens/Body'
import { renderWith, OFF } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 단위 자동 시험(아픈 곳 기록 S1 · 중요 증상 S3 · 아픈 곳 목록 S9 · 밤 정리 S8) */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const rec = (n: string) => screen.getByText(n)
const recordBtn = () => screen.getByText('기록하기') as HTMLButtonElement

async function s1(onBack = vi.fn(), onImportant = vi.fn()) {
  const { ctx, me } = await selfCtx()
  const r = renderWith(<SymptomRecord onBack={onBack} onImportant={onImportant} editList={vi.fn()} />, ctx, me, me)
  await act(async () => {
    await settle()
  })
  return { ...r, ctx, me, onBack, onImportant }
}

describe('S1 아픈 곳 기록', () => {
  it('UT-S1-02: 아무것도 안 고름 → 기록하기 비활성', async () => {
    await s1()
    expect(recordBtn().matches(OFF)).toBe(true)
  })
  it('UT-S1-03 · IT-R-120E: 곳만 고름 → 비활성', async () => {
    await s1()
    await click(rec('머리'))
    expect(recordBtn().matches(OFF)).toBe(true)
  })
  it('UT-S1-05: 머리 → 3 보통 → 기록하기(탭 3번) → 저장되고 뒤로', async () => {
    const { ctx, me, onBack } = await s1()
    await click(rec('머리'))
    await click(rec('심함'))
    expect(recordBtn().disabled).toBe(false)
    await click(recordBtn())
    await waitFor(() => expect(onBack).toHaveBeenCalled())
    const rows = await ctx.store.select('symptom_record', { person_id: me })
    expect(rows).toHaveLength(1)
    expect(rows[0].place_name).toBe('머리')
    expect(rows[0].severity).toBe(3)
  })
  it('D-1226-33: 폰에 못 적으면(저장 공간 가득) 안내하고 시트에 남음, 다시 누르면 저장', async () => {
    const onBack = vi.fn()
    const { ctx, me } = await s1(onBack)
    const write = ctx.store.write.bind(ctx.store)
    const spy = vi.spyOn(ctx.store, 'write').mockRejectedValueOnce(new Error('database or disk is full'))
    await click(rec('머리'))
    await click(rec('심함'))
    await act(async () => {
      fireEvent.click(recordBtn())
      await settle()
    })
    expect(screen.getByTestId('S1-save-fail').textContent).toContain('저장하지 못했어요')
    expect(onBack).not.toHaveBeenCalled()
    spy.mockImplementation(write)
    await act(async () => {
      fireEvent.click(recordBtn())
      await settle()
    })
    expect(onBack).toHaveBeenCalled()
    expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1)
  })

  it('UT-S1-12: 중요 곳을 고르면 "…는 중요 증상이에요" 버튼이 나오고, 누르면 시간 재기(S3)로', async () => {
    const { ctx, me } = await selfCtx()
    const place = (await ctx.store.select('symptom_place', { person_id: me })).find((p) => p.name === '머리')!
    await ctx.store.write('symptom_place', { id: place.id, important: true })
    const onImportant = vi.fn()
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={onImportant} editList={vi.fn()} />, ctx, me, me)
    await act(async () => {
      await settle()
    })
    await click(rec('머리'))
    const btn = await screen.findByTestId('S1-important')
    expect(btn.textContent).toMatch(/머리는 중요 증상이에요/)
    await click(btn)
    await waitFor(() => expect(onImportant).toHaveBeenCalled())
    const rows = await ctx.store.select('symptom_record', { person_id: me })
    expect(rows[0].timer_started_at).toBeTruthy()
  })
  it('UT-S1-18: 기록하기 → 폰(로컬 저장소)에 먼저 쓰고 동기화는 따로', async () => {
    const { ctx, me } = await s1()
    const sync = vi.spyOn(ctx.store, 'sync')
    await click(rec('배'))
    await click(rec('중간'))
    await click(recordBtn())
    await waitFor(async () => expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1))
    expect(sync).not.toHaveBeenCalled()
  })
})

async function importantRec(minAgo = 5) {
  const { ctx, me } = await selfCtx()
  const id = newId()
  await ctx.store.write('symptom_record', {
    id,
    person_id: me,
    place_id: newId(),
    place_name: '머리',
    severity: 5,
    severity_word: 'a5',
    started_at: new Date(Date.now() - minAgo * 60_000).toISOString(),
    timer_started_at: new Date(Date.now() - minAgo * 60_000).toISOString(),
    local_date: todayIso(),
    entered_by: me,
    entered_via: 'self',
  })
  return { ctx, me, id }
}

describe('S3 중요 증상', () => {
  it('UT-S3-02: 앱을 껐다 켜도 끝나지 않은 시간 재기가 시작 시각 기준으로 이어진다', async () => {
    const { ctx, id } = await importantRec(5)
    const found = await ongoingTimer(ctx.store)
    expect(found?.id).toBe(id)
    renderWith(<ImportantTimer recordId={id} onDone={vi.fn()} />, ctx, ctx.me.id, ctx.me.id)
    await act(async () => {
      await settle(60)
    })
    expect(document.querySelector('.big-time')?.textContent).toMatch(/^0[45]:\d\d$/)
  })
  it('UT-S3-04: 끝났어요 → 걸린 시간이 기록에 남는다', async () => {
    const { ctx, id } = await importantRec(7)
    const onDone = vi.fn()
    renderWith(<ImportantTimer recordId={id} onDone={onDone} />, ctx, ctx.me.id, ctx.me.id)
    await act(async () => {
      await settle(60)
    })
    await click(screen.getByTestId('S3-done'))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const r = (await ctx.store.select('symptom_record', { id }))[0]
    expect(r.duration_min).toBeGreaterThanOrEqual(7)
  })
})

describe('S9 아픈 곳 목록 · S8 밤 정리', () => {
  it('UT-S9-03: "무릎"을 쓰고 더하기 → 목록과 S1 타일에 생긴다', async () => {
    const { ctx, me } = await selfCtx()
    const r = renderWith(<PlaceList onBack={vi.fn()} />, ctx, me, me)
    await act(async () => {
      await settle()
    })
    fireEvent.change(screen.getByLabelText('새 아픈 곳'), { target: { value: '무릎' } })
    await click(screen.getByTestId('S0-add'))
    await waitFor(() => expect(screen.getAllByText('무릎').length).toBeGreaterThan(0))
    r.unmount()
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me, me)
    expect(await screen.findByText('무릎')).toBeTruthy()
  })
  it('UT-S8-05: 아픈 곳 없었어요 → 증상 없음 기록(안 적은 날과 구분)', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await act(async () => {
      await settle()
    })
    expect(await ctx.store.select('no_symptom_day', { person_id: me })).toHaveLength(0)
    await click(screen.getAllByTestId('S8-no-pain')[0])
    await waitFor(async () => {
      const rows = await ctx.store.select('no_symptom_day', { person_id: me, local_date: todayIso() })
      expect(rows).toHaveLength(1)
    })
    expect(screen.getAllByTestId('S8-no-pain')[0].getAttribute('aria-pressed')).toBe('true')
  })
})
