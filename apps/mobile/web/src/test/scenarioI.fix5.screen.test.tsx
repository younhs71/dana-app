// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppProvider } from '../app/context'
import { offlineInvites } from '../data/invites'
import type { Transfers } from '../data/transfers'
import { setFor } from '../app/personKeys'
import { memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { BugDone } from '../screens/Help'
import { FamilyMove } from '../screens/Transfer'
import { Display } from '../screens/Display'
import { KidShell } from '../screens/Kid'
import { KidPhoneSettings } from '../screens/KidSettings'
import { SickCard } from '../screens/SickCard'
import { DEFAULT_LOOK, setLook } from '../ui/look'
import { makeCtx, renderWith, type Ctx } from './render'
import { click, room } from './scenarioH.kit'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 문구 정리(12/20 v4.16): 앱 문구에 맞춰 고친 시나리오 행을 잇는다. 시험 제목에 시나리오 ID를 둔다 */
const flush = () => act(async () => void (await settle(50)))
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
    await settle(20)
  })
}

/** 본인(엄마) 한 명. 가족을 하나 붙이고 번호는 옛 칸(guardian_phone)에 둔다 */
async function momWithFamily(opts: { phone: boolean; family: boolean }) {
  const { ctx, me } = await selfCtx(1985, '엄마')
  if (opts.family) {
    const dad = newId()
    await ctx.store.write('person', {
      id: dad,
      display_name: '아빠',
      birth_year: 1980,
      relation: 'parent',
      phone_kind: 'own',
    })
    ctx.me.id = me
    await ctx.store.write('care_link', { id: newId(), person_id: me, guardian_id: dad, permission: 'manage' })
  }
  if (opts.phone) await ctx.store.write('person', { id: me, guardian_phone: '010-1234-5678' })
  return { ctx, me }
}
const plusSheet = async () => {
  await click(await screen.findByTestId('C1-plus'))
}

describe('C5 가족 부르기(전화 걸기, A-19)', () => {
  it('UT-C5-07: 급할 때 걸 번호가 1개면 "가족 부르기 · 이름"이 전화 링크이고 알림은 가지 않음', async () => {
    const { ctx, me } = await momWithFamily({ phone: true, family: true })
    renderWith(room(), ctx, me, me)
    await settle()
    await plusSheet()
    const call = await screen.findByTestId('C5-call')
    expect(call.tagName).toBe('A')
    expect(call.getAttribute('href')).toMatch(/^tel:/)
    expect(call.textContent).toContain('가족 부르기 · 가족')
    expect(screen.getByText('급할 때 걸 번호의 가족에게 바로 전화해요')).toBeTruthy()
    expect(await ctx.store.select('chat_message', { person_id: me, kind: 'call' })).toHaveLength(0)
  })
  it('UT-C5-08: 같이 보는 가족이 없으면 ＋ 판에 가족 부르기가 없음', async () => {
    const { ctx, me } = await momWithFamily({ phone: false, family: false })
    renderWith(room(), ctx, me, me)
    await settle()
    await plusSheet()
    await screen.findByText('메시지 적기')
    expect(screen.queryByTestId('C5-call')).toBeNull()
  })
  it('UT-C5-09: 가족은 있고 번호가 없으면 가족 부르기 → "누구에게 걸까요?" 시트에 "아직 적은 번호가 없어요"', async () => {
    const { ctx, me } = await momWithFamily({ phone: false, family: true })
    renderWith(room(), ctx, me, me)
    await settle()
    await plusSheet()
    await click(await screen.findByTestId('C5-call'))
    expect(await screen.findByText('누구에게 걸까요?')).toBeTruthy()
    expect(screen.getByText('아직 적은 번호가 없어요')).toBeTruthy()
  })
})

describe('S10 아플 때 카드 · 가족 전화', () => {
  const card = async (phone: boolean) => {
    const { ctx, me } = await momWithFamily({ phone, family: false })
    const place = (await ctx.store.select('symptom_place', { person_id: me }, 'sort_order'))[0]
    renderWith(<SickCard place={place} person={me} onClose={vi.fn()} />, ctx, me, me)
    await flush()
  }
  it('UT-S10-03: 급할 때 걸 번호가 1개면 "가족에게 전화 · 이름"이 바로 전화 링크', async () => {
    await card(true)
    const a = screen.getByTestId('S10-call-family')
    expect(a.getAttribute('href')).toMatch(/^tel:/)
    expect(a.textContent).toBe('가족에게 전화 · 가족')
  })
  it('UT-S10-04: 걸 번호가 없으면 가족 전화 버튼이 안 보이고 119는 그대로', async () => {
    await card(false)
    expect(screen.queryByTestId('S10-call-family')).toBeNull()
    expect(screen.getByText('119').getAttribute('href')).toBe('tel:119')
  })
})

/** 아이 폰(엄마가 만든 하늘이) */
async function kidPhone() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = mom
  const kid = await people.createOther({
    display_name: '하늘',
    birth_year: 2016,
    relation: 'child',
    phone_kind: 'child',
  })
  setFor('dana.kidIntro', kid, '1')
  return { ctx, mom, kid }
}
const kidView = async (ctx: Ctx, kid: string) => {
  renderWith(<KidShell />, ctx, kid)
  await flush()
}

