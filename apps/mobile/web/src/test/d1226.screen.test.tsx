// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const bridge = vi.hoisted(() => ({ scanQr: vi.fn() }))
vi.mock('@capacitor/core', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  return { ...m, Capacitor: { ...(m.Capacitor as object), isNativePlatform: () => true } }
})
vi.mock('../bridge/core', async (orig) => ({
  ...((await orig()) as object),
  DanaCore: { appInfo: async () => ({ scanQr: true }), scanQr: bridge.scanQr },
}))

import { arrive } from '../app/arrive'
import type { App } from '../app/context'
import { rememberedMe } from '../app/myself'
import { startUp } from '../app/startup'
import { knownAccount, noteAccount, offlineAccount, type Account, type Found } from '../data/account'
import { offlineInvites } from '../data/invites'
import { NeedNetwork } from '../data/people'
import { memoryStore, newId, setHeld } from '../data/store'
import { markMovePending, movePending } from '../data/transfers'
import { InviteAccept } from '../screens/Family'
import { Onboarding } from '../screens/Onboarding'
import { Profile } from '../screens/Profile'
import { MyInfo } from '../screens/Settings'
import { MoveIn } from '../screens/Transfer'
import { ConsentPaused } from '../ui/ConsentPaused'
import { makeCtx, renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 실기기 결함 D-1226-01~04(IDN-6, S22 plus 12/25) */
const flush = (ms = 80) => act(async () => void (await settle(ms)))
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const KINDS = ['share', 'sensitive', 'overseas']
const consents = async (ctx: Ctx, person: string, by: string, granted: boolean, at: string) => {
  for (const kind of KINDS)
    await ctx.store.write('consent', { id: newId(), person_id: person, given_by: by, kind, granted, at })
}
beforeEach(() => localStorage.clear())
afterEach(() => {
  setHeld(0)
  vi.useRealTimers()
})

describe('D-1226-01 동의한 적 없는 폰에 "거둬"라고 하지 않는다', () => {
  const line = async (ctx: Ctx, me: string, person = me) => {
    const r = renderWith(<ConsentPaused person={person} testid="p" />, ctx, me, person)
    await flush()
    const t = screen.queryByTestId('p')?.textContent ?? ''
    r.unmount()
    return t
  }
  it('환자 혼자(가입 없이): 이 폰에만 있다는 사실만 · "거둬" "다시" 없음 / 동의했다 거두면 예전 글 그대로', async () => {
    const { ctx, me } = await selfCtx()
    await consents(ctx, me, me, false, '2026-12-25T00:00:00Z')
    expect(await line(ctx, me)).toBe('새 기록은 이 폰에만 남아요 · 더보기 › 프로필 › 동의에서 동의하면 서버에 올라가요')
    setHeld(3)
    expect(await line(ctx, me)).toBe(
      '이 폰에만 있는 기록이 3개 있어요 · 더보기 › 프로필 › 동의에서 동의하면 서버에 올라가요',
    )
    await consents(ctx, me, me, true, '2026-12-25T01:00:00Z')
    await consents(ctx, me, me, false, '2026-12-25T02:00:00Z')
    const t = await line(ctx, me)
    expect(t.startsWith('이 폰에만 있는 기록이 3개 있어요')).toBe(true)
    expect(t).not.toContain('거둬')
    expect(t).toContain('다시 동의하면')
  })
  it('보호자만(가상 환자 · 아이): 보호자가 동의한 적 없으면 "거둬" 없음', async () => {
    const { ctx, me } = await selfCtx(1975, '엄마')
    const kid = newId()
    await ctx.store.write('person', { id: kid, display_name: '하늘이', birth_year: 2016, phone_kind: 'none' })
    await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: me, permission: 'manage' })
    await consents(ctx, kid, me, false, '2026-12-25T00:00:00Z')
    expect(await line(ctx, me, kid)).toMatch(/^새 기록은 이 폰에만 남아요/)
  })
  it('기본 정보의 동의 줄: 동의한 적 없으면 가입 화면과 같은 동의 한 줄, 취소했으면 "동의 취소함 · 다시 동의"', async () => {
    const { ctx, me } = await selfCtx()
    await consents(ctx, me, me, false, '2026-12-25T00:00:00Z')
    const r = renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, me, me)
    await flush()
    expect(screen.getByRole('button', { name: /건강 정보 수집 · 서버 보관 동의/ })).toBeTruthy()
    expect(document.body.textContent).not.toContain('동의 안 함')
    expect(document.body.textContent).not.toMatch(/거둠|거둔|다시 동의/)
    r.unmount()
    await consents(ctx, me, me, true, '2026-12-25T01:00:00Z')
    await consents(ctx, me, me, false, '2026-12-25T02:00:00Z')
    renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, me, me)
    await flush()
    expect(document.body.textContent).toContain('동의 취소함')
    expect(screen.getAllByText('다시 동의').length).toBe(3)
  })
})

