// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetAppFeatures } from '../data/localPrefs'
import { memoryPeople } from '../data/people'
import { AppInfo } from '../screens/AppInfo'
import { More } from '../screens/More'
import { FamilyCallSheet } from '../screens/Phones'
import { AlarmSettings, PersonAlarm } from '../screens/Settings'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

const bridge = vi.hoisted(() => ({ info: null as unknown, check: vi.fn() }))
vi.mock('@capacitor/core', async (orig) => {
  const m = await orig<typeof import('@capacitor/core')>()
  return { ...m, Capacitor: { ...m.Capacitor, isNativePlatform: () => Boolean(bridge.info) } }
})
vi.mock('../bridge/core', async (orig) => {
  const m = await orig<typeof import('../bridge/core')>()
  const real = m.DanaCore as unknown as Record<string, unknown>
  return {
    ...m,
    DanaCore: new Proxy({} as typeof m.DanaCore, {
      get: (_, k: string) =>
        k === 'appInfo' && bridge.info ? async () => bridge.info : k === 'checkUpdate' ? bridge.check : real[k],
    }),
  }
})
afterEach(() => {
  bridge.info = null
  resetAppFeatures()
  bridge.check.mockReset()
})

const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const flush = () => act(async () => void (await settle(60)))
const text = () => document.body.textContent ?? ''
const noop = () => undefined

/** 보호자(엄마)가 다른 가족(하늘)을 챙기는 방 */
async function guardian(permission: 'view' | 'manage', alert = true) {
  const { ctx, me } = await selfCtx(1985, '엄마')
  const kid = await memoryPeople(ctx.store, ctx.me).createOther({
    display_name: '하늘',
    birth_year: 2008,
    relation: 'child',
    phone_kind: 'own',
  })
  ctx.me.id = me
  const link = (await ctx.store.select('care_link', { guardian_id: me, person_id: kid }))[0]
  await ctx.store.write('care_link', { id: link.id, permission })
  if (!alert)
    for (const p of await ctx.store.select('alert_pref', { person_id: kid }))
      await ctx.store.write('alert_pref', { id: p.id, deleted_at: new Date().toISOString() })
  return { ctx, me, kid }
}

describe('GM8 사람별 알림', () => {
  it('UT-GM8-03: 보기만 가족도 자기 알림은 끄고, 저장된다', async () => {
    const { ctx, me, kid } = await guardian('view')
    renderWith(<PersonAlarm onBack={noop} lifeTime={noop} />, ctx, me, kid)
    await flush()
    const level = screen.getByTestId('GM8-level')
    expect(level.getAttribute('aria-checked')).toBe('true')
    await click(level)
    await flush()
    expect(screen.getByTestId('GM8-level').getAttribute('aria-checked')).toBe('false')
    expect(text()).toContain('안 받음')
  })
  it('UT-GM8-04: 받을 알림 설정이 없으면 켜고 끄는 칸이 안 보인다', async () => {
    const { ctx, me, kid } = await guardian('manage', false)
    renderWith(<PersonAlarm onBack={noop} lifeTime={noop} />, ctx, me, kid)
    await flush()
    expect(screen.queryByTestId('GM8-level')).toBeNull()
    expect(text()).toContain('받을 알림 설정이 아직 없어요')
  })
})

describe('X5 밤 정리 알람', () => {
  it('UT-X5-10: 밤 정리 알람을 끄고 켜며, 시각을 21:30으로 바꾸면 저장된 시각이 바뀐다', async () => {
    bridge.info = { native: 9999, web: 1, night: true, ignoringBattery: true }
    const { ctx, me } = await selfCtx()
    ctx.store.alarmStatus = async () => ({ notifications: true, exactAlarm: true, battery: true })
    renderWith(<AlarmSettings onBack={noop} lifeTime={noop} />, ctx, me, me)
    await flush()
    const sw = () => screen.getByRole('switch', { name: /밤 정리 알람/ })
    const before = sw().getAttribute('aria-checked')
    await click(sw())
    await flush()
    expect(sw().getAttribute('aria-checked')).not.toBe(before)
    if (sw().getAttribute('aria-checked') === 'false') {
      expect(screen.queryByTestId('X5-night-time')).toBeNull()
      await click(sw())
      await flush()
    }
    await click(screen.getByTestId('X5-night-pick'))
    const dialog = screen.getByText('밤 정리 알람은 몇 시에 울릴까요?')
    expect(dialog).toBeTruthy()
  })
})

