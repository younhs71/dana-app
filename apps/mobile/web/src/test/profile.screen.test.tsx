// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppProvider } from '../app/context'
import { memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { More } from '../screens/More'
import { Profile, profileFacts, ThisPhone } from '../screens/Profile'
import { FamilyList, MyInfo } from '../screens/Settings'
import { KidPhoneSettings } from '../screens/KidSettings'
import { markSynced } from '../app/lastSync'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/**
 * 프로필 · 연결 관리 · 이 폰(명세 v4.24 · 와이어프레임 B4 v4.19 X7p · X7L · X7d, X3 합침).
 * 페르소나 4종: 환자 혼자 · 환자+보호자 · 보호자만(가상 환자) · 아이 폰. 사람 이름은 지어낸 것(하늘이 · 엄마).
 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const noop = () => undefined
const more = () => (
  <More
    tab={noop}
    lifeTime={noop}
    places={noop}
    records={noop}
    invite={noop}
    patient={noop}
    visit={noop}
    alarm={noop}
    info={noop}
    display={noop}
    profile={noop}
  />
)
const profile = (info = vi.fn()) => (
  <Profile onBack={noop} info={info} face={noop} phones={noop} connections={noop} thisPhone={noop} reset={noop} />
)
/** B4 v4.69: 연결 관리는 더보기 '가족' 묶음(X1-family). 프로필과 같이 그려 확인 */
const profileAndMore = () => (
  <>
    {profile()}
    {more()}
  </>
)

/** 환자+보호자: 환자 폰(나)에 엄마가 이어짐 */
async function withMom(ctx: Ctx, me: string, permission = 'manage') {
  const mom = newId()
  await ctx.store.write('person', { id: mom, display_name: '서연', relation: 'parent', phone_kind: 'own' })
  await ctx.store.write('care_link', {
    id: newId(),
    person_id: me,
    guardian_id: mom,
    guardian_name: '엄마',
    permission,
  })
  return mom
}

/** 보호자만: 보호자(나)가 만든 가상 환자 하늘이(폰 없음) */
async function guardianOnly() {
  const { ctx, me } = await selfCtx(1980, '서연')
  const kid = await memoryPeople(ctx.store, ctx.me).createOther({
    display_name: '하늘이',
    birth_year: 1995,
    relation: 'other',
    phone_kind: 'none',
    guardian_name: '엄마',
  })
  return { ctx, me, kid }
}

describe('UT-X7p 프로필 머리 카드 · 페르소나 4종', () => {
  it('UT-X7p-01 환자 혼자: 환자 · 민지 방 · 가족(보호자) 없음', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    renderWith(profileAndMore(), ctx, me, me)
    await settle()
    expect(screen.getByTestId('X7p-head-role').textContent).toBe('환자')
    expect(screen.getByTestId('X7p-head-room').textContent).toBe('민지 방')
    expect(within(screen.getByTestId('X1-family')).getByText('초대하기')).toBeTruthy()
    expect(screen.queryByTestId('X1-patient')).toBeNull()
    // 캐릭터가 없으면 이름 첫 글자. B4 v4.69: 환자도 '내 사진 · 캐릭터' 줄(사진만 올림, 캐릭터는 C-1대로)
    expect(screen.getByTestId('X7p-head').textContent).toContain('민')
    expect(screen.getByTestId('X7p-face').textContent).toContain('가족 폰에도 보여요 · 아직 없어요')
    expect(screen.queryByTestId('X7p-connections')).toBeNull()
    expect(screen.getByTestId('X7p-basic').textContent).toContain('민지 · 1990년대')
    expect(screen.getByTestId('X7p-cond')).toBeTruthy()
  })
  it('UT-X7p-02 환자+보호자: 민지 · 엄마 방 · 가족(보호자) 1명 · 엄마(서연)', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    await withMom(ctx, me)
    renderWith(profileAndMore(), ctx, me, me)
    await waitFor(() => expect(screen.getByTestId('X7p-head-room').textContent).toBe('민지 · 엄마 방'))
    expect(within(screen.getByTestId('X1-family')).getByText('1명')).toBeTruthy()
  })
  it('UT-X7p-03 보호자만: 보호자 · 하늘이 방 · 환자 1명, 병 줄 없음 · 내 캐릭터 있음', async () => {
    const { ctx, me, kid } = await guardianOnly()
    renderWith(profileAndMore(), ctx, me, kid)
    await waitFor(() => expect(screen.getByTestId('X7p-head-role').textContent).toBe('보호자'))
    expect(screen.getByTestId('X7p-head-room').textContent).toBe('하늘이 방')
    expect(within(screen.getByTestId('X1-family')).getByText('나만')).toBeTruthy()
    expect(screen.getByTestId('X1-patient').textContent).toContain('하늘이')
    expect(screen.queryByTestId('X7p-cond')).toBeNull()
    expect(screen.getByTestId('X7p-face')).toBeTruthy()
  })
  it.each([
    [true, '하늘이 · 연결됨', false],
    [false, '하늘이', true],
    [null, '하늘이', false],
  ])('UT-X1-24 더보기 환자 연결 줄: 환자 폰 연결 %s', async (linked, value, invite) => {
    const { ctx, me, kid } = await guardianOnly()
    const people = { ...memoryPeople(ctx.store, ctx.me), patientPhone: async () => linked }
    render(
      <AppProvider store={ctx.store} people={people} invites={ctx.invites} account={ctx.account} me={me} person={kid}>
        {more()}
      </AppProvider>,
    )
    await settle()
    const row = within(screen.getByTestId('X1-patient'))
    expect(row.getByText(value)).toBeTruthy()
    expect(row.queryAllByText('초대하기').length).toBe(invite ? 1 : 0)
  })
  it('UT-X7p-04 아이 폰: F5 안에 같은 머리 카드(아이 · 읽기 전용, 누르는 곳 없음)', async () => {
    const { ctx, me } = await selfCtx(1980, '서연')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘이',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
      guardian_name: '엄마',
    })
    renderWith(<KidPhoneSettings onBack={noop} phrases={noop} />, ctx, me, kid)
    await waitFor(() => expect(screen.getByTestId('F5-head-role').textContent).toBe('아이'))
    expect(within(screen.getByTestId('F5-head')).queryAllByRole('button')).toHaveLength(0)
    expect(screen.getByTestId('F5-head').textContent).toContain('하늘이')
  })
  it('UT-X7p-05 줄 → X7(기본 정보 · 병 · 동의 · 내보내기 칸으로)', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    const info = vi.fn()
    renderWith(profile(info), ctx, me, me)
    await settle()
    await click(screen.getByTestId('X7p-basic'))
    await click(screen.getByTestId('X7p-cond'))
    await click(screen.getByTestId('X7p-consent'))
    await click(screen.getByTestId('X7p-export'))
    expect(info.mock.calls).toEqual([[me], [me, 'cond'], [me, 'consent'], [me, 'export']])
  })
  it('profileFacts: 더보기 프로필 줄 작은 글 = 이름 · 역할 · 가족 N명', () => {
    const everybody = [
      { id: 'me', display_name: '민지' },
      { id: 'mom', display_name: '서연' },
    ]
    const links = [{ id: 'l', person_id: 'me', guardian_id: 'mom', guardian_name: '엄마', permission: 'manage' }]
    const f = profileFacts({ me: 'me', persons: [everybody[0]], everybody, links, guardianPhone: false })
    expect(f.summary).toBe('민지 · 환자 · 가족(보호자) 1명')
    expect(f.role).toBe('환자')
  })
})

