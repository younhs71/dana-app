// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PlaceList, SymptomRecord } from '../screens/Body'
import { MedNew } from '../screens/MedNew'
import { Onboarding } from '../screens/Onboarding'
import { VisitEdit } from '../screens/Visit'
import { makeCtx, phoneBack, renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 6차 통합: 화면 여러 장을 잇는 IT- 행 */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const press = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const type = async (id: string, value: string) => {
  await act(async () => {
    fireEvent.change(screen.getByTestId(id), { target: { value } })
  })
}
const flush = () => act(async () => void (await settle(60)))
const rows = async (ctx: Ctx, table: string) => (await ctx.store.select(table, {})).filter((r) => !r.deleted_at)
const Y = new Date().getFullYear()

async function medNew() {
  const ctx = makeCtx()
  renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, 'p1', 'p1')
  await tap('MN1-manual')
  return ctx
}
async function add(name: string, slot: string, more = false) {
  await type('MNA1-name', name)
  await tap(`MNA1-slot-${slot}`)
  await tap(more ? 'MNA1-next-med' : 'MNA1-done')
}
async function save() {
  await tap('MN31-save')
  if (screen.queryByTestId('MN7-next')) await tap('MN7-next')
  await tap('MN34-save')
  if (screen.queryByTestId('MN8-agree')) await tap('MN8-agree')
  await screen.findByTestId('screen-MN9')
}

describe('IT-R 약 등록', () => {
  it('IT-R-001N: 직접 입력(A약 · 아침 · 1정 · 7일) → MN31 → MN34 → 저장 → 약 · 일정 생성, 끝나는 날', async () => {
    const ctx = await medNew()
    await type('MNA1-days', '7')
    await add('A약', 'morning')
    expect(at()).toBe('MN31')
    await save()
    const meds = await rows(ctx, 'medication')
    expect(meds).toHaveLength(1)
    expect(Number(meds[0].days_supply)).toBe(7)
    expect(meds[0].ends_date).toBeTruthy()
    expect(await rows(ctx, 'dose_schedule')).toHaveLength(1)
  })
  it('IT-R-011N: 약 3개(2개 아침 · 1개 저녁) → 회차는 아침 · 저녁 두 묶음, 회차별 약 목록', async () => {
    const ctx = await medNew()
    await add('A약', 'morning', true)
    await add('B약', 'morning', true)
    await add('C약', 'dinner')
    await save()
    expect(await rows(ctx, 'medication')).toHaveLength(3)
    const schedules = await rows(ctx, 'dose_schedule')
    expect(schedules.map((s) => s.slot).sort()).toEqual(['dinner', 'morning'])
    const items = await rows(ctx, 'schedule_item')
    const of = (slot: string) => items.filter((i) => i.schedule_id === schedules.find((s) => s.slot === slot)!.id)
    expect(of('morning')).toHaveLength(2)
    expect(of('dinner')).toHaveLength(1)
  })
  it('IT-R-133E: 저장 전에 화면이 닫히면 반쯤 저장된 약이 없고, 다시 열면 처음부터', async () => {
    const ctx = await medNew()
    await add('A약', 'morning')
    expect(at()).toBe('MN31')
    cleanup()
    for (const t of ['med_bundle', 'medication', 'dose_schedule', 'schedule_item'])
      expect(await rows(ctx, t)).toHaveLength(0)
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, 'p1', 'p1')
    expect(at()).toBe('MN1')
  })
  it('IT-R-142E: MN34에서 뒤로를 여러 번 → 한 단계씩, 적은 값은 그대로', async () => {
    await medNew()
    await add('A약', 'morning')
    await tap('MN31-save')
    await tap('MN7-next')
    expect(at()).toBe('MN34')
    const seen: string[] = []
    for (let i = 0; i < 5 && at() !== 'MN1'; i++) {
      await act(async () => {
        phoneBack()
      })
      seen.push(at()!)
      if (at() === 'MN31' || at() === 'MNA1') expect(document.body.textContent).toContain('A약')
    }
    expect(seen).toEqual(['MN7', 'MN31', 'MNA1', 'MN1'])
  })
})

describe('IT-R 아픈 곳', () => {
  async function record(ctx: Ctx, me: string) {
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me, me)
    await flush()
    await press(screen.getByText('머리'))
    await press(screen.getByText('심함'))
    await press(screen.getByText('기록하기'))
    await waitFor(async () => expect(await rows(ctx, 'symptom_record')).toHaveLength(1))
  }
  it('IT-R-052N · IT-R-101N: 아픈 곳 화면에서 곳 → 세기 → 기록하기, 세 번 눌러 증상 한 줄', async () => {
    const { ctx, me } = await selfCtx()
    await record(ctx, me)
    const r = (await rows(ctx, 'symptom_record'))[0]
    expect([r.place_name, r.severity]).toEqual(['머리', 3])
  })
  it('IT-R-119E: 기록이 있는 곳 이름을 눌러 지우기 → 목록에서 없어지고 지난 기록은 그대로', async () => {
    const { ctx, me } = await selfCtx()
    await record(ctx, me)
    cleanup()
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, me, me)
    await flush()
    const name = screen.getAllByTestId('S0-name').find((b) => b.textContent!.includes('머리'))!
    await press(name)
    await tap('S0-delete')
    await flush()
    expect(screen.getAllByTestId('S0-name').some((b) => b.textContent!.includes('머리'))).toBe(false)
    const left = await rows(ctx, 'symptom_record')
    expect(left.map((r) => r.place_name)).toEqual(['머리'])
  })
})

describe('IT-R 진료 · 인트로', () => {
  it('UT-X8-02: 날짜 · 병원을 적고 저장 → 진료 일정에 남음', async () => {
    const { ctx, me } = await selfCtx()
    const onDone = vi.fn()
    renderWith(<VisitEdit visitId={null} onDone={onDone} />, ctx, me, me)
    await flush()
    await act(async () => {
      fireEvent.change(screen.getByLabelText('병원'), { target: { value: '하늘병원' } })
    })
    await press(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const v = await rows(ctx, 'visit')
    expect(v).toHaveLength(1)
    expect(v[0].hospital).toBe('하늘병원')
  })
  it('IT-R-130E: O03에서 보호자를 잘못 골라도 뒤로 → 환자예요 → 환자 길(앞 선택 흔적 없음)', async () => {
    renderWith(<Onboarding onDone={vi.fn()} />, makeCtx())
    for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-guardian', 'O03-next']) await tap(id)
    expect(at()).toBe('OG1')
    await act(async () => {
      phoneBack()
    })
    expect(at()).toBe('O03')
    await tap('O03-patient')
    await tap('O03-next')
    await tap('OP1s-chip-첫째')
    await tap('OP1s-next')
    expect(at()).toBe('OP2')
    await type('OP2-year', String(Y - 40))
    await tap('OP2-chip-female')
    await tap('OP2-next')
    expect(at()).toBe('OP7')
  })
})
