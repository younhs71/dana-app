// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { runScenarios } from '../data/scenarioRun'
import { newId, todayIso } from '../data/store'
import { memorySupport, setSupport } from '../data/support'
import { FailNote, SERVER_FAIL } from '../screens/Help'
import { MedNew } from '../screens/MedNew'
import { BundleEdit, PrnTake } from '../screens/Meds'
import { More } from '../screens/More'
import { MyInfo } from '../screens/Settings'
import { Onboarding } from '../screens/Onboarding'
import { makeCtx, renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 7차 통합(남은 자동 시험): 시험 제목에 시나리오 ID를 둔다 */
const flush = (ms = 60) => act(async () => void (await settle(ms)))
const text = () => document.body.textContent ?? ''
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const tap = (id: string) => click(screen.getByTestId(id))
const type = async (id: string, value: string) => {
  await act(async () => {
    fireEvent.change(screen.getByTestId(id), { target: { value } })
  })
}

describe('IT-R 약', () => {
  it('IT-R-002E: MNA1 중간 뒤로 · 저장 실패 → "저장하지 못했어요…" 입력 유지, 다시 누르면 한 번만 저장', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await tap('MN1-manual')
    await type('MNA1-name', '약A')
    await tap('MNA1-slot-morning')
    await tap('MNA1-done')
    await tap('MN31-save')
    await tap('MN7-next')
    const write = ctx.store.write.bind(ctx.store)
    let fail = true
    ctx.store.write = async (table, row) => {
      if (fail && table === 'med_bundle') throw new Error('store')
      return write(table, row)
    }
    await tap('MN34-save')
    await flush()
    if (at() === 'MN8') {
      await tap('MN8-skip')
      await flush()
    }
    expect(text()).toContain('저장하지 못했어요')
    expect(await ctx.store.select('medication', { person_id: me })).toHaveLength(0)
    fail = false
    const again = screen.queryByTestId('MN8-skip') ?? screen.getByTestId('MN34-save')
    await click(again)
    await flush()
    const meds = await ctx.store.select('medication', { person_id: me })
    expect(meds.map((m) => m.name)).toEqual(['약A'])
  })
  it('IT-R-007N: 그만 먹기 → 보관 → 알림 회차 해제, 지난 기록 유지 → 다시 먹기 → 알림 회차 복구', async () => {
    const { ctx, me } = await selfCtx()
    const b = newId()
    const m = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음 A', status: 'active' })
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: b, name: '약A', amount: 1, unit: '정' })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: me,
      bundle_id: b,
      fixed_time: '23:59',
      starts_date: todayIso(),
      ends_date: null,
    })
    const [d] = await ctx.store.doses(todayIso(), me)
    await ctx.store.answer(d.id, 'taken', { personId: me })
    renderWith(<BundleEdit bundleId={b} onBack={vi.fn()} />, ctx, me, me)
    await click(await screen.findByText('그만 먹기'))
    await click(screen.getByTestId('M9-stop'))
    await flush()
    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE')
    expect((await ctx.store.select('med_bundle', { id: b }))[0].status).toBe('ended')
    expect(await ctx.store.doses(tomorrow, me)).toHaveLength(0)
    expect((await ctx.store.select('dose_occurrence', { person_id: me }))[0].status).toBe('taken')
    cleanup()
    renderWith(<BundleEdit bundleId={b} onBack={vi.fn()} />, ctx, me, me)
    await click(await screen.findByRole('button', { name: '다시 먹기 시작' }))
    await flush()
    expect((await ctx.store.select('med_bundle', { id: b }))[0].status).toBe('active')
    expect(await ctx.store.doses(tomorrow, me)).toHaveLength(1)
    expect((await ctx.store.select('dose_occurrence', { person_id: me }))[0].status).toBe('taken')
  })
})

describe('IT-R 동의 · 최소 수집', () => {
  it('IT-R-096N: 부르는 이름만 · 태어난 해만 받고 목적 문구를 보임', async () => {
    renderWith(<Onboarding onDone={vi.fn()} />, makeCtx())
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next']) await tap(id)
    expect(screen.getByLabelText('부르는 이름')).toBeTruthy()
    expect(text()).toContain('호칭이나 별명도 좋아요')
    await tap('OP1s-chip-첫째')
    await tap('OP1s-next')
    expect(screen.getByTestId('OP2-year')).toBeTruthy()
    expect(document.querySelector('input[type="date"], input[type="month"]')).toBeNull()
    expect(text()).not.toMatch(/주민|생년월일|휴대폰 번호/)
    cleanup()
    const { ctx, me } = await selfCtx()
    renderWith(<MyInfo onBack={vi.fn()} />, ctx, me, me)
    await flush()
    expect(document.querySelector('input[type="date"], input[type="month"]')).toBeNull()
    expect(text()).not.toMatch(/주민|생년월일/)
  })
})

