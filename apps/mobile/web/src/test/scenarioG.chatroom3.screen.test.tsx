// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { ChatRoom } from '../screens/ChatRoom'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 3차(대화방 C1): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const noop = () => undefined
const goMock = () => vi.fn<(to: string) => void>()
type P = Partial<React.ComponentProps<typeof ChatRoom>>
const room = (p: P = {}) => (
  <ChatRoom onBack={noop} addMed={noop} go={goMock()} openBundle={noop} openTime={noop} openSheet={noop} {...p} />
)

/** 오늘 00:00 약 하나(언제 열어도 이미 지난 물음) */
async function med(ctx: Ctx, person: string, hm = '00:00', extra: Record<string, unknown> = {}) {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: person, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('medication', {
    id: newId(),
    person_id: person,
    bundle_id: b,
    name: '약A',
    source: 'manual',
    prescribed_date: todayIso(),
    days_supply: 30,
    ends_date: null,
    ...extra,
  })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: person,
    bundle_id: b,
    slot: null,
    fixed_time: hm,
    starts_date: todayIso(),
    ends_date: null,
  })
  return b
}
const BUTTONS: Record<string, string[]> = {
  SC01: ['괜찮아요', '불편해요'],
  SC07: ['지금 적기', '당분간 알림 쉬기', '괜찮아요'],
  SC15: ['새 약 넣기', '그만 먹어요', '알았어요'],
  SC13: ['코드 보기', '알았어요'],
}
async function ask(
  ctx: Ctx,
  person: string,
  code: string,
  body: string,
  subject = `scenario:${code}:t`,
  at = Date.now() - 60_000,
) {
  const r = (await ctx.store.select('chat_room', { person_id: person, kind: 'yeonami' }))[0]
  const id = newId()
  const btns = BUTTONS[code]
  if (btns && !(await ctx.store.select('scenario_def', { code })).length)
    await ctx.store.write('scenario_def', { id: newId(), code, buttons: JSON.stringify(btns) })
  await ctx.store.write('chat_message', {
    id,
    person_id: person,
    room_id: r.id,
    sender_kind: 'yeonami',
    kind: 'question',
    scenario_code: code,
    subject_key: subject,
    body,
    state: 'open',
    quiet: false,
    created_at: new Date(at).toISOString(),
  })
  return id
}
/** 본인 방 + 가족(보호자) 한 명이 이어진 상태 */
async function withFamily(ctx: Ctx, me: string) {
  const g = newId()
  await ctx.store.write('person', {
    id: g,
    display_name: '엄마',
    birth_year: 1960,
    relation: 'parent',
    phone_kind: 'own',
  })
  await ctx.store.write('care_link', { id: newId(), person_id: me, guardian_id: g, permission: 'manage' })
}
const stable = async (ctx: Ctx, me: string) => {
  // 알림·정확한 알람이 켜진 폰, 병 이름·약·가족이 있는 사람 → 남은 준비 띠가 없다
  await ctx.store.write('person', { id: me, conditions: '[병 이름 1]' })
  await withFamily(ctx, me)
}
const prepText = () => screen.queryByTestId('C1-prep')?.textContent ?? ''