describe('UT-X1 더보기 프로필 카드(희성님 1/1 확정)', () => {
  it('UT-X1-22: 맨 위 카드에 이름 · 역할 · 가족, 환자 폰의 연결 묶음은 가족(보호자) 연결 · 급할 때 걸 번호', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    await withMom(ctx, me)
    const [phones, profile, invite] = [vi.fn(), vi.fn(), vi.fn()]
    renderWith(<More {...more().props} profile={profile} phones={phones} invite={invite} />, ctx, me, me)
    await waitFor(() =>
      expect(screen.getByTestId('X1-profile').textContent).toContain('민지환자가족(보호자) 1명 · 엄마(서연)'),
    )
    expect(screen.queryByTestId('X1-patient')).toBeNull()
    fireEvent.click(screen.getByTestId('X1-profile'))
    fireEvent.click(screen.getByTestId('X1-phones'))
    fireEvent.click(screen.getByTestId('X1-family'))
    for (const f of [phones, profile, invite]) expect(f).toHaveBeenCalledTimes(1)
  })
})

describe('UT-X7L 연결 관리(X3 합침) · 페르소나별', () => {
  const draw = (ctx: Ctx, me: string, person: string, info = vi.fn(), patient = false) =>
    renderWith(<FamilyList patient={patient} onBack={noop} invite={noop} info={info} />, ctx, me, person)
  it('UT-X7L-01 환자 혼자: 가족(보호자) · 아직 없어요 · 아래 + 가족(보호자) 초대하기', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    draw(ctx, me, me)
    await settle()
    expect(screen.getByText('가족(보호자)')).toBeTruthy()
    expect(screen.getByText('아직 연결된 가족(보호자)가 없어요')).toBeTruthy()
    expect(screen.getByTestId('X7L-invite').textContent).toBe('＋ 가족(보호자) 초대하기')
    // 보기만 하고 나가는 길(희성님 12/26 05:02): 닫기 = 앞 화면
    fireEvent.click(screen.getByTestId('X7L-close'))
    await waitFor(() => expect(document.querySelector('[data-screen-id="X7L"]')).toBeNull())
    expect(screen.getByRole('heading', { name: '가족(보호자) 연결' })).toBeTruthy()
  })
  it('UT-X7L-02 환자+보호자: 엄마(서연) 줄 · 첫 글자 · 가족 연결 끊기 → 연결이 지워짐', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    const mom = await withMom(ctx, me, 'view')
    draw(ctx, me, me)
    const row = (await screen.findByText('엄마(서연)')).closest('.place-row') as HTMLElement
    expect(row.querySelector('.pf-letter')?.textContent).toBe('엄')
    expect(row.textContent).toContain('대신 적기 끔알림: 안 받음')
    await click(screen.getByTestId('X7L-cut-go'))
    await click(screen.getByRole('button', { name: '연결 끊기' }))
    await waitFor(async () => {
      const live = (await ctx.store.select('care_link', { person_id: me, guardian_id: mom })).filter(
        (l) => !l.deleted_at,
      )
      expect(live).toHaveLength(0)
    })
  })
  it('UT-X7L-03 보호자만: 환자 · 환자 연결 끊기(혼자라 꺼짐) · 하늘이 이름 바꾸기 → X7', async () => {
    const { ctx, me, kid } = await guardianOnly()
    const info = vi.fn()
    draw(ctx, me, kid, info, true)
    await waitFor(() => expect(screen.getByText('환자')).toBeTruthy())
    await waitFor(() => expect((screen.getByTestId('X7L-leave-go') as HTMLButtonElement).disabled).toBe(true))
    await click(within(screen.getByText('하늘이 이름 바꾸기').closest('.row') as HTMLElement).getByRole('button'))
    expect(info).toHaveBeenCalledWith(kid)
  })
  it('UT-X7L-04 보호자만: 가상 환자 이름을 X7에서 바꿈', async () => {
    const { ctx, me, kid } = await guardianOnly()
    renderWith(<MyInfo onBack={noop} who={kid} />, ctx, me, kid)
    const name = (await screen.findByLabelText('부르는 이름')) as HTMLInputElement
    await waitFor(() => expect(name.value).toBe('하늘이'))
    expect(screen.getByRole('heading', { name: '하늘이 정보' })).toBeTruthy()
    fireEvent.change(name, { target: { value: '하늘' } })
    await click(screen.getByText('고친 대로 저장'))
    await waitFor(async () => expect((await ctx.store.select('person', { id: kid }))[0].display_name).toBe('하늘'))
  })
})