describe('IT-Q 원격 스위치', () => {
  it('IT-Q-010E: support 켜짐에는 "문제 알리기" 링크 · X1 도움·문의 줄이 있고, 끄면 둘 다 안 보임', async () => {
    const { ctx, me } = await selfCtx()
    const props = Object.fromEntries(
      'family visit records places life alarm display profile keep news help recommend appinfo info'
        .split(' ')
        .map((k) => [k, vi.fn()]),
    ) as unknown as React.ComponentProps<typeof More>
    for (const on of [true, false]) {
      setSupport(memorySupport({ enabled: on }))
      renderWith(
        <>
          <FailNote text={SERVER_FAIL} />
          <More {...props} />
        </>,
        ctx,
        me,
        me,
      )
      await flush()
      expect(text().includes('문제 알리기')).toBe(on)
      expect(Boolean(screen.queryByTestId('X1-help'))).toBe(on)
      cleanup()
    }
    setSupport(memorySupport())
  })
})

describe('IT-R 필요할 때 약 · 날짜 경계', () => {
  it('IT-R-013N: MNA1에서 "필요할 때" 약 등록 → M8 지금 먹었어요 → 오늘 횟수 · 마지막 시각, 1시간 뒤 몸 상태 물음(SC02)', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await tap('MN1-manual')
    await type('MNA1-name', '약A')
    await tap('MNA1-direct')
    await tap('MN321a-kind-prn')
    await click(screen.getByRole('button', { name: '확인' }))
    await tap('MNA1-done')
    await tap('MN31-save')
    for (const id of ['MN7-next', 'MN34-save', 'MN8-skip']) {
      await flush()
      if (screen.queryByTestId(id)) await tap(id)
    }
    await flush(150)
    expect((await ctx.store.select('medication', { person_id: me })).map((m) => Boolean(m.is_prn))).toEqual([true])
    cleanup()
    renderWith(<PrnTake onBack={vi.fn()} addPrn={vi.fn()} />, ctx, me, me)
    await flush()
    await tap('M8-take')
    await flush()
    expect(text()).toContain('오늘 1번')
    expect(text()).toMatch(/마지막 .*\d{1,2}(:\d\d|시)/)
    const sc02 = async () =>
      (await ctx.store.select('chat_message', { person_id: me })).filter((m) => m.scenario_code === 'SC02')
    const [dose] = await ctx.store.select('prn_dose', { person_id: me })
    // 먹고 1시간이 지난 낮 시각에 시나리오를 돌린다(조용한 시간 밖)
    const later = new Date()
    later.setHours(14, 0, 0, 0)
    await ctx.store.write('prn_dose', { id: dose.id, taken_at: new Date(later.getTime() - 61 * 60_000).toISOString() })
    await ctx.store.write('scenario_def', {
      id: newId(),
      code: 'SC02',
      buttons: [],
      priority: 1,
      enabled: true,
      bypass_quiet: false,
      text: '좀 나아졌어요?',
    })
    await runScenarios(ctx.store, me, { now: later }, ['SC02'])
    expect(await sc02()).toHaveLength(1)
  })
  it('IT-R-025E: 23:59에 둔 일정 → 다음 날 회차가 생기고, 약이 없으면 회차도 없음', async () => {
    const { ctx, me } = await selfCtx()
    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE')
    expect(await ctx.store.doses(tomorrow, me)).toHaveLength(0)
    await ctx.store.write('med_bundle', { id: 'b1', person_id: me, kind: 'bundle', name: '묶음', status: 'active' })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: me,
      bundle_id: 'b1',
      fixed_time: '23:59',
      starts_date: todayIso(),
      ends_date: null,
    })
    expect((await ctx.store.doses(tomorrow, me)).map((d) => d.plannedAt)).toEqual([`${tomorrow}T23:59:00`])
  })
})
