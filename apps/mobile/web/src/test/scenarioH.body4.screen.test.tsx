// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { newId, todayIso } from '../data/store'
import { PlaceList, SymptomRecord } from '../screens/Body'
import { SickCard, SickCardEdit } from '../screens/SickCard'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'
import { memoryPeople } from '../data/people'

/** 시나리오 연결 4차(아픈 곳 기록 S1 · 아픈 곳 목록 S9 · 아플 때 카드 S10 · 추이 R2): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const flush = (ms = 60) => act(async () => void (await settle(ms)))
const text = () => document.body.textContent ?? ''

describe('S1 기록하기 → 아플 때 카드', () => {
  const s1 = async (card?: string) => {
    const { ctx, me } = await selfCtx()
    const place = (await ctx.store.select('symptom_place', { person_id: me }, 'sort_order'))[0]
    if (card) await ctx.store.write('symptom_place', { id: place.id, sick_card: card })
    const onBack = vi.fn()
    renderWith(<SymptomRecord onBack={onBack} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me, me)
    await flush()
    await click(screen.getByText(String(place.name)))
    await click(screen.getByText('심함'))
    await click(screen.getByText('기록하기'))
    await flush()
    return { onBack }
  }
  it('UT-S1-15 · IT-R-060N: 아플 때 카드가 있는 곳을 기록하면 아플 때 카드(S10)가 열림', async () => {
    const { onBack } = await s1('열이 나면 해열제를 먹고 병원에 전화해요')
    expect(await screen.findByText(/아플 때 카드 ·/)).toBeTruthy()
    expect(text()).toContain('열이 나면 해열제를 먹고 병원에 전화해요')
    expect(onBack).not.toHaveBeenCalled()
  })
  it('UT-S1-16: 카드가 없는 곳을 기록하면 바로 뒤로', async () => {
    const { onBack } = await s1()
    await waitFor(() => expect(onBack).toHaveBeenCalled())
    expect(screen.queryByText(/아플 때 카드 ·/)).toBeNull()
  })
})

describe('S9 아픈 곳 목록 · S10 아플 때 카드', () => {
  it('UT-S9-06: 기록이 있는 곳도 목록에는 지우기가 없고 보이기만 끄면 숨김(기록은 그대로)', async () => {
    const { ctx, me } = await selfCtx()
    const first = (await ctx.store.select('symptom_place', { person_id: me }, 'sort_order'))[0]
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_id: first.id,
      place_name: String(first.name),
      severity: 3,
      severity_word: 'a3',
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
    })
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, me, me)
    await flush()
    expect(screen.queryByRole('button', { name: /지우기|삭제|빼기/ })).toBeNull()
    await click(screen.getAllByText('보이기')[0])
    await waitFor(async () =>
      expect((await ctx.store.select('symptom_place', { id: first.id }))[0].visible).toBe(false),
    )
    const place = (await ctx.store.select('symptom_place', { id: first.id }))[0]
    expect(place.deleted_at ?? null).toBeNull()
    expect((await ctx.store.select('symptom_record', { person_id: me })).filter((r) => !r.deleted_at)).toHaveLength(1)
  })
  it('UT-S9-07: 카드 → 안내 적기 → 저장 → 그 곳을 기록하면 카드가 보임', async () => {
    const { ctx, me } = await selfCtx()
    const first = (await ctx.store.select('symptom_place', { person_id: me }, 'sort_order'))[0]
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, me, me)
    await flush()
    expect(
      screen.getByText("'카드'에 병원에서 알려 준 안내를 적어 두면, 그 곳을 기록할 때 아플 때 카드가 보여요"),
    ).toBeTruthy()
    await click(screen.getAllByText('카드')[0])
    fireEvent.change(screen.getByLabelText('병원에서 알려 준 안내(병원 번호도 여기에)'), {
      target: { value: '37.5도 넘으면 연락' },
    })
    await click(screen.getByRole('button', { name: '저장' }))
    await waitFor(async () =>
      expect((await ctx.store.select('symptom_place', { id: first.id }))[0].sick_card).toBe('37.5도 넘으면 연락'),
    )
  })
  it('UT-S9-08: 보기만 가족은 중요 · 보이기 · 카드를 못 고침(안내가 보이고 칸이 잠김)', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    for (const l of await ctx.store.select('care_link', { person_id: kid, guardian_id: me }))
      await ctx.store.write('care_link', { id: l.id, permission: 'view' })
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, me, kid)
    await flush()
    expect(screen.getByTestId('S0-readonly').textContent).toBe('보기만이라 바꿀 수 없어요')
    expect(document.querySelector('fieldset')!.disabled).toBe(true)
  })
  it('UT-S10-02: 안내가 없는 카드를 열면 빈 안내', async () => {
    const { ctx, me } = await selfCtx()
    const place = (await ctx.store.select('symptom_place', { person_id: me }, 'sort_order'))[0]
    renderWith(<SickCard place={place} person={me} onClose={vi.fn()} />, ctx, me, me)
    await flush()
    expect(screen.getByText('아직 적은 안내가 없어요. 아픈 곳 목록에서 적을 수 있어요')).toBeTruthy()
  })
  it('UT-S10-05: 카드 고치기 시트 아래 안내', async () => {
    const { ctx, me } = await selfCtx()
    const place = (await ctx.store.select('symptom_place', { person_id: me }, 'sort_order'))[0]
    renderWith(<SickCardEdit place={place} onClose={vi.fn()} />, ctx, me, me)
    await flush()
    expect(screen.getByText('이 곳을 적으면 카드가 바로 보여요. 알림·잠금 화면에는 나오지 않아요')).toBeTruthy()
  })
})
