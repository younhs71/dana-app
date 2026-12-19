// @vitest-environment jsdom
import { cleanup, act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppProvider } from '../app/context'
import { offlineInvites } from '../data/invites'
import { memoryPeople, type PushTest } from '../data/people'
import { AlarmSettings } from '../screens/Settings'
import { makeCtx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 2차(알림 X5 · 알림 시험 X5p): 시험 제목에 시나리오 ID를 둔다 */
async function open(
  push?: () => Promise<PushTest>,
  status?: Awaited<ReturnType<ReturnType<typeof makeCtx>['store']['alarmStatus']>>,
) {
  const { ctx, me } = await selfCtx()
  if (status) ctx.store.alarmStatus = async () => status
  const people = { ...memoryPeople(ctx.store, ctx.me), ...(push ? { pushTest: push } : {}) }
  render(
    <AppProvider store={ctx.store} people={people} invites={offlineInvites} me={me} person={me}>
      <AlarmSettings onBack={() => undefined} lifeTime={() => undefined} />
    </AppProvider>,
  )
  await act(async () => {
    await settle(40)
  })
  return { ctx, me }
}
const sw = (title: string) => screen.getByText(title).closest('button') as HTMLButtonElement
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const setting = async (ctx: Awaited<ReturnType<typeof open>>['ctx']) =>
  (await ctx.store.select('device_setting', {}))[0]

describe('X5 알림 스위치', () => {
  it('UT-X5-02: 알림 켜짐 → 폰 허락 줄에 "켜짐" 표시', async () => {
    await open()
    expect(screen.getAllByText('켜짐').length).toBeGreaterThanOrEqual(2)
  })
  it('UT-X5-04: 옛 APK(배터리 정보 없음) → 배터리·밤 정리 줄 숨김', async () => {
    await open()
    expect(screen.queryByText('배터리 제한 풀기')).toBeNull()
    expect(screen.queryByText('밤 정리 알람')).toBeNull()
  })
  it('UT-X5-05: 10분 전 알림 꺼짐 → 정각에 울리기 비활성, 안내', async () => {
    await open()
    expect(sw('정각에 울리기').disabled).toBe(true)
    expect(screen.getByText('미리 알림을 켜야 끌 수 있어요')).toBeTruthy()
  })
  it('UT-X5-06: 10분 전 켬 → 정각에 울리기 끔 → 안내(약 알람이 돼요)', async () => {
    const { ctx } = await open()
    await click(sw('미리 알림'))
    await waitFor(async () => expect((await setting(ctx)).pre_alarm).toBe(true))
    expect(sw('정각에 울리기').disabled).toBe(false)
    expect(screen.getByText(/끄면 .*분 전 알림이 약 알람이 돼요/)).toBeTruthy()
    await click(sw('정각에 울리기'))
    await waitFor(async () => expect((await setting(ctx)).on_time).toBe(false))
  })
  it('UT-X5-07: 먹었는지 한 번 더 묻기 → 켜고 끔(저장)', async () => {
    const { ctx } = await open()
    expect(sw('먹었는지 한 번 더 묻기').getAttribute('aria-checked')).toBe('true')
    await click(sw('먹었는지 한 번 더 묻기'))
    await waitFor(async () => expect((await setting(ctx)).ask_again).toBe(false))
    expect(sw('먹었는지 한 번 더 묻기').getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText(/답이 없으면 \d+분 뒤 한 번 더/)).toBeTruthy()
  })
  it('UT-X5-09: 몸 상태 묻기 → 켜고 끔(저장)', async () => {
    const { ctx } = await open()
    expect(sw('몸 상태 묻기').getAttribute('aria-checked')).toBe('true')
    await click(sw('몸 상태 묻기'))
    await waitFor(async () => expect((await setting(ctx)).body_ask).toBe(false))
  })
  it('밤 정리 알람: 시각 줄(밤 10:00)이 보이고 시각 바꾸기가 시각 창을 연다', async () => {
    const { ctx } = await open(undefined, { notifications: true, exactAlarm: true, battery: true })
    expect(screen.getByTestId('X5-night-time').textContent).toContain('10:00')
    await click(screen.getByTestId('X5-night-pick'))
    expect(document.querySelector('[role="dialog"]')).toBeTruthy()
    cleanup()
    void ctx
  })
})

describe('X5p 알림 시험 보내기', () => {
  const send = async () => click(screen.getByText('보내기'))
  it('UT-X5p-01: 정상 → 안내 "보냈어요…"', async () => {
    await open(async () => ({ ok: true }) as PushTest)
    await send()
    expect(await screen.findByText(/보냈어요\. 몇 초 안에 "알림 시험이에요" 알림이 오면 정상이에요/)).toBeTruthy()
  })
  it('UT-X5p-02: 서버 푸시 설정 없음 → 안내', async () => {
    await open(async () => ({ ok: false, step: 'server' }) as PushTest)
    await send()
    expect(await screen.findByText('서버에 푸시 설정이 없어요(개발팀 확인)')).toBeTruthy()
  })
  it('UT-X5p-03: 토큰 없음 → 안내', async () => {
    await open(async () => ({ ok: false, step: 'token' }) as PushTest)
    await send()
    expect(await screen.findByText(/이 폰이 아직 푸시 주소를 서버에 알리지 못했어요/)).toBeTruthy()
  })
  it('UT-X5p-04: 서버 안 닿음 → 안내', async () => {
    await open(async () => ({ ok: false, step: 'network' }) as PushTest)
    await send()
    expect(await screen.findByText('서버에 닿지 않았어요. 인터넷을 확인해 주세요')).toBeTruthy()
  })
  it('UT-X5p-05: FCM 거절 → 이유 포함 안내', async () => {
    await open(async () => ({ ok: false, step: 'fcm', reason: 'UNREGISTERED' }) as PushTest)
    await send()
    expect(await screen.findByText(/구글 알림 서버가 받지 않았어요\(UNREGISTERED\)/)).toBeTruthy()
  })
  it('UT-X5p-06: 보내는 중 → 연타 "보내는 중…" 비활성', async () => {
    let calls = 0
    await open(() => {
      calls += 1
      return new Promise<PushTest>(() => undefined)
    })
    fireEvent.click(screen.getByText('보내기'))
    expect(screen.getByText('보내는 중…')).toBeTruthy()
    fireEvent.click(screen.getByText('보내는 중…'))
    expect(calls).toBe(1)
    expect((screen.getByText('보내는 중…') as HTMLButtonElement).disabled).toBe(true)
  })
})