describe('UT-X7 기본 정보(명세 v4.24)', () => {
  it('UT-X7-23: 바꾼 칸은 노랑으로 표시하고 안내 글이 뜸(B4 v4.26 X7-A)', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    renderWith(<MyInfo onBack={noop} />, ctx, me, me)
    const name = (await screen.findByLabelText('부르는 이름')) as HTMLInputElement
    await waitFor(() => expect(name.value).toBe('민지'))
    expect(document.querySelector('.field.changed')).toBeNull()
    fireEvent.change(name, { target: { value: '민지야' } })
    await waitFor(() => expect(document.querySelectorAll('.field.changed').length).toBe(1))
    expect(screen.getByText(/노란 칸 = 바꾼 칸/)).toBeTruthy()
  })
  it("UT-X7-21: 제목 '기본 정보' · '폰과 앱' · '새 폰으로 옮기기' 없음", async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    renderWith(<MyInfo onBack={noop} />, ctx, me, me)
    await settle()
    expect(screen.getByRole('heading', { name: '기본 정보' })).toBeTruthy()
    expect(screen.queryByText('폰과 앱')).toBeNull()
    expect(screen.queryByText('새 폰으로 옮기기')).toBeNull()
    expect(screen.queryByTestId('X7-sync')).toBeNull()
  })
  it('UT-X7-22: 보호자 본인 기본 정보에는 병 칸이 없음', async () => {
    const { ctx, me, kid } = await guardianOnly()
    renderWith(<MyInfo onBack={noop} who={me} />, ctx, me, kid)
    const name = (await screen.findByLabelText('부르는 이름')) as HTMLInputElement
    await waitFor(() => expect(name.value).toBe('서연'))
    expect(screen.queryByText('병 이름 · 처음 진단받은 해')).toBeNull()
    expect(screen.getByRole('heading', { name: '기본 정보' })).toBeTruthy()
  })
})

