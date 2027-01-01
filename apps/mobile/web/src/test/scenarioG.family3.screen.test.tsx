// @vitest-environment jsdom
import { act, fireEvent, render as rtl, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppProvider } from '../app/context'
import { memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { FamilyList } from '../screens/Settings'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 3차(가족 X3): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
async function kidOf(ctx: Ctx, extraGuardians: { name: string; permission: string }[] = []) {
  const kid = await memoryPeople(ctx.store, ctx.me).createOther({
    display_name: '하늘',
    birth_year: 2016,
    relation: 'child',
    phone_kind: 'child',
  })
  for (const g of extraGuardians) {
    const id = newId()
    await ctx.store.write('person', {
      id,
      display_name: g.name,
      birth_year: 1960,
      relation: 'parent',
      phone_kind: 'own',
    })
    await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: id, permission: g.permission })
  }
  return kid
}
const links = async (ctx: Ctx, person: string) =>
  (await ctx.store.select('care_link', { person_id: person })).filter((l) => !l.deleted_at)
/** 가족 줄(이름이 든 줄)의 버튼 */
const inRow = (name: string, btn: string) => {
  const row = screen.getAllByText(new RegExp(name))[0].closest('.place-row') as HTMLElement
  return within(row).getByRole('button', { name: btn })
}
const render = (ctx: Ctx, me: string, person: string, patient = false) =>
  renderWith(<FamilyList patient={patient} onBack={vi.fn()} invite={vi.fn()} />, ctx, me, person)