describe('D-1226-02 프로필 계정 줄', () => {
  const nop = {
    info: vi.fn(),
    face: vi.fn(),
    phones: vi.fn(),
    connections: vi.fn(),
    thisPhone: vi.fn(),
    reset: vi.fn(),
  }
  const show = async (status: Account['status']) => {
    const ctx = makeCtx(offlineInvites, { ...offlineAccount, available: async () => true, status })
    await ctx.store.write('person', { id: 'me', display_name: '하늘이', relation: 'self', phone_kind: 'own' })
    renderWith(<Profile onBack={vi.fn()} {...nop} />, ctx, 'me')
    await screen.findByTestId('X7p-account')
  }
  const text = () => screen.getByTestId('X7p-account').textContent
  it('답을 기다리는 동안: 처음이면 "확인하는 중…", 가입한 것을 알면 바로 "Google 연결됨", 다른 사람 것은 안 씀', async () => {
    const wait = () => new Promise<never>(() => undefined)
    noteAccount('other', true)
    await show(wait)
    expect(text()).toContain('확인하는 중…')
    document.body.innerHTML = ''
    noteAccount('me', true)
    await show(wait)
    expect(text()).toContain('Google 연결됨')
  })
  it('서버에 못 닿으면 안내하고, 화면을 나가지 않아도 저절로 다시 물어 바뀐다', async () => {
    const status = vi.fn<Account['status']>().mockRejectedValueOnce(new NeedNetwork('x'))
    status.mockResolvedValue({ linked: true })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await show(status)
    await waitFor(() => expect(text()).toContain('지금은 확인할 수 없어요'))
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_100)))
    expect(text()).toContain('Google 연결됨')
    expect(knownAccount('me')).toEqual({ linked: true })
  })
})

describe('D-1226-03 다시 깐 첫 실행의 기록 찾기', () => {
  it('서버에 한 번 못 닿아도 다시 물어 O03r2g를 띄운다', async () => {
    const found: Found = {
      found: 'record',
      ticket: 't',
      person_id: 'old',
      name: '하늘이',
      as: 'patient',
      last_saved_at: null,
      old_phone: { last_seen_at: null },
    }
    const preview = vi.fn<Account['preview']>().mockRejectedValueOnce(new NeedNetwork('x')).mockResolvedValue(found)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const account = { ...offlineAccount, available: async () => true, silent: async () => 'x.e30.y', preview }
    renderWith(<Onboarding onDone={vi.fn()} />, makeCtx(offlineInvites, account))
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)))
    expect(at()).toBe('O00')
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_100)))
    expect(at()).toBe('O03r2g')
    expect(preview).toHaveBeenCalledTimes(2)
  })
})