describe('C1 남은 준비 띠', () => {
  it('UT-C1-12: 알림이 꺼져 있으면 할 일에 "알림 켜기"', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me, '23:59')
    ctx.store.alarmStatus = async () => ({ notifications: false, exactAlarm: false })
    renderWith(room(), ctx, me, me)
    await waitFor(() => expect(prepText()).toContain('알림'))
    await click(screen.getByTestId('C1-prep'))
    expect(screen.getByText('알림 켜기')).toBeTruthy()
  })
  it('UT-C1-13: 알림은 켜고 정확한 알람만 꺼짐 → "정확한 시간 켜기"만', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me, '23:59')
    ctx.store.alarmStatus = async () => ({ notifications: true, exactAlarm: false })
    renderWith(room(), ctx, me, me)
    await waitFor(() => expect(prepText()).toContain('정확한 시간'))
    await click(screen.getByTestId('C1-prep'))
    expect(screen.getByText('정확한 시간 켜기')).toBeTruthy()
    expect(screen.queryByText('알림 켜기')).toBeNull()
  })
  it('UT-C1-14: 알림·정확한 알람이 둘 다 켜짐 → 알림 안내가 없음', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me, '23:59')
    renderWith(room(), ctx, me, me)
    await settle()
    await click(screen.getByTestId('C1-prep'))
    expect(screen.queryByText('알림 켜기')).toBeNull()
    expect(screen.queryByText('정확한 시간 켜기')).toBeNull()
  })
  it('UT-C1-15: 가족이 없으면 "가족(보호자) 초대하기"', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me, '23:59')
    renderWith(room(), ctx, me, me)
    await settle()
    await click(screen.getByTestId('C1-prep'))
    expect(screen.getByText('가족(보호자) 초대하기')).toBeTruthy()
  })
  it('UT-C1-16: 아이 폰이 안 이어졌으면 "하늘 폰 연결"', async () => {
    const { ctx, me } = await selfCtx()
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    await med(ctx, kid, '23:59')
    renderWith(room(), ctx, me, kid)
    await waitFor(() => expect(prepText()).toContain('아이 폰'))
    await click(screen.getByTestId('C1-prep'))
    expect(screen.getByText('하늘 폰 연결')).toBeTruthy()
  })
  it('UT-C1-17: 병 이름이 없으면 "병 이름 적기"', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me, '23:59')
    renderWith(room(), ctx, me, me)
    await settle()
    await click(screen.getByTestId('C1-prep'))
    expect(screen.getByText('병 이름 적기')).toBeTruthy()
  })
  it('UT-C1-18: 약이 없으면 "먹는 약 적기"', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(room(), ctx, me, me)
    await settle()
    await click(screen.getByTestId('C1-prep'))
    expect(screen.getByText('먹는 약 적기')).toBeTruthy()
  })
  it('UT-C1-19: 이름만 넣은 약(기간 없음)이면 "약 기간 채우기"', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me, '23:59', { days_supply: null, ends_date: null })
    renderWith(room(), ctx, me, me)
    await settle()
    await click(screen.getByTestId('C1-prep'))
    expect(screen.getByText('약 기간 채우기')).toBeTruthy()
  })
  it('UT-C1-20: 안내를 모두 처리하면 남은 준비 띠가 사라짐', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me, '23:59')
    await stable(ctx, me)
    renderWith(room(), ctx, me, me)
    await settle()
    expect(screen.queryByTestId('C1-prep')).toBeNull()
  })
  it('IT-R-039N: 남은 준비는 처리한 것만 사라지고, 다 하면 칸이 사라짐', async () => {
    const { ctx, me } = await selfCtx()
    const items = async () => {
      cleanup()
      renderWith(room({ addMed: vi.fn() }), ctx, me, me)
      await settle()
      const band = screen.queryByTestId('C1-prep')
      if (!band) return []
      await click(band)
      return ['먹는 약 적기', '가족(보호자) 초대하기', '병 이름 적기'].filter((label) => screen.queryByText(label))
    }
    expect(await items()).toEqual(['먹는 약 적기', '가족(보호자) 초대하기', '병 이름 적기'])
    await med(ctx, me, '23:59')
    expect(await items()).toEqual(['가족(보호자) 초대하기', '병 이름 적기'])
    await withFamily(ctx, me)
    expect(await items()).toEqual(['병 이름 적기'])
    await ctx.store.write('person', { id: me, conditions: '[병 이름 1]' })
    expect(await items()).toEqual([])
  })
  it('남은 준비 띠 한 줄을 누르면 그 일로 간다(약 적기 → addMed)', async () => {
    const { ctx, me } = await selfCtx()
    const addMed = vi.fn()
    renderWith(room({ addMed }), ctx, me, me)
    await settle()
    await click(screen.getByTestId('C1-prep'))
    await click(screen.getByText('먹는 약 적기'))
    expect(addMed).toHaveBeenCalled()
  })
  it('UT-C1-21: 오늘 약을 다 답하면 "오늘 약을 다 챙겼어요"', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me)
    renderWith(room(), ctx, me, me)
    await settle()
    await click(await screen.findByText('✓ 먹었어요'))
    await waitFor(() => expect(screen.getByText('오늘 약을 다 챙겼어요')).toBeTruthy())
  })
})

