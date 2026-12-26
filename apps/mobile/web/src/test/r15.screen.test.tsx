// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { defaultPhraseId, PhraseEdit, SEND_DEFAULT } from '../screens/KidSettings'
import { newId, todayIso } from '../data/store'
import { useDoses } from '../screens/Dose'
import { FamilyList } from '../screens/Settings'
import { InviteAccept } from '../screens/Family'
import { makeCtx, renderWith } from './render'

const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

describe('R15 회신', () => {
  it('D-097: 처음 더하면 기본 문구는 한 벌만 옮김', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    renderWith(<PhraseEdit kind="send" person={me} onDone={vi.fn()} />, ctx, me, me)
    await settle()
    fireEvent.change(screen.getByLabelText('더할 말'), { target: { value: 'Hi test' } })
    fireEvent.click(screen.getByText('더하기'))
    fireEvent.click(screen.getByText('더하기'))
    await settle()
    const rows = (await ctx.store.select('phrase', { person_id: me, kind: 'send' })).filter((r) => !r.deleted_at)
    const texts = rows.map((r) => String(r.text))
    expect(texts).toHaveLength(SEND_DEFAULT.length + 1)
    expect(new Set(texts).size).toBe(texts.length)
    expect(rows[0].id).toBe(defaultPhraseId(me, 'send', 0))
  })

  it('D-097: 이미 두 벌인 문구는 한 번만 보이고, 고치면 남는 줄을 지움', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    let n = 0
    for (const t of ['사랑해요', '사랑해요', '보고 싶어요', '보고 싶어요'])
      await ctx.store.write('phrase', { id: newId(), person_id: me, kind: 'send', text: t, sort_order: n++ })
    renderWith(<PhraseEdit kind="send" person={me} onDone={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getAllByText('사랑해요')).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('더할 말'), { target: { value: 'Hi test' } })
    fireEvent.click(screen.getByText('더하기'))
    await settle()
    const rows = (await ctx.store.select('phrase', { person_id: me, kind: 'send' })).filter((r) => !r.deleted_at)
    expect(rows.map((r) => r.text).sort()).toEqual(['Hi test', '보고 싶어요', '사랑해요'])
  })
})

describe('R15 회신 · D-099', () => {
  it('혼자 챙기는 사람을 그만 보기: 버튼을 끄고 까닭을 보임', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    const gm = await people.createOther({
      display_name: '할머니',
      birth_year: 1950,
      relation: 'parent',
      phone_kind: 'none',
    })
    renderWith(<FamilyList onBack={vi.fn()} invite={vi.fn()} />, ctx, me, gm)
    await settle()
    const leave = screen.getAllByText('그만 보기') as HTMLButtonElement[]
    expect(leave.length).toBeGreaterThan(0)
    expect(leave.every((b) => b.disabled)).toBe(true)
    expect(screen.getByText(/할머니를 혼자 챙기고 있어서 그만 볼 수 없어요/)).toBeTruthy()
  })

  it('다른 같이 기록 가족이 있으면 그만 볼 수 있고, 막히면 시트에 까닭', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    const gm = await people.createOther({
      display_name: '할머니',
      birth_year: 1950,
      relation: 'parent',
      phone_kind: 'none',
    })
    await ctx.store.write('care_link', { id: newId(), person_id: gm, guardian_id: newId(), permission: 'manage' })
    renderWith(<FamilyList onBack={vi.fn()} invite={vi.fn()} />, ctx, me, gm)
    await settle()
    const leave = screen.getAllByText('그만 보기')[0] as HTMLButtonElement
    expect(leave.disabled).toBe(false)
    fireEvent.click(leave)
    await settle()
    fireEvent.click(screen.getAllByText('그만 보기').at(-1)!)
    await settle()
    const mine = (await ctx.store.select('care_link', { person_id: gm, guardian_id: me })).filter((l) => !l.deleted_at)
    expect(mine).toHaveLength(0)
  })
})

describe('R15 회신 · D-101', () => {
  it('오늘 회차 읽기가 한 번 실패해도 다시 읽고, 일정이 바뀌면 다시 센다', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '나', birth_year: 1990, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    const real = ctx.store.doses.bind(ctx.store)
    let fail = 1
    ctx.store.doses = (d, p) => (fail-- > 0 ? Promise.reject(new Error('busy')) : real(d, p))
    function Count() {
      return <p data-testid="n">{useDoses().length}</p>
    }
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderWith(<Count />, ctx, me, me)
    await settle()
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'single', name: 'x', status: 'active' })
    const m = newId()
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: b, name: 'x', amount: 1, unit: '정' })
    const sc = newId()
    await ctx.store.write('dose_schedule', {
      id: sc,
      person_id: me,
      bundle_id: b,
      slot: null,
      fixed_time: '23:59',
      starts_date: todayIso(),
      ends_date: null,
    })
    await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id: sc, medication_id: m })
    await act(async () => {
      vi.advanceTimersByTime(2000)
    })
    await settle()
    vi.useRealTimers()
    expect(screen.getByTestId('n').textContent).toBe('1')
  })
})

describe('R15 회신 · D-100', () => {
  it('X3 가족에 받은 초대 코드 넣기 › (가입된 폰)', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    const join = vi.fn()
    renderWith(<FamilyList onBack={vi.fn()} invite={vi.fn()} join={join} />, ctx, me, me)
    await settle()
    fireEvent.click(screen.getByTestId('X7L-join'))
    expect(join).toHaveBeenCalled()
  })

  it('가입된 폰의 연결 화면은 이름을 묻지 않고 코드만', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    renderWith(
      <InviteAccept link={null} onBack={vi.fn()} onDone={vi.fn()} onWaiting={vi.fn()} onNone={vi.fn()} />,
      ctx,
      me,
      me,
    )
    await settle()
    expect(screen.getByLabelText('초대 코드')).toBeTruthy()
    expect(screen.queryByPlaceholderText('예: 엄마')).toBeNull()
  })
})