describe('X3 가족', () => {
  it('UT-X3-02: 아이 폰이 안 이어졌으면 "· 아직 연결되지 않았어요"', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx)
    const people = {
      ...memoryPeople(ctx.store, ctx.me),
      phoneInfo: async () => ({ linked: false, linkedAt: null, lastSeenAt: null }),
    }
    rtl(
      <AppProvider store={ctx.store} people={people as never} invites={ctx.invites} me={me} person={kid}>
        <FamilyList patient onBack={vi.fn()} invite={vi.fn()} />
      </AppProvider>,
    )
    expect(await screen.findByText(/아직 연결되지 않았어요/)).toBeTruthy()
  })
  it('UT-X7L-C01: 환자 폰이 연결 안 됐을 때만 [환자 초대하기], 연결되면 폰 바꿨을 때의 줄', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx)
    const connect = vi.fn()
    const draw = (linked: boolean | null) =>
      rtl(
        <AppProvider
          store={ctx.store}
          people={
            {
              ...memoryPeople(ctx.store, ctx.me),
              phoneInfo: async () => (linked === null ? null : { linked, linkedAt: null, lastSeenAt: null }),
            } as never
          }
          invites={ctx.invites}
          me={me}
          person={kid}
        >
          <FamilyList patient onBack={vi.fn()} invite={vi.fn()} connect={connect} move={vi.fn()} />
        </AppProvider>,
      )
    for (const linked of [false, true, null]) {
      const r = draw(linked)
      await settle()
      // 서버에 못 물으면(null) 폰 바꿨을 때의 줄
      expect(screen.queryAllByTestId('X7L-connect').length).toBe(linked === false ? 1 : 0)
      expect(screen.queryAllByTestId('X7L-move').length).toBe(linked === false ? 0 : 1)
      if (linked === false) await click(screen.getByTestId('X7L-connect'))
      r.unmount()
    }
    expect(connect).toHaveBeenCalledTimes(1)
  })
  it('UT-X3-03: 챙기는 가족이 없으면 "아직 연결된 가족(보호자)가 없어요"', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    render(ctx, me, me)
    await settle()
    expect(screen.getByText('아직 연결된 가족(보호자)가 없어요')).toBeTruthy()
  })
  it('UT-X3-04: 대신 적기 2명 → 한 명의 대신 적기를 끄면 안내 후 보기만으로 바뀜', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [{ name: '아빠', permission: 'manage' }])
    render(ctx, me, kid)
    await settle()
    await click(inRow('아빠', '대신 적기 끄기'))
    expect(await screen.findByText(/끄면 기록을 볼 수는 있지만/)).toBeTruthy()
    await click(screen.getAllByRole('button', { name: '대신 적기 끄기' }).at(-1)!)
    await waitFor(async () => expect((await links(ctx, kid)).filter((l) => l.permission === 'view').length).toBe(1))
  })
  it('UT-X3-05: 보기만 가족의 대신 적기를 켜면 안내 후 바뀜', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [{ name: '아빠', permission: 'view' }])
    render(ctx, me, kid)
    await settle()
    await click(inRow('아빠', '대신 적기 켜기'))
    expect((await screen.findAllByText(/켜면 대신 답하고/)).length).toBeGreaterThan(0)
    await click(screen.getAllByRole('button', { name: '대신 적기 켜기' }).at(-1)!)
    await waitFor(async () => expect((await links(ctx, kid)).filter((l) => l.permission === 'view').length).toBe(0))
  })
  it('UT-X3-06: 대신 적기 가족이 한 명뿐이면 그 사람의 "대신 적기 끄기"가 막히고 까닭이 보임', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [{ name: '아빠', permission: 'view' }])
    render(ctx, me, kid)
    await settle()
    expect(await screen.findByText(/대신 적는 가족\(보호자\)가 한 명이라/)).toBeTruthy()
    expect((inRow('엄마', '대신 적기 끄기') as HTMLButtonElement).disabled).toBe(true)
  })
  it('UT-X3-07: 가족 연결 끊기(한 명이면 고르지 않고 바로 물음) → 그 연결이 지워짐', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [{ name: '아빠', permission: 'view' }])
    render(ctx, me, kid)
    await settle()
    await click(screen.getByTestId('X7L-cut-go'))
    expect(screen.getByText('아빠와 연결을 끊을까요?')).toBeTruthy()
    await click(screen.getByRole('button', { name: '연결 끊기' }))
    await waitFor(async () => expect((await links(ctx, kid)).length).toBe(1))
  })
  it('UT-X3-08: 환자 연결 끊기 → 연결이 지워지고 보던 사람이 나로 바뀜', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [{ name: '아빠', permission: 'manage' }])
    render(ctx, me, kid, true)
    await settle()
    await click(screen.getByTestId('X7L-leave-go'))
    expect(screen.getByText('하늘과 연결을 끊을까요?')).toBeTruthy()
    await click(screen.getByRole('button', { name: '연결 끊기' }))
    await waitFor(async () => expect((await links(ctx, kid)).some((l) => l.guardian_id === me)).toBe(false))
  })

  it('UT-X7L-C02: 가족이 둘이면 누구와 끊을지 먼저 고름 · 고른 사람만 끊김', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [
      { name: '아빠', permission: 'view' },
      { name: '이모', permission: 'view' },
    ])
    render(ctx, me, kid)
    await settle()
    await click(screen.getByTestId('X7L-cut-go'))
    expect(screen.getByText('누구와 연결을 끊을까요?')).toBeTruthy()
    expect((await links(ctx, kid)).length).toBe(3)
    await click(screen.getByRole('button', { name: '이모' }))
    expect(screen.getByText('이모와 연결을 끊을까요?')).toBeTruthy()
    await click(screen.getByRole('button', { name: '연결 끊기' }))
    await waitFor(async () => expect((await links(ctx, kid)).length).toBe(2))
  })
  /** 초대 메뉴가 나오는 때(희성님 1/1): [보는 폰, 환자 폰 종류, 환자 폰 연결, 환자 초대, 가족 초대] */
  it.each([
    ['보호자', 'own', true, false, false],
    ['보호자', 'own', false, true, true],
    ['보호자', 'none', false, true, true],
    ['보호자', 'child', true, false, true],
    ['보호자', 'child', false, true, true],
    ['환자', 'own', true, false, true],
  ] as const)(
    'UT-X7L-C03 %s 폰 · 환자 폰 %s · 연결 %s: 환자 초대 %s · 가족 초대 %s',
    async (who, kind, linked, p, f) => {
      const { ctx, me } = await selfCtx(1985, '엄마')
      const kid = await memoryPeople(ctx.store, ctx.me).createOther({
        display_name: '하늘',
        birth_year: 2016,
        relation: 'child',
        phone_kind: kind,
      })
      const people = {
        ...memoryPeople(ctx.store, ctx.me),
        phoneInfo: async () => ({ linked, linkedAt: null, lastSeenAt: null }),
        patientPhone: async () => linked,
      }
      const draw = (patient: boolean) =>
        rtl(
          <AppProvider
            store={ctx.store}
            people={people as never}
            invites={ctx.invites}
            me={who === '환자' ? kid : me}
            person={kid}
          >
            <FamilyList patient={patient} onBack={vi.fn()} invite={vi.fn()} connect={vi.fn()} join={vi.fn()} />
          </AppProvider>,
        )
      const family = draw(false)
      await settle()
      expect(screen.queryByTestId('X7L-connect')).toBeNull()
      expect(screen.queryByTestId('X7L-leave')).toBeNull()
      expect(screen.queryAllByTestId('X7L-invite').length).toBe(f ? 1 : 0)
      expect(screen.queryAllByTestId('X7L-patient-invites').length).toBe(f ? 0 : 1)
      if (f) expect(screen.getByTestId('X7L-invite').textContent).toBe('＋ 가족(보호자) 추가로 초대하기')
      expect(screen.queryByTestId('X7L-join')).toBeNull()
      family.unmount()
      if (who === '환자') return // 환자 폰에는 환자 연결 줄이 없다
      draw(true)
      await settle()
      expect(screen.queryAllByTestId('X7L-connect').length).toBe(p ? 1 : 0)
      expect(screen.queryByTestId('X7L-invite')).toBeNull()
      expect(screen.queryByTestId('X7L-family')).toBeNull()
      expect(screen.getByTestId('X7L-leave')).toBeTruthy()
    },
  )
})
