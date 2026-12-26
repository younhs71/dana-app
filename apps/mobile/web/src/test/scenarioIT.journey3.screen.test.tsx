// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { DayRecords } from '../screens/Body'
import { VisitEdit, VisitHome, VisitSheet } from '../screens/Visit'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 4차 통합(화면 여정 3: 진료): 앱·서버 코드는 그대로 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const visitAt = async (ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], person: string, date: string) => {
  const id = newId()
  await ctx.store.write('visit', { id, person_id: person, starts_at: `${date}T10:00:00+09:00` })
  return id
}

describe('IT-R 진료 메모', () => {
  it('IT-R-129E: 500자 메모 → 저장 → 진료 목록은 앞 24자 미리보기 → 다음 진료 한 장에는 줄을 바꿔 전부', async () => {
    const { ctx, me } = await selfCtx()
    const past = await visitAt(ctx, me, addDays(todayIso(), -5))
    await visitAt(ctx, me, addDays(todayIso(), 4))
    const memo = '물을 많이 마셔요 '.repeat(60).slice(0, 499) + '요'
    expect(memo).toHaveLength(500)
    const edit = renderWith(<VisitEdit visitId={past} onDone={vi.fn()} />, ctx, me, me)
    await settle()
    const box = screen.getByLabelText('진료 뒤 메모') as HTMLTextAreaElement
    expect(box.maxLength).toBe(500)
    await act(async () => {
      fireEvent.change(box, { target: { value: memo } })
    })
    await click(screen.getByRole('button', { name: '저장' }))
    await waitFor(async () => {
      const v = (await ctx.store.select('visit', { id: past }))[0]
      expect(String(v.memo)).toHaveLength(500)
    })
    edit.unmount()
    const list = renderWith(<VisitHome onBack={vi.fn()} edit={vi.fn()} sheet={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByText(memo.trim().slice(0, 24))).toBeTruthy()
    expect(document.body.textContent).not.toContain(memo.trim())
    list.unmount()
    const upcoming = (await ctx.store.select('visit', { person_id: me })).find((v) => v.id !== past)!
    renderWith(<VisitSheet visitId={String(upcoming.id)} onBack={vi.fn()} />, ctx, me, me)
    await settle()
    const card = screen.getByTestId('X9-prev-memo')
    expect(card.textContent).toContain(memo.trim())
    const p = card.querySelector('p') as HTMLElement
    expect(p.style.whiteSpace).toBe('pre-wrap')
    expect(p.style.overflowWrap).toBe('anywhere')
  })
})

describe('IT-R 지난 기록 고치기(R3)', () => {
  afterEach(() => vi.useRealTimers())
  async function r3() {
    // 자정 근처에 돌려도 +30분 칸이 있도록 시계를 한낮으로(날짜만 가짜, 타이머는 그대로)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(`${todayIso()}T12:00:00`))
    const { ctx, me } = await selfCtx()
    const id = newId()
    // 오늘 0시 0분에 시작한 기록(+30분을 눌러 볼 자리가 있도록)
    const started = new Date(`${todayIso()}T00:00:00`)
    await ctx.store.write('symptom_record', {
      id,
      person_id: me,
      place_id: newId(),
      place_name: '머리',
      severity: 2,
      severity_word: 'a2',
      started_at: started.toISOString(),
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
    })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await settle(80)
    await click(screen.getByRole('button', { name: '고치기' }))
    return { ctx, me, id }
  }
  it('IT-R-054N: 세기 · 시각을 고쳐 저장 → 기록이 바뀌고 줄에 "고침"이 붙는다(안 바꾸면 저장 못 함)', async () => {
    const { ctx, id } = await r3()
    const save = () => screen.getByRole('button', { name: '고친 대로 저장' }) as HTMLButtonElement
    expect(save().disabled).toBe(true)
    await click(screen.getByRole('button', { name: '4' }))
    await click(screen.getByRole('button', { name: '+30분' }))
    expect(save().disabled).toBe(false)
    await click(save())
    await waitFor(async () => {
      const r = (await ctx.store.select('symptom_record', { id }))[0]
      expect(r.severity).toBe(4)
      expect(new Date(String(r.started_at)).getHours() * 60 + new Date(String(r.started_at)).getMinutes()).toBe(30)
    })
    await settle(80)
    expect(document.body.textContent).toMatch(/직접 적음 · 고침/)
  })
  it('IT-R-055E: 지금보다 뒤 시각은 +30분이 막히고, 지우기는 한 번 더 묻고 "그대로 둘게요"면 안 지워진다', async () => {
    const { ctx, id } = await r3()
    const plus = () => screen.getByRole('button', { name: '+30분' }) as HTMLButtonElement
    for (let i = 0; i < 60 && !plus().disabled; i++) await click(plus())
    expect(plus().disabled).toBe(true)
    expect((screen.getByRole('button', { name: '고친 대로 저장' }) as HTMLButtonElement).disabled).toBe(false)
    await click(screen.getByRole('button', { name: '지우기' }))
    expect(screen.getByTestId('R3-remove-yes')).toBeTruthy()
    await click(screen.getByTestId('R3-remove-no'))
    await settle(30)
    expect((await ctx.store.select('symptom_record', { id }))[0].deleted_at ?? null).toBeNull()
  })
})

describe('IT-R 대신 적기 표시', () => {
  it('IT-R-076N: 보호자가 아이 대신 기록 → 지난 기록 줄 "엄마가 대신", 진료 한 장에 "적은 이 · 본인 n · 엄마가 대신 n"', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'none',
    })
    ctx.me.id = me
    // 아이 약 한 회차를 엄마가 대신 먹었어요로 적고, 아픈 곳도 엄마가 대신 적음
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: kid, kind: 'bundle', name: '묶음', status: 'active' })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: kid,
      bundle_id: b,
      slot: null,
      fixed_time: '00:00',
      starts_date: todayIso(),
      ends_date: null,
    })
    const d = (await ctx.store.doses(todayIso(), kid))[0]
    await ctx.store.answer(d.id, 'taken', { personId: kid })
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: kid,
      place_id: newId(),
      place_name: '배',
      severity: 2,
      severity_word: 'a2',
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'guardian',
    })
    const occ = (await ctx.store.select('dose_occurrence', { person_id: kid }))[0]
    expect(occ.entered_via).toBe('guardian')
    // 메모리 저장소의 '나'는 local이라, 엄마 폰에서 적은 것처럼 적은 이를 엄마로 맞춤
    await ctx.store.write('dose_occurrence', { id: occ.id, entered_by: me, entered_via: 'guardian' })
    const r1 = renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, kid)
    await settle(80)
    expect(document.body.textContent).toContain('엄마가 대신')
    r1.unmount()
    const id = await visitAt(ctx, kid, addDays(todayIso(), 3))
    renderWith(<VisitSheet visitId={id} onBack={vi.fn()} />, ctx, me, kid)
    await settle()
    expect(document.body.textContent).toContain('적은 이 · 본인 0 · 엄마가 대신 2')
  })
})
