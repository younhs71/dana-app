// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { newId, todayIso } from '../data/store'
import { DayRecords } from '../screens/Body'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 4차(지난 기록 R1 · 기록 고치기 R3): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const flush = (ms = 60) => act(async () => void (await settle(ms)))
const text = () => document.body.textContent ?? ''
async function record(ctx: Ctx, me: string, extra: Record<string, unknown> = {}) {
  const id = newId()
  const started = new Date(Date.now() - 2 * 60_000).toISOString() // 자정 직후에 돌려도 오늘
  await ctx.store.write('symptom_record', {
    id,
    person_id: me,
    place_id: newId(),
    place_name: '머리',
    severity: 3,
    severity_word: 'a3',
    started_at: started,
    local_date: todayIso(),
    duration_min: 20,
    entered_by: me,
    ...extra,
  })
  return id
}
async function dose(ctx: Ctx, me: string, slot: string | null = 'morning') {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: me,
    bundle_id: b,
    slot,
    fixed_time: '00:00',
    starts_date: todayIso(),
    ends_date: null,
  })
  return (await ctx.store.doses(todayIso(), me))[0]
}
const open = async (ctx: Ctx, me: string, props: Partial<React.ComponentProps<typeof DayRecords>> = {}) => {
  renderWith(<DayRecords onBack={vi.fn()} {...props} />, ctx, me, me)
  await flush()
}

describe('R1 지난 기록 · 하루', () => {
  it('UT-R1-02: 날짜 줄은 오늘보다 뒤로 안 감(오늘 이후 날짜는 못 고르고, 다음 주 버튼이 없음)', async () => {
    const { ctx, me } = await selfCtx()
    await open(ctx, me)
    expect(screen.queryByRole('button', { name: '다음 주 ›' })).toBeNull()
    const days = within(screen.getByRole('radiogroup', { name: '날짜' })).getAllByRole('radio') as HTMLButtonElement[]
    const today = todayIso()
    const dow = new Date(`${today}T00:00`).getDay()
    days.forEach((d, i) => expect(d.disabled).toBe(i > dow)) // 일~토 중 오늘 다음 칸은 모두 꺼짐
    await click(screen.getByRole('button', { name: '‹ 밀어서 이전 주' }))
    expect(screen.getByRole('button', { name: '다음 주 ›' })).toBeTruthy()
    await click(screen.getByRole('button', { name: '다음 주 ›' }))
    expect(text()).toContain(`${Number(today.slice(5, 7))}월 ${Number(today.slice(8))}일`) // 오늘을 넘지 않고 돌아옴
  })
  it('UT-R1-06: 증상 줄 = 곳 · 시각 · 세기 · "n분간"/"얼마나 오래인지 모름" · 직접 적음/대신 · 고침', async () => {
    const { ctx, me } = await selfCtx()
    await record(ctx, me, { place_name: '머리', duration_min: 20 })
    await record(ctx, me, { place_name: '배', duration_min: null, duration_unknown: true })
    const mom = newId() // 이름을 모르는 가족 → '가족이 대신'
    await record(ctx, me, { place_name: '목', entered_by: mom, version: 2, updated_by: me })
    await open(ctx, me)
    const rows = Array.from(document.querySelectorAll('.r1-sick')).map((r) => r.textContent ?? '')
    const head = rows.find((r) => r.includes('머리'))!
    expect(head).toMatch(/머리 · .+/)
    expect(head).toContain('20분간')
    expect(head).toContain('직접 적음')
    expect(rows.find((r) => r.includes('배'))!).toContain('얼마나 오래인지 모름')
    const proxy = rows.find((r) => r.includes('목'))!
    expect(proxy).toContain('대신')
    expect(proxy).toContain('고침')
  })
  it('UT-R1-11: "진료 한 장에 넣기" → 그 기록을 다음 한 장에 넣고 한 장을 엶. 넣은 기록은 "넣었어요"(다시 눌러도 하나)', async () => {
    const { ctx, me } = await selfCtx()
    const id = await record(ctx, me)
    const visit = vi.fn()
    await open(ctx, me, { visit })
    await click(screen.getByRole('button', { name: '진료 한 장에 넣기' }))
    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1))
    await flush()
    await click(screen.getByRole('button', { name: '진료 한 장에 넣었어요' }))
    await waitFor(() => expect(visit).toHaveBeenCalledTimes(2))
    const picks = await ctx.store.select('visit_sheet_record', { person_id: me })
    expect(picks.map((p) => p.record_id)).toEqual([id])
  })
  it('UT-R1-08 · IT-R-043N: 2시간 넘게 늦게 적은 약 줄에는 "나중에 적음"', async () => {
    const { ctx, me } = await selfCtx()
    const d = await dose(ctx, me)
    await ctx.store.write('dose_occurrence', {
      id: d.id,
      person_id: me,
      schedule_id: d.scheduleId,
      bundle_id: d.bundleId,
      local_date: todayIso(),
      planned_at: d.plannedAt,
      status: 'taken',
      taken_at: new Date().toISOString(),
      late_entry: true,
      entered_by: me,
      entered_via: 'self',
    })
    await open(ctx, me)
    expect(text()).toContain('나중에 적음')
  })
  it('UT-R1-10: 약 줄을 누르면 "먹었어요 · 시각 고르기"와 "안 먹었어요"가 있고, 안 먹었어요 → 기록이 고쳐짐', async () => {
    const { ctx, me } = await selfCtx()
    const d = await dose(ctx, me)
    await open(ctx, me)
    await click(document.querySelector('.r1-dose') as HTMLElement)
    expect(screen.getByRole('button', { name: '먹었어요 · 시각 고르기' })).toBeTruthy()
    expect(
      screen.getByText("고른 시각대로 남아요 · 예정과 2시간 넘게 차이 나면 '나중에 적음'으로 표시돼요"),
    ).toBeTruthy()
    await click(screen.getByRole('button', { name: '안 먹었어요' }))
    await waitFor(async () => expect((await ctx.store.doses(todayIso(), me))[0].status).toBe('not_taken'))
    expect(d.id).toBeTruthy()
  })
  it('UT-R1-12: 그날 남긴 메모만 보이고(다른 날 메모는 안 보임) 시각이 함께 보임', async () => {
    const { ctx, me } = await selfCtx()
    const room = (await ctx.store.select('chat_room', { person_id: me, kind: 'yeonami' }))[0]
    const memo = (body: string, at: Date) =>
      ctx.store.write('chat_message', {
        id: newId(),
        person_id: me,
        room_id: room.id,
        sender_kind: 'person',
        sender_id: me,
        kind: 'memo',
        body,
        quiet: true,
        created_at: at.toISOString(),
      })
    const now = new Date()
    await memo('오늘 아침 메모', new Date(now.getTime() - 60_000))
    await memo('오늘 점심 메모', new Date(now.getTime() - 30_000))
    await memo('어제 메모', new Date(now.getTime() - 86_400_000 * 2))
    await open(ctx, me)
    expect(text()).toContain('메모 · 오늘 아침 메모')
    expect(text()).toContain('메모 · 오늘 점심 메모')
    expect(text()).not.toContain('어제 메모')
    expect(document.querySelectorAll('.r1-memo .sub')).toHaveLength(2)
  })
})

