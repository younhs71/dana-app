// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MedNew } from '../screens/MedNew'
import { TakenTimeSheet } from '../screens/Dose'
import { MedHistory, TimeEdit } from '../screens/MedEdit'
import { addDays } from '../app/time'
import { todayIso } from '../data/store'
import { makeCtx, phoneBack, renderWith } from './render'

/** B3(개발계획서 v4.1): 새 약 등록 MN 흐름 — 직접 입력으로 끝까지(사진 없이) */
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}

describe('B3 새 약 등록', () => {
  it('IT-R-020E: MN1 → MNA1 직접 입력(약 찾기 결과 없음: 적은 이름 그대로) → MN31 → MN7 → MN34 → MN8 → MN9, 표에 같은 칸 일정 하나', async () => {
    const ctx = makeCtx()
    const done = vi.fn()
    renderWith(<MedNew onBack={vi.fn()} onDone={done} />, ctx, 'p1', 'p1')
    expect(screen.getByTestId('screen-MN1')).toBeTruthy()
    await tap('MN1-manual')
    expect(document.activeElement).toBe(document.querySelector('[data-testid="MNA1-name"]')) // 화면명세 2.6: 열리면 바로 커서
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
    expect(screen.queryByText('약 목록에서 찾은 후보')).toBeNull()
    await tap('MNA1-slot-morning')
    await tap('MNA1-slot-dinner')
    await tap('MNA1-next-med')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'B약' } })
    await tap('MNA1-same')
    await tap('MNA1-done')
    expect(screen.getByTestId('screen-MN31')).toBeTruthy()
    expect(screen.getAllByTestId('MN31-cell')).toHaveLength(2)
    await tap('MN31-save')
    expect(screen.getByTestId('screen-MN7')).toBeTruthy()
    await tap('MN7-next')
    expect(screen.getByTestId('screen-MN34')).toBeTruthy()
    await tap('MN34-save')
    expect(screen.getByTestId('screen-MN8')).toBeTruthy()
    await tap('MN8-agree')
    expect(await screen.findByTestId('screen-MN9')).toBeTruthy()
    const meds = await ctx.store.select('medication', { person_id: 'p1' })
    expect(meds.map((m) => m.name).sort()).toEqual(['A약', 'B약'])
    const sch = await ctx.store.select('dose_schedule', { person_id: 'p1' })
    expect(sch).toHaveLength(2)
    expect(await ctx.store.select('schedule_item', { person_id: 'p1' })).toHaveLength(4)
    const life = await ctx.store.select('life_time', { person_id: 'p1' })
    expect(life.some((l) => l.slot === 'before_breakfast')).toBe(true)
    await tap('MN9-meds')
    expect(done).toHaveBeenCalled()
  })

  it.each([
    ['아침 = 점심 10:10, 점심 약', '10:10', 'lunch'],
    ['아침 10:10 · 점심 10:20, 아침 약', '10:20', 'morning'],
  ])('IT-MN9-CR08 생활 시간을 늦게 바꾼 사람도 첫날 약이 오늘부터: %s', async (_, lunch, slot) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 10, 5) })
    try {
      const ctx = makeCtx()
      await ctx.store.write('life_time', { id: 'l1', person_id: 'p1', slot: 'morning', at_time: '10:10' })
      await ctx.store.write('life_time', { id: 'l2', person_id: 'p1', slot: 'lunch', at_time: lunch })
      renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, 'p1', 'p1')
      await act(async () => {})
      await tap('MN1-manual')
      fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
      await tap(`MNA1-slot-${slot}`)
      await tap('MNA1-done')
      await tap('MN31-save')
      if (screen.queryByTestId('MN7-next')) await tap('MN7-next')
      await tap('MN34-save')
      if (screen.queryByTestId('MN8-agree')) await tap('MN8-agree')
      const done = await screen.findByTestId('screen-MN9')
      expect(done.textContent).toContain('오늘 오전 10:10')
      const [s] = await ctx.store.select('dose_schedule', { person_id: 'p1' })
      expect(s.starts_date).toBe('2026-12-28')
    } finally {
      vi.useRealTimers()
    }
  })

  it('UT-MN31-B1 D-B3-09·11: 고친 뒤 뒤로 가면 확인 창 · 폰 뒤로는 창만 닫음 · 안 고치면 바로 나감', async () => {
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
    await tap('MN1-manual')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
    await tap('MNA1-slot-morning')
    await tap('MNA1-slot-dinner')
    await tap('MNA1-done')
    expect(screen.getByTestId('screen-MN31')).toBeTruthy()
    // 안 고쳤으면 확인 없이 뒤로
    await act(async () => {
      phoneBack()
    })
    expect(screen.queryByTestId('screen-MN31')).toBeNull()
    await tap('MNA1-done')
    // 빼기로 고친 뒤 뒤로 → 확인 창
    await act(async () => {
      fireEvent.click(screen.getAllByText('빼기')[0])
    })
    await act(async () => {
      phoneBack()
    })
    expect(screen.getByTestId('MN-leave')).toBeTruthy()
    // 폰 뒤로 = 창만 닫음
    await act(async () => {
      phoneBack()
    })
    expect(screen.queryByTestId('MN-leave')).toBeNull()
    expect(screen.getByTestId('screen-MN31')).toBeTruthy()
    await act(async () => {
      phoneBack()
    })
    await tap('MN-leave-go')
    expect(screen.queryByTestId('screen-MN31')).toBeNull()
  })

  it('SC04(희성님 12/13): 다른 약봉투를 먹는 중일 때만 MN9 뒤 대화방에 새 약은 언제부터 카드', async () => {
    const ctx = makeCtx()
    await ctx.store.write('chat_room', { id: 'r1', person_id: 'p1', kind: 'yeonami' })
    await ctx.store.write('scenario_def', {
      id: 'd4',
      code: 'SC04',
      priority: 4,
      enabled: true,
      bypass_quiet: true,
      text: '새 약은 언제부터 먹나요?',
      buttons: [{ label: '오늘 저녁부터', action: 'pick_start_date', arg: 'tonight' }],
    })
    const register = async (name: string) => {
      renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, 'p1', 'p1')
      await tap('MN1-manual')
      fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: name } })
      await tap('MNA1-slot-morning')
      await tap('MNA1-done')
      await tap('MN31-save')
      if (screen.queryByTestId('MN7-next')) await tap('MN7-next')
      await tap('MN34-save')
      if (screen.queryByTestId('MN8-agree')) await tap('MN8-agree')
      await screen.findByTestId('screen-MN9')
      cleanup()
    }
    const sc04 = async () =>
      (await ctx.store.select('chat_message', { person_id: 'p1' })).filter((m) => m.scenario_code === 'SC04')
    await register('A약') // 처음 약봉투: 먹는 약봉투가 없으니 카드 없음
    expect(await sc04()).toHaveLength(0)
    await register('C약') // 먹는 중에 새 약봉투 → 카드 하나
    const cards = await sc04()
    expect(cards).toHaveLength(1)
    expect(String(cards[0].subject_key)).toContain('SC04:')
  })
})