describe('아이 폰 ♪ · 내 설정 · 부모 폰 F5 알림 받기', () => {
  it('UT-KTTS-02: ♪ 소리 버튼은 "소리 없이"일 때만 숨김(소리로·진동만이면 보임)', async () => {
    const { ctx, kid } = await kidPhone()
    await kidView(ctx, kid)
    expect(at()).toBe('K4')
    expect(screen.getAllByLabelText('소리로 듣기').length).toBeGreaterThan(0)
    cleanup()
    await ctx.store.write('person_setting', { id: newId(), person_id: kid, child_voice: 'off' })
    await kidView(ctx, kid)
    expect(screen.queryByLabelText('소리로 듣기')).toBeNull()
  })
  it('UT-K10-02: 내 설정(K10) 안에서 "엄마에게 보낼 말"을 바로 고침(다른 화면으로 가지 않음)', async () => {
    const { ctx, kid } = await kidPhone()
    await kidView(ctx, kid)
    await tap('K4-settings')
    expect(at()).toBe('K10')
    expect(screen.getByText('엄마에게 보낼 말')).toBeTruthy()
    expect(screen.getByTestId('K10-list')).toBeTruthy()
  })
  it('UT-F5-03: 알림 받기 = 약 시간마다 · 약을 안 먹었을 때만 · 안 받음(기록 없을 때 15분 뒤 알림은 없어짐)', async () => {
    const { ctx, mom, kid } = await kidPhone()
    renderWith(<KidPhoneSettings onBack={() => undefined} phrases={() => undefined} />, ctx, mom, kid)
    await flush()
    expect(screen.getByText('알림 받기')).toBeTruthy()
    expect(screen.getByText(/기본은 약을 안 먹었을 때만\(약 시각 30분 뒤\)/)).toBeTruthy()
    for (const l of ['약 시간마다', '약을 안 먹었을 때만', '안 받음']) expect(screen.getByText(l)).toBeTruthy()
    expect(screen.queryByText(/15분/)).toBeNull()
    await tap('F5-norecord-off')
    await waitFor(async () => {
      const p = (await ctx.store.select('alert_pref', { person_id: kid, receiver_id: mom, kind: 'no_record' }))[0]
      expect(p.enabled).toBe(false)
    })
    await tap('F5-norecord-every')
    await waitFor(async () => {
      const p = (await ctx.store.select('alert_pref', { person_id: kid, receiver_id: mom, kind: 'on_time' }))[0]
      expect(p.enabled).toBe(true)
    })
  })
})

describe('X13a 접수 상태 · X3m 새 폰 연결해 주기 · X6 움직임', () => {
  it('UT-X13-06: 접수 뒤 상태는 받음 · 확인 중 · 고침 또는 답함 3단계', async () => {
    const { ctx, me } = await selfCtx()
    const t = {
      id: newId(),
      ref_no: 'R-2612-01',
      status: 'received',
      category: 'other',
      created_at: new Date().toISOString(),
      target_device: 'this',
    } as unknown as React.ComponentProps<typeof BugDone>['ticket']
    renderWith(<BugDone ticket={t} onOk={vi.fn()} list={vi.fn()} />, ctx, me, me)
    await flush()
    const steps = Array.from(document.querySelectorAll('.steps li')).map((l) => l.textContent ?? '')
    expect(steps).toHaveLength(3)
    expect(steps[0]).toMatch(/^받음/)
    expect(steps[1]).toContain('확인 중')
    expect(steps[2]).toContain('고침 또는 답함')
  })
  const move = async (forFamily: () => Promise<unknown>) => {
    const { ctx, me } = await selfCtx()
    render(
      <AppProvider
        store={ctx.store}
        people={memoryPeople(ctx.store, ctx.me)}
        invites={offlineInvites}
        transfers={{ forFamily } as unknown as Transfers}
        me={me}
        person={me}
      >
        <FamilyMove person={me} name="하늘이" onBack={vi.fn()} />
      </AppProvider>,
    )
    await flush()
  }
  it('UT-X7m-01: 새 폰 연결해 주기 → 번호(3+3) · 10분 한 번 안내 · "기존 사용자이신가요?"를 누르라는 안내', async () => {
    await move(async () => ({
      code: '508317',
      qr: 'dana://x',
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    }))
    expect(screen.getByText('508 317')).toBeTruthy()
    expect(screen.getByText('10분 동안 한 번 쓸 수 있어요')).toBeTruthy()
    expect(screen.getByText(/기존 사용자이신가요\?/)).toBeTruthy()
  })
  it('UT-X7m-02: 번호를 못 만들면 "번호를 만들지 못했어요. 다시 눌러 주세요"', async () => {
    await move(() => Promise.reject(new Error('x')))
    expect(await screen.findByText('번호를 만들지 못했어요. 다시 눌러 주세요')).toBeTruthy()
  })
  it('UT-X6-05: 움직임 처음 값은 "나이에 맞게"(차분하게·보통·신나게 중 하나가 아님)', async () => {
    setLook({ ...DEFAULT_LOOK })
    const { ctx, me } = await selfCtx()
    renderWith(<Display onBack={vi.fn()} />, ctx, me, me)
    await flush()
    expect(screen.getByTestId('X6-chip-motion-auto').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('X6-chip-motion-calm').getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByText(/13세 이하·75세 이상은 처음에 '차분하게'로 골라 둬요/)).toBeTruthy()
  })
})
