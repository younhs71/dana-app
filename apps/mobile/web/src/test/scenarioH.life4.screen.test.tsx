// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppProvider } from '../app/context'
import { offlineInvites } from '../data/invites'
import { memoryPeople } from '../data/people'
import { LifeTimeEdit } from '../screens/MedNew'
import { AlarmSettings } from '../screens/Settings'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 4차(생활 시간 MR1 저장 · 알림 X5 → 생활 시간) */
async function open(node: (ctx: Awaited<ReturnType<typeof selfCtx>>['ctx']) => React.ReactNode) {
  const { ctx, me } = await selfCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  render(
    <AppProvider store={ctx.store} people={people} invites={offlineInvites} me={me} person={me}>
      {node(ctx)}
    </AppProvider>,
  )
  await act(async () => {
    await settle(40)
  })
  return { ctx, me }
}
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
/** 시각 창(TP1)에서 오전/오후 · 시 · 분을 골라 정한다 */
async function pickTime(slotId: string, pm: boolean, h: number, m: number) {
  await click(screen.getByTestId(slotId))
  await click(screen.getByTestId(`TP1-오전 오후-${pm ? 'pm' : 'am'}`))
  await click(screen.getByTestId(`TP1-시-${h}`))
  await click(screen.getByTestId(`TP1-분-${m}`))
  await click(screen.getByTestId('TP1-ok'))
}
const lifeRow = async (ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], slot: string) =>
  (await ctx.store.select('life_time', {})).find((l) => l.slot === slot && !l.deleted_at)

describe('MR1 생활 시간', () => {
  it('UT-MR1-02: 아침 7:30 → 저장하면 생활 시간 아침이 07:30', async () => {
    const { ctx } = await open(() => <LifeTimeEdit onBack={vi.fn()} />)
    await pickTime('X1L-slot-morning', false, 7, 30)
    await click(screen.getByText('저장'))
    await waitFor(async () => expect(String((await lifeRow(ctx, 'morning'))?.at_time).slice(0, 5)).toBe('07:30'))
  })
  it('UT-MR1-03: 주말 아침 9:00 → 주말만 09:00, 평일은 그대로', async () => {
    const { ctx } = await open(() => <LifeTimeEdit onBack={vi.fn()} />)
    await click(screen.getByTestId('X1L-weekend'))
    await pickTime('X1L-slot-morning', false, 9, 0)
    await click(screen.getByText('저장'))
    await waitFor(async () => expect(String((await lifeRow(ctx, 'morning'))?.weekend_time).slice(0, 5)).toBe('09:00'))
    expect(String((await lifeRow(ctx, 'morning'))?.at_time).slice(0, 5)).not.toBe('09:00')
  })
  it('UT-MR1-04: 주말 칸을 비워 두면 주말도 평일 시각과 같게 보인다', async () => {
    await open(() => <LifeTimeEdit onBack={vi.fn()} />)
    const weekday = screen.getByTestId('X1L-slot-morning').textContent
    await click(screen.getByTestId('X1L-weekend'))
    expect(screen.getByTestId('X1L-slot-morning').textContent).toBe(weekday)
  })
})

describe('X5 → 생활 시간', () => {
  it('UT-X5-11: 약 먹는 시간 줄 → 약 먹는 시간 화면으로', async () => {
    const lifeTime = vi.fn()
    await open(() => <AlarmSettings onBack={() => undefined} lifeTime={lifeTime} />)
    await click(screen.getByText('약 먹는 시간').closest('button') as HTMLElement)
    expect(lifeTime).toHaveBeenCalledTimes(1)
  })
})

describe('X6 야간', () => {
  it('UT-X6-04: 야간 켬 → 어두운 색(html 표시), 끔 → 원래 색, 폰 설정 따라 → 폰이 어두우면 어둡게', async () => {
    const { Display } = await import('../screens/Display')
    const { DEFAULT_LOOK, getLook, setLook } = await import('../ui/look')
    setLook({ ...DEFAULT_LOOK })
    await open(() => <Display onBack={vi.fn()} />)
    await click(screen.getByText('켬').closest('button') as HTMLElement)
    expect(getLook().night).toBe('on')
    expect('night' in document.documentElement.dataset).toBe(true)
    await click(screen.getByText('끔').closest('button') as HTMLElement)
    expect(getLook().night).toBe('off')
    expect('night' in document.documentElement.dataset).toBe(false)
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    await click(screen.getByText('폰 설정 따라').closest('button') as HTMLElement)
    expect(getLook().night).toBe('system')
    expect('night' in document.documentElement.dataset).toBe(true)
    vi.unstubAllGlobals()
    setLook({ ...DEFAULT_LOOK })
  })
})
