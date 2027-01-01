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
const render = (ctx: Ctx, me: string, person: string) =>
  renderWith(<FamilyList onBack={vi.fn()} invite={vi.fn()} />, ctx, me, person)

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
        <FamilyList onBack={vi.fn()} invite={vi.fn()} />
      </AppProvider>,
    )
    expect(await screen.findByText(/아직 연결되지 않았어요/)).toBeTruthy()
  })
  it('UT-X7L-C01: 환자 폰이 연결 안 됐을 때만 [○○ 폰 연결하기], 연결되면 그 자리에 새 폰 연결해 주기', async () => {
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
          <FamilyList onBack={vi.fn()} invite={vi.fn()} connect={connect} move={vi.fn()} />
        </AppProvider>,
      )
    for (const linked of [false, true, null]) {
      const r = draw(linked)
      await settle()
      // 서버에 못 물으면(null) 지금처럼 새 폰 연결해 주기
      expect(screen.queryAllByTestId('X7L-connect').length).toBe(linked === false ? 1 : 0)
      expect(screen.queryAllByTestId('X7L-move').length).toBe(linked === false ? 0 : 1)
      if (linked === false) await click(screen.getByTestId('X7L-connect-go'))
      r.unmount()
    }
    expect(connect).toHaveBeenCalledTimes(1)
  })
  it('UT-X3-03: 같이 보는 가족이 없으면 "아직 같이 보는 가족이 없어요"', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    render(ctx, me, me)
    await settle()
    expect(screen.getByText('아직 같이 보는 가족이 없어요')).toBeTruthy()
  })
  it('UT-X3-04: 대신 적기 2명 → 한 명의 대신 적기를 끄면 안내 후 보기만으로 바뀜', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [{ name: '아빠', permission: 'manage' }])
    render(ctx, me, kid)
    await settle()
    await click(inRow('아빠', '바꾸기'))
    expect(await screen.findByText(/끄면 기록을 볼 수는 있지만/)).toBeTruthy()
    await click(screen.getByRole('button', { name: '대신 적기 끄기' }))
    await waitFor(async () => expect((await links(ctx, kid)).filter((l) => l.permission === 'view').length).toBe(1))
  })
  it('UT-X3-05: 보기만 가족의 대신 적기를 켜면 안내 후 바뀜', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [{ name: '아빠', permission: 'view' }])
    render(ctx, me, kid)
    await settle()
    await click(inRow('아빠', '바꾸기'))
    expect((await screen.findAllByText(/켜면 대신 답하고/)).length).toBeGreaterThan(0)
    await click(screen.getByRole('button', { name: '대신 적기 켜기' }))
    await waitFor(async () => expect((await links(ctx, kid)).filter((l) => l.permission === 'view').length).toBe(0))
  })
  it('UT-X3-06: 대신 적기 가족이 한 명뿐이면 그 사람의 "바꾸기"가 막히고 까닭이 보임', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [{ name: '아빠', permission: 'view' }])
    render(ctx, me, kid)
    await settle()
    expect(await screen.findByText(/대신 적는 가족이 한 명이라/)).toBeTruthy()
    expect((inRow('엄마', '바꾸기') as HTMLButtonElement).disabled).toBe(true)
  })
  it('UT-X3-07: 다른 가족 빼기 → 그 연결이 지워짐', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [{ name: '아빠', permission: 'view' }])
    render(ctx, me, kid)
    await settle()
    await click(inRow('아빠', '빼기'))
    const ok = await screen.findAllByRole('button', { name: '빼기' })
    await click(ok[ok.length - 1])
    await waitFor(async () => expect((await links(ctx, kid)).length).toBe(1))
  })
  it('UT-X3-08: 내가 챙기는 사람 "그만 보기" → 연결이 지워지고 보던 사람이 나로 바뀜', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await kidOf(ctx, [{ name: '아빠', permission: 'manage' }])
    render(ctx, me, kid)
    await settle()
    await click((await screen.findAllByRole('button', { name: '그만 보기' }))[0])
    const sheetBtns = await screen.findAllByRole('button', { name: '그만 보기' })
    await click(sheetBtns[sheetBtns.length - 1])
    await waitFor(async () => expect((await links(ctx, kid)).some((l) => l.guardian_id === me)).toBe(false))
  })
})