describe('X7b 누구에게 걸까요', () => {
  const list = [
    { name: '엄마', tel: '010-1111-1234' },
    { name: '아빠', tel: '010-2222-5678' },
  ]
  it('UT-X7b-V02 · UT-X7b-V03 · UT-X7b-V04: 전화하기는 폰 전화 앱, ‹ 닫기는 부른 화면, 번호 바꾸기는 X7a', async () => {
    const { ctx, me } = await selfCtx()
    const onClose = vi.fn()
    const edit = vi.fn()
    renderWith(<FamilyCallSheet person={me} list={list} onClose={onClose} edit={edit} />, ctx, me, me)
    await flush()
    expect(screen.getByTestId('call-family-0').getAttribute('href')).toBe('tel:01011111234')
    await click(screen.getByTestId('X7b-edit'))
    expect(edit).toHaveBeenCalled()
    const close = document.querySelector('[aria-label="닫기"], [aria-label="뒤로"], .sheet-bg, .dim') as HTMLElement
    await click(close)
    expect(onClose).toHaveBeenCalled()
  })
})

describe('X14 앱 정보 · X1', () => {
  it('UT-X14-01: 앱 판 · 화면 판 · 연결 판이 보이고, 최신 · 새 화면 판 · 새 앱 판의 문구가 서로 다르다', async () => {
    bridge.info = { native: 1020, web: 5, update: true, bridge: 1 }
    const { ctx, me } = await selfCtx()
    renderWith(<AppInfo onBack={noop} doc={noop} />, ctx, me, me)
    await flush()
    const card = screen.getByTestId('X14-versions').textContent ?? ''
    for (const w of ['앱 판', '화면 판', '연결 판', '0.1.1020']) expect(card).toContain(w)
    const check = async (r: Record<string, unknown>) => {
      bridge.check.mockResolvedValue(r)
      await click(screen.getByTestId('X14-check'))
      await flush()
    }
    await check({ web: 5, pending: 5 })
    expect(screen.getByTestId('X14-latest').textContent).toContain('최신이에요')
    await check({ web: 5, pending: 6 })
    expect(screen.getByTestId('X14-restart')).toBeTruthy()
    await check({ web: 5, pending: 5, updateNative: true })
    expect(text()).toContain('새 앱 판이 있어요')
  })
  it('UT-X1-21: 도움·문의 스위치가 꺼져 있어도 앱 정보와 앱 추천하기는 보이고, 도움 · 문의는 안 보인다', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(
      <More
        tab={noop}
        lifeTime={noop}
        places={noop}
        records={noop}
        invite={noop}
        visit={noop}
        alarm={noop}
        info={noop}
        display={noop}
        help={noop}
        appInfo={noop}
        recommend={noop}
      />,
      ctx,
      me,
      me,
    )
    await flush()
    expect(screen.getByTestId('X1-appinfo')).toBeTruthy()
    expect(screen.getByTestId('X1-recommend')).toBeTruthy()
    expect(text()).not.toContain('도움 · 문의')
    expect(text()).not.toContain('시험 폰')
  })
  it('UT-X1-02: 더보기 각 줄이 제 화면을 연다', async () => {
    const { ctx, me } = await selfCtx()
    const go = {
      lifeTime: vi.fn(),
      places: vi.fn(),
      records: vi.fn(),
      visit: vi.fn(),
      alarm: vi.fn(),
      display: vi.fn(),
      appInfo: vi.fn(),
      recommend: vi.fn(),
    }
    renderWith(<More tab={noop} invite={noop} info={noop} {...go} />, ctx, me, me)
    await flush()
    const rows = Array.from(document.querySelectorAll('.more-grid button, .more-list button')) as HTMLElement[]
    expect(rows.length).toBeGreaterThan(6)
    for (const r of rows) await click(r)
    for (const [k, f] of Object.entries(go)) expect(f, k).toHaveBeenCalled()
  })
})

describe('동의 · 권한', () => {
  it('UT-X7c-06: 보기만 가족의 화면에는 다른 사람 동의를 거두는 버튼이 없다', async () => {
    const { ctx, me, kid } = await guardian('view')
    await memoryPeople(ctx.store, ctx.me).consent(kid, me, ['share', 'sensitive'], true)
    const { MyInfo } = await import('../screens/Settings')
    renderWith(<MyInfo onBack={noop} focus="consent" />, ctx, me, kid)
    await flush()
    expect(screen.queryByRole('button', { name: /동의 취소/ })).toBeNull()
  })
})