describe('R1 폰 시각 기준 날짜', () => {
  afterEach(() => {
    vi.useRealTimers()
    process.env.TZ = 'UTC'
  })
  it('UT-R1-13: 한국 새벽 1시(UTC로는 전날)에 적은 오늘 기록이 오늘 날짜로 보임', async () => {
    process.env.TZ = 'Asia/Seoul'
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T16:30:00Z') }) // 한국 12/21 01:30
    const { ctx, me } = await selfCtx()
    expect(todayIso()).toBe('2026-12-21')
    await record(ctx, me, { started_at: new Date().toISOString(), local_date: '2026-12-21', place_name: '새벽두통' })
    await open(ctx, me)
    expect(text()).toContain('12월 21일')
    expect(text()).toContain('새벽두통')
  })
})

describe('R3 기록 고치기', () => {
  const edit = async (extra: Record<string, unknown> = {}) => {
    const { ctx, me } = await selfCtx()
    const id = await record(ctx, me, extra)
    await open(ctx, me)
    await click(screen.getByRole('button', { name: '고치기' }))
    return { ctx, me, id }
  }
  it('UT-R3-02: 시작 시각은 지금보다 뒤로 못 감(+30분이 막히고 저장은 꺼짐)', async () => {
    const { ctx, me } = await selfCtx()
    const id = await record(ctx, me, { started_at: new Date(Date.now() - 1 * 60_000).toISOString() })
    await open(ctx, me)
    await click(screen.getByRole('button', { name: '고치기' }))
    expect(screen.getByText('언제 (30분씩 · 지금보다 뒤로는 못 감)')).toBeTruthy()
    expect((screen.getByRole('button', { name: '+30분' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '고친 대로 저장' }) as HTMLButtonElement).disabled).toBe(true)
    expect(id).toBeTruthy()
  })
  it('UT-R3-03: 세기 4로 바꿔 저장 → 판 +1, 줄에 "고침"', async () => {
    const { ctx, me, id } = await edit()
    const sheet = screen.getByRole('dialog')
    await click(within(sheet).getByRole('button', { name: '4' }))
    await click(within(sheet).getByRole('button', { name: '고친 대로 저장' }))
    await waitFor(async () => {
      const r = (await ctx.store.select('symptom_record', { id }))[0]
      expect(r.severity).toBe(4)
      expect(Number(r.version)).toBeGreaterThanOrEqual(2)
    })
    await flush()
    expect(document.querySelector('.r1-sick')!.textContent).toContain('고침')
    expect(me).toBeTruthy()
  })
  it('UT-R3-04: 지우기 → 정말 지울게요를 눌러야 지워짐(두 번 확인)', async () => {
    const { ctx, id } = await edit()
    await click(within(screen.getByRole('dialog')).getByRole('button', { name: '지우기' }))
    await click(screen.getByTestId('R3-remove-yes'))
    await waitFor(async () => {
      const r = (await ctx.store.select('symptom_record', { id })).filter((x) => !x.deleted_at)
      expect(r).toHaveLength(0)
    })
  })
  it('UT-R3-05: 지우기를 한 번만 누르면 지워지지 않음(그대로 둘게요)', async () => {
    const { ctx, id } = await edit()
    await click(within(screen.getByRole('dialog')).getByRole('button', { name: '지우기' }))
    expect(screen.getByTestId('R3-remove-yes')).toBeTruthy()
    await click(screen.getByTestId('R3-remove-no'))
    expect(screen.queryByTestId('R3-remove-yes')).toBeNull()
    expect((await ctx.store.select('symptom_record', { id })).filter((x) => !x.deleted_at)).toHaveLength(1)
  })
})

afterEach(() => cleanup())
void addDays