describe('D-1226-04 QR 찍기에서 뒤로', () => {
  const FAIL = 'QR을 읽지 못했어요'
  const hide = (v: string) => {
    Object.defineProperty(document, 'visibilityState', { value: v, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  /** 카메라가 열렸다가(화면 가려짐) 결과 없이 '실패'로 돌아옴 — S22에서 뒤로를 눌렀을 때 */
  const backFromCamera = async () => {
    hide('hidden')
    hide('visible')
    return { error: 'Internal error' }
  }
  const tap = async (id: string) => {
    fireEvent.click(await screen.findByTestId(id))
    await flush()
  }
  it('초대 코드: 카메라가 열렸다 돌아오면 안내 없음 · 못 열면 안내 · 다시 찍거나 번호를 쓰면 지움', async () => {
    renderWith(
      <InviteAccept link={null} onBack={vi.fn()} onDone={vi.fn()} onWaiting={vi.fn()} onNone={vi.fn()} />,
      makeCtx(),
    )
    const scan = (await screen.findByText('QR 찍기')).getAttribute('data-testid')!
    bridge.scanQr.mockImplementationOnce(backFromCamera)
    await tap(scan)
    expect(document.body.textContent).not.toContain(FAIL)
    bridge.scanQr.mockResolvedValueOnce({ error: 'unavailable' })
    await tap(scan)
    expect(document.body.textContent).toContain(FAIL)
    fireEvent.change(screen.getByLabelText('초대 코드'), { target: { value: '1' } })
    expect(document.body.textContent).not.toContain(FAIL)
    bridge.scanQr.mockResolvedValueOnce({ error: 'unavailable' })
    await tap(scan)
    bridge.scanQr.mockResolvedValueOnce({ cancelled: true })
    await tap(scan)
    expect(document.body.textContent).not.toContain(FAIL)
  })
  it('새 폰으로 옮겨오기(O03a)도 같다', async () => {
    renderWith(<MoveIn onBack={vi.fn()} noOld={vi.fn()} onDone={vi.fn()} />, makeCtx())
    const scan = (await screen.findByText('QR 찍기')).getAttribute('data-testid')!
    bridge.scanQr.mockImplementationOnce(backFromCamera)
    await tap(scan)
    expect(screen.queryByTestId('O03a-error')).toBeNull()
    bridge.scanQr.mockResolvedValueOnce({ error: 'unavailable' })
    await tap(scan)
    expect(screen.getByTestId('O03a-error')).toBeTruthy()
  })
})

describe('D-1226-05 불러온 뒤 기록을 못 받은 폰', () => {
  const opts = (ctx: ReturnType<typeof makeCtx>) => ({
    store: ctx.store,
    native: true,
    pendingLink: vi.fn(async () => null),
    show: vi.fn(),
    synced: vi.fn(),
    revoked: vi.fn(),
    moving: () => (movePending() ? rememberedMe() : null),
  })
  afterEach(() => {
    markMovePending(false)
    localStorage.removeItem('dana.me')
  })

  it('받기가 끝나기 전에 꺼져도 표시가 남는다', async () => {
    const ctx = makeCtx()
    let during: [boolean, string | null] | null = null
    ctx.store.requestPermission = async () => {
      during ??= [movePending(), rememberedMe()]
    }
    ctx.store.sync = async () => true
    const app = { store: ctx.store, setMe: vi.fn(), setPerson: vi.fn(), bump: vi.fn() } as unknown as App
    await arrive(app, { person_id: 'p1', role: 'patient_phone' })
    expect(during).toEqual([true, 'p1'])
    expect(movePending()).toBe(false)
  })
  it('다시 켜면 첫 화면이 아니라 그 사람으로 열린다', async () => {
    const ctx = makeCtx()
    ctx.store.sync = async () => false
    markMovePending(true)
    localStorage.setItem('dana.me', 'p1')
    const o = opts(ctx)
    await startUp(o)
    expect(o.show.mock.calls.map((c) => c[0].me)).toEqual(['p1'])
    expect(o.revoked).not.toHaveBeenCalled()
  })
  it('서버가 그새 이 폰을 풀었으면 로그아웃 안내로', async () => {
    const ctx = makeCtx()
    ctx.store.sync = async () => true
    markMovePending(true)
    localStorage.setItem('dana.me', 'p1')
    const o = opts(ctx)
    await startUp(o)
    expect(o.revoked).toHaveBeenCalled()
  })
  it('불러오는 중이 아닌 새 폰은 그대로 첫 화면', async () => {
    const ctx = makeCtx()
    ctx.store.sync = async () => true
    const o = opts(ctx)
    await startUp(o)
    expect(o.show.mock.calls.map((c) => c[0].me)).toEqual([null])
    expect(o.revoked).not.toHaveBeenCalled()
  })
})

describe('D-1226-58 화면을 켜기 전에 뒤에서 이미 비워진 폰', () => {
  it('기억해 둔 나만 남아 있으면 첫 화면이 아니라 까닭 화면(O00r)으로. 서버에 못 닿으면 정하지 않는다', async () => {
    localStorage.setItem('dana.me', 'old')
    const ctx = makeCtx()
    const o = { store: ctx.store, native: true, pendingLink: async () => null, show: vi.fn(), synced: vi.fn() }
    const revoked = vi.fn()
    ctx.store.sync = async () => false
    await startUp({ ...o, revoked })
    expect(revoked).not.toHaveBeenCalled()
    ctx.store.sync = async () => true
    await startUp({ ...o, revoked })
    expect(revoked).toHaveBeenCalled()
    localStorage.removeItem('dana.me')
  })
})

describe('D-1226-06 그만 먹은(보관한) 약의 이미 적은 기록', () => {
  const now = () => new Date('2026-12-26T01:21:00')
  const today = '2026-12-26'
  const setup = async () => {
    const st = memoryStore('me', now)
    await st.write('med_bundle', { id: 'b', person_id: 'me', status: 'active' })
    await st.write('dose_schedule', {
      id: 's',
      person_id: 'me',
      bundle_id: 'b',
      slot: null,
      fixed_time: '01:15',
      starts_date: '2026-12-24',
      ends_date: null,
      repeat_kind: 'daily',
    })
    return st
  }
  const stop = async (st: Awaited<ReturnType<typeof setup>>) => {
    await st.write('dose_schedule', { id: 's', ends_date: '2026-12-25' })
    await st.write('med_bundle', { id: 'b', status: 'ended' })
  }

  it('오늘 먹은 뒤 오늘부터 보관해도 오늘 1/1회로 남는다', async () => {
    const st = await setup()
    const d = (await st.doses(today, 'me'))[0]
    await st.answer(d.id, 'taken', { personId: 'me' })
    await stop(st)
    expect((await st.doses(today, 'me')).map((x) => [x.id, x.status])).toEqual([[d.id, 'taken']])
    expect(await st.doses('2026-12-27', 'me')).toEqual([])
  })
  it('답하지 않은 오늘 약은 더 묻지 않는다(D-062 그대로)', async () => {
    const st = await setup()
    const d = (await st.doses(today, 'me'))[0]
    await st.write('dose_occurrence', {
      id: d.id,
      person_id: 'me',
      schedule_id: 's',
      bundle_id: 'b',
      local_date: today,
      planned_at: d.plannedAt,
      status: 'postponed',
    })
    await stop(st)
    expect(await st.doses(today, 'me')).toEqual([])
  })
  it('지난 날의 기록 없음도 남고, 지운 묶음의 기록은 되돌리지 않는다', async () => {
    const st = await setup()
    await st.write('dose_occurrence', {
      id: 'o',
      person_id: 'me',
      schedule_id: 's',
      bundle_id: 'b',
      local_date: '2026-12-25',
      planned_at: '2026-12-25T01:15:00',
      status: 'no_record',
    })
    await stop(st)
    expect((await st.doses('2026-12-25', 'me')).map((x) => x.status)).toEqual(['no_record'])
    await st.write('med_bundle', { id: 'b' }, { delete: true })
    expect(await st.doses('2026-12-25', 'me')).toEqual([])
  })
})
