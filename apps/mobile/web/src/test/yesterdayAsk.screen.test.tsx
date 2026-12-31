// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newId } from '../data/store'
import { renderWith, type Ctx } from './render'
import { selfCtx } from './scenarioKit'
import { room } from './scenarioH.kit'

/** C1y 어제 안 적은 약을 다음 날 대화방에서 한 번 묻기(명세 v4.136). 시계는 1/1 아침 6:50. 이름은 지어낸 것 */
beforeEach(() => vi.useFakeTimers({ now: new Date(2027, 0, 1, 6, 50), toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())
const settle = () => act(async () => new Promise((r) => setTimeout(r, 50)))
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
const ask = () => screen.queryByTestId('C1y-ask')?.textContent ?? null
const Y = '2026-12-31'

async function plan(ctx: Ctx, person: string, hm: string, made = '2026-12-20T00:00:00Z') {
  const bundle = newId()
  const id = newId()
  await ctx.store.write('med_bundle', { id: bundle, person_id: person, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id,
    person_id: person,
    bundle_id: bundle,
    slot: null,
    fixed_time: hm,
    starts_date: '2026-12-20',
    ends_date: null,
    created_at: made,
  })
  return id
}
const occs = (ctx: Ctx, person: string) => ctx.store.select('dose_occurrence', { person_id: person })
const open = async (ctx: Ctx, person: string) => {
  renderWith(room(), ctx, ctx.me.id, person)
  await settle()
}
/** 챙기는 사람 하나 + 이 폰은 보호자 */
async function cared(kind: 'none' | 'own' | 'child', permission = 'manage') {
  const { ctx, me } = await selfCtx(1980, '보호자')
  const kid = newId()
  await ctx.store.write('person', {
    id: kid,
    display_name: '하늘이',
    relation: kind === 'child' ? 'child' : 'parent',
    phone_kind: kind,
    birth_year: kind === 'child' ? 2018 : 1955,
  })
  await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: me, permission })
  await plan(ctx, kid, '22:00')
  return { ctx, kid }
}

describe('C1y 어제 안 적은 약 묻기', () => {
  it('환자 혼자: 묻고, 시각은 예정 시각에서 시작해 어제 회차로 저장하면 사라진다', async () => {
    const { ctx, me } = await selfCtx()
    await plan(ctx, me, '22:00')
    await open(ctx, me)
    expect(ask()).toBe('어제 22:00 밤 약 기록이 아직 없어요. 드셨어요?')
    await press('어제 밤 약 먹었어요')
    expect(screen.getByRole('button', { name: /예정 시각/ }).className).toContain('on')
    fireEvent.click(
      document.querySelector('[data-testid="C10-save"]') ?? screen.getByRole('button', { name: /저장|기록/ }),
    )
    await settle()
    const [o] = await occs(ctx, me)
    expect(String(o.local_date).slice(0, 10)).toBe(Y)
    expect(o.status).toBe('taken')
    expect(new Date(String(o.taken_at)).getTime()).toBe(new Date(2026, 11, 31, 22, 0).getTime())
    expect(ask()).toBeNull()
    expect(document.body.textContent).toContain('밤 약 먹었어요 22:00')
  })

  it('같은 시각 두 처방은 한 번에, 여러 때면 이른 것부터 하나씩', async () => {
    const { ctx, me } = await selfCtx()
    await plan(ctx, me, '22:00')
    await plan(ctx, me, '22:00')
    await plan(ctx, me, '23:30')
    await open(ctx, me)
    expect(ask()).toContain('22:00')
    await press('어제 밤 약 안 먹었어요')
    expect((await occs(ctx, me)).map((o) => o.status)).toEqual(['not_taken', 'not_taken'])
    expect(ask()).toContain('23:30')
    await press('어제 밤 약 안 먹었어요')
    expect(ask()).toBeNull()
  })

  it('약 시각 뒤에 넣은 일정은 묻지 않고, 그저께 것도 묻지 않는다', async () => {
    const { ctx, me } = await selfCtx()
    await plan(ctx, me, '09:00', new Date(2026, 11, 31, 20, 0).toISOString())
    await open(ctx, me)
    expect(ask()).toBeNull()
  })

  it('오늘 약 물음이 있으면 어제 물음은 그 위에 놓인다', async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 9, 10))
    const { ctx, me } = await selfCtx()
    await plan(ctx, me, '09:00')
    await open(ctx, me)
    const y = screen.getByTestId('C1y-ask')
    const today = screen.getByTestId('C1-ask')
    expect(y.compareDocumentPosition(today) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('보호자만(환자 폰 없음) · 아이 폰: 보호자 방에서 묻는다', async () => {
    const none = await cared('none')
    await open(none.ctx, none.kid)
    expect(ask()).toBe('하늘이 · 어제 22:00 밤 약 기록이 아직 없어요. 드셨어요?')
    cleanup()
    const child = await cared('child')
    await open(child.ctx, child.kid)
    expect(ask()).toContain('먹었어요?')
    expect(screen.getByRole('button', { name: '어제 밤 약 먹였어요' })).toBeTruthy()
  })

  it('폰이 있는 어른의 보호자 방 · 보기만 보호자에게는 묻지 않는다', async () => {
    const own = await cared('own')
    await open(own.ctx, own.kid)
    expect(ask()).toBeNull()
    cleanup()
    const view = await cared('none', 'view')
    await open(view.ctx, view.kid)
    expect(ask()).toBeNull()
  })
})