describe('C1 답 줄 · 기록 줄', () => {
  it('UT-C1-05: 약에 답하면 대화에 답한 기록 줄(먹었어요)이 보임', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me)
    renderWith(room(), ctx, me, me)
    await settle()
    await click(await screen.findByText('✓ 먹었어요'))
    const a = await screen.findByTestId('C2-answer')
    expect(a.textContent).toContain('먹었어요')
  })
  it('UT-C1-10: 안 먹어요 → 기록 줄 "안 먹어요"', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me)
    renderWith(room(), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '안 먹어요' }))
    const a = await screen.findByTestId('C2-answer')
    expect(a.textContent).toContain('안 먹어요')
  })
  it('UT-C1-11: 기록된 줄의 "시각 고치기" → 먹은 시각 시트(C10) 열림', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me)
    renderWith(room(), ctx, me, me)
    await settle()
    await click(await screen.findByText('✓ 먹었어요'))
    await click(await screen.findByTestId('C2-taken-at'))
    expect(await screen.findByTestId('C10-save')).toBeTruthy()
  })
  it('UT-C1-11b: 기록 줄 시각은 답 말풍선과 같은 줄(msg-row)에 놓임', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me)
    renderWith(room(), ctx, me, me)
    await settle()
    await click(await screen.findByText('✓ 먹었어요'))
    const stamp = await screen.findByTestId('C2-taken-at')
    const row = stamp.closest('.msg-row')
    const ans = screen.getByTestId('C2-answer')
    // 줄 방향은 답 말풍선과 같다(내 답이면 me → 시각이 왼쪽, 가족 답이면 오른쪽)
    expect(row?.classList.contains('me')).toBe(ans.classList.contains('me'))
    expect(row?.contains(screen.getByTestId('C2-answer'))).toBe(true)
  })
  it('UT-C1-07: 보호자가 아이 방을 열면 물음 버튼이 "먹였어요"', async () => {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    await med(ctx, kid)
    renderWith(room(), ctx, me, kid)
    await settle()
    expect(await screen.findByText('✓ 먹였어요')).toBeTruthy()
  })
  it('UT-C1-08: 보호자가 어른 방을 열면 물음 버튼이 "대신 적기"', async () => {
    const { ctx, me } = await selfCtx(1985, '딸')
    const mom = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '엄마',
      birth_year: 1955,
      relation: 'parent',
      phone_kind: 'own',
    })
    await med(ctx, mom)
    renderWith(room(), ctx, me, mom)
    await settle()
    const bar = await screen.findByTestId('C1-answer-bar')
    expect(within(bar).getByRole('button', { name: /대신 적기/ })).toBeTruthy()
  })
})

describe('C1 시나리오 카드 버튼', () => {
  const open = async (code: string, body: string, subject?: string) => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me, '23:59')
    await ask(ctx, me, code, body, subject)
    const go = goMock()
    const extra = { openBundle: vi.fn(), openSheet: vi.fn(), openTime: vi.fn() }
    renderWith(room({ go, ...extra }), ctx, me, me)
    await settle()
    return { ctx, me, go, ...extra }
  }
  const press = async (name: string) => click(await screen.findByRole('button', { name }))
  it('UT-C1-26: SC01 "불편해요" → 아픈 곳 기록(symptom)으로', async () => {
    const { go } = await open('SC01', '새 약을 먹고 불편한 곳은 없어요?')
    await press('불편해요')
    expect(go).toHaveBeenCalledWith('symptom')
  })
  it('UT-C1-27: SC07 "지금 적기" → 밤 정리로', async () => {
    const { go } = await open('SC07', '오늘 몸 상태를 적어 둘까요?')
    await press('지금 적기')
    expect(go).toHaveBeenCalledWith('night')
  })
  it('UT-C1-28: SC07 "당분간 알림 쉬기" → 알림 쉬기 시트', async () => {
    await open('SC07', '오늘 몸 상태를 적어 둘까요?')
    await press('당분간 알림 쉬기')
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
  })
  it('UT-C1-30: SC15 "새 약 넣기" → 약 추가로', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me, '23:59')
    await ask(ctx, me, 'SC15', '약이 곧 끝나요', 'SC15:x')
    const go = goMock()
    renderWith(room({ go }), ctx, me, me)
    await settle()
    await press('새 약 넣기')
    expect(go).toHaveBeenCalledWith('add')
  })
  it('UT-C1-31: SC15 "그만 먹어요"(bundle:) → 그 묶음 고치기로', async () => {
    const { ctx, me } = await selfCtx()
    const b = await med(ctx, me, '23:59')
    await ask(ctx, me, 'SC15', '약이 곧 끝나요', `bundle:${b}`)
    const openBundle = vi.fn()
    renderWith(room({ openBundle }), ctx, me, me)
    await settle()
    await press('그만 먹어요')
    expect(openBundle).toHaveBeenCalledWith(b)
  })
  it('UT-C1-32: SC13 "코드 보기" → 초대로', async () => {
    const { go } = await open('SC13', '초대 코드가 곧 끝나요')
    await press('코드 보기')
    expect(go).toHaveBeenCalledWith('invite')
  })
  it('UT-C1-34: 버튼 없는 시나리오(SC10)는 "알았어요" 하나로 닫힘', async () => {
    const { ctx } = await open('SC10', '알려 드려요')
    await press('알았어요')
    await waitFor(async () => {
      const m = (await ctx.store.select('chat_message', { scenario_code: 'SC10' }))[0]
      expect(m.state).toBe('answered')
    })
  })
})