describe('B3 C10 먹은 시각', () => {
  it('UT-C10-05 · IT-R-043N: 5분 전을 고르면 한 줄이 바뀌고, 이 시각으로 기록 → 그 시각', async () => {
    const now = new Date(2026, 11, 7, 8, 31)
    const onPick = vi.fn()
    const dose = {
      id: 'o',
      scheduleId: 's',
      bundleId: 'b',
      slot: 'morning',
      plannedAt: '2026-12-07T08:30:00',
      quiet: false,
      status: null,
      movedAt: null,
    } as const
    renderWith(<TakenTimeSheet dose={dose as never} now={() => now} onPick={onPick} onClose={vi.fn()} />)
    fireEvent.click(screen.getByText('5분 전'))
    expect(screen.getByTestId('C10-line').textContent).toContain('8:26 먹었어요로')
    fireEvent.click(screen.getByTestId('C10-save'))
    expect(onPick).toHaveBeenCalledWith(new Date(now.getTime() - 5 * 60_000).toISOString())
  })
})

describe('B3 M7 · M9 · M11', () => {
  it('시각 카드 고치기: 약 하나 그만 먹기(보관) · 바뀐 내용 더하기', async () => {
    const ctx = makeCtx()
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, 'p1', 'p1')
    await tap('MN1-manual')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
    await tap('MNA1-slot-morning')
    await tap('MNA1-next-med')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'B약' } })
    await tap('MNA1-same')
    await tap('MNA1-done')
    await tap('MN31-save')
    await tap('MN7-next')
    await tap('MN34-save')
    await tap('MN8-agree')
    await screen.findByTestId('screen-MN9')
    cleanup()
    const sch = await ctx.store.select('dose_schedule', { person_id: 'p1' })
    const history = vi.fn()
    renderWith(
      <TimeEdit scheduleIds={sch.map((x) => String(x.id))} onBack={vi.fn()} history={history} />,
      ctx,
      'p1',
      'p1',
    )
    expect(await screen.findAllByTestId('M7-med')).toHaveLength(2)
    await act(async () => {
      fireEvent.click(screen.getAllByTestId('M7-stop')[0])
    })
    await tap('M9-stop')
    const meds = await ctx.store.select('medication', { person_id: 'p1' })
    // A-2(희성님 12/13 '나' · 방식 1): 약 떨어지는 날은 그대로, 그 약의 일정 줄만 어제까지 · 다른 약 · 일정은 그대로
    expect(meds.filter((m) => m.ends_date === addDays(todayIso(), -1))).toHaveLength(0)
    const its = await ctx.store.select('schedule_item', { person_id: 'p1' })
    const stoppedIds = new Set(
      its.filter((i) => i.ends_date === addDays(todayIso(), -1)).map((i) => String(i.medication_id)),
    )
    expect(stoppedIds.size).toBe(1)
    expect(its.filter((i) => !stoppedIds.has(String(i.medication_id))).every((i) => !i.ends_date)).toBe(true)
    const after = await ctx.store.select('dose_schedule', { person_id: 'p1' })
    expect(after.every((x) => x.ends_date === sch.find((y) => y.id === x.id)?.ends_date)).toBe(true)
    expect(await screen.findAllByTestId('M7-med')).toHaveLength(1)
    cleanup()
    renderWith(<MedHistory medId={String(meds[0].id)} onBack={vi.fn()} />, ctx, 'p1', 'p1')
    await tap('M11-add')
    fireEvent.change(screen.getByTestId('M11-note'), { target: { value: '진료 뒤 처방 바뀜' } })
    await act(async () => {
      fireEvent.click(screen.getByText('저장'))
    })
    expect((await screen.findAllByTestId('M11-row'))[0].textContent).toContain('진료 뒤 처방 바뀜')
  })
})