describe('UT-X7PH 폰 바꾸기 · 동기화(X7d)', () => {
  it('UT-X7PH-01 환자+보호자: 마지막 동기화 방금, 앱 정보 · 연결된 폰 줄 없음', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    await withMom(ctx, me)
    markSynced()
    renderWith(<ThisPhone onBack={noop} move={noop} />, ctx, me, me)
    expect(screen.getByRole('heading', { name: '폰 바꾸기 · 동기화' })).toBeTruthy()
    const last = screen.getByTestId('X7d-last')
    expect(last.textContent).toContain('내 폰과 서버의 정보를 동기화해요')
    expect(last.textContent).toContain('마지막 동기화 방금')
    // 순서: 옮기기 → 동기화 (희성님 12/26)
    const move = screen.getByTestId('X7d-move')
    expect(move.compareDocumentPosition(screen.getByTestId('X7d-sync')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByTestId('X7d-app')).toBeNull()
    expect(screen.queryByTestId('X7d-linked')).toBeNull()
  })
  it('UT-X7PH-02 서버 동기화하기 → 동기화했어요 · 새 폰으로 옮기기', async () => {
    const { ctx, me, kid } = await guardianOnly()
    const move = vi.fn()
    renderWith(<ThisPhone onBack={noop} move={move} />, ctx, me, kid)
    expect(screen.getByTestId('X7d-last').textContent).toContain('아직 없어요')
    await click(screen.getByTestId('X7d-sync'))
    expect(await screen.findByText('동기화했어요')).toBeTruthy()
    expect(screen.getByTestId('X7d-last').textContent).toContain('마지막 동기화 방금')
    await click(screen.getByTestId('X7d-move'))
    expect(move).toHaveBeenCalled()
  })
})

describe('UT-X1-V23 더보기 묶음', () => {
  it('UT-X1-V23: 큰 카드 둘과 줄에 지금 값', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    const dinner = (await ctx.store.select('life_time', { person_id: me })).find((r) => r.slot === 'dinner')
    await ctx.store.write('life_time', { id: dinner?.id ?? 'lt', person_id: me, slot: 'dinner', at_time: '18:20' })
    await ctx.store.write('visit', {
      id: 'v',
      person_id: me,
      starts_at: new Date(Date.now() + 9 * 86_400_000).toISOString(),
    })
    renderWith(<More {...more().props} phones={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('X1-life').textContent).toContain('8:00 · 12:30 · 18:20')
    expect(screen.getByTestId('X1-alarm').textContent).toContain('소리 + 진동')
    await waitFor(() => expect(screen.getByTestId('X1-visit').textContent).toMatch(/다음 진료 \d+월 \d+일/))
    await waitFor(() => expect(screen.getByTestId('X1-phones').textContent).toContain('아직 없어요'))
    expect(screen.getByTestId('X1-family').textContent).toContain('초대하기')
    expect(screen.getByText('보통 글자')).toBeTruthy()
  })
})
