import { act, fireEvent } from '@testing-library/react'
import { vi } from 'vitest'
import { newId, todayIso } from '../data/store'
import { ChatRoom } from '../screens/ChatRoom'
import type { Ctx } from './render'

/** 시나리오 연결 4차 공통 도우미(대화방): 약 한 줄 · 여남이 물음 · 방 그리기 */
export const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const noop = () => undefined
type P = Partial<React.ComponentProps<typeof ChatRoom>>
export const room = (p: P = {}) => (
  <ChatRoom
    onBack={noop}
    addMed={noop}
    go={vi.fn<(to: string) => void>()}
    openBundle={noop}
    openTime={noop}
    openSheet={noop}
    {...p}
  />
)

export async function med(ctx: Ctx, person: string, hm = '00:00', extra: Record<string, unknown> = {}) {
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
export const BUTTONS: Record<string, string[]> = {
  SC01: ['괜찮아요', '불편해요'],
  SC02: ['나아졌어요', '그대로예요', '더 아파요'],
  SC05: ['넣어 둘게요', '괜찮아요'],
  SC07: ['지금 적기', '당분간 알림 쉬기', '괜찮아요'],
  SC15: ['새 약 넣기', '그만 먹어요', '알았어요'],
  SC13: ['코드 보기', '알았어요'],
  SC14: ['볼게요', '나중에'],
  SC16: ['진료 한 장에 넣기', '괜찮아요'],
}
export async function ask(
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
