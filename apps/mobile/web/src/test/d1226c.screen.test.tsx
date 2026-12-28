// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { arrive } from '../app/arrive'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { NightClose } from '../screens/Body'
import { TimeEdit } from '../screens/MedEdit'
import { MedNew } from '../screens/MedNew'
import { MyInfo } from '../screens/Settings'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

vi.mock('../bridge/core', async (orig) => {
  const m = await orig<typeof import('../bridge/core')>()
  const real = m.DanaCore as unknown as Record<string, unknown>
  return {
    ...m,
    DanaCore: new Proxy({} as typeof m.DanaCore, {
      get: (_, k: string) => (k === 'appInfo' ? async () => ({ readImage: true }) : real[k]),
    }),
  }
})

/** 실기기 결함 D-1226-37 · 38 · 39 · 40 · 42(12/27 화면만 고침, PR #415)의 되풀이 시험 */
const flush = () => act(async () => void (await settle(60)))
const tap = async (el: Element) => {
  await act(async () => void fireEvent.click(el))
}
const id = (t: string) => screen.getByTestId(t)
beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("D-1226-37 '매달'에 없는 날짜는 확인을 막는다", () => {
  it('113일이면 이유를 보이고 확인이 꺼짐, 31일이면 켜짐', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await flush()
    await tap(id('MN1-manual'))
    fireEvent.change(id('MNA1-name'), { target: { value: 'A약' } })
    await tap(id('MNA1-slot-morning'))
    await tap(id('MNA1-done'))
    await tap(id('MN31-add'))
    await tap(id('MN321-special'))
    await tap(id('MN321a-kind-cycle_days'))
    await tap(screen.getByText('매달'))
    fireEvent.change(id('MN321a-from'), { target: { value: '1' } })
    fireEvent.change(id('MN321a-to'), { target: { value: '113' } })
    expect(id('MN321a-range-hint').textContent).toContain('달에 없는 날짜예요')
    expect(
      id('MN31-MN321a-ok').getAttribute('aria-disabled') ??
        String((id('MN31-MN321a-ok') as HTMLButtonElement).disabled),
    ).toBe('true')
    fireEvent.change(id('MN321a-to'), { target: { value: '31' } })
    expect(id('MN321a-range-hint').textContent).not.toContain('달에 없는 날짜예요')
    expect((id('MN31-MN321a-ok') as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('D-1226-38 밤 정리 머리글의 알람 시각은 이 폰 설정', () => {
  const head = async (on: boolean, time: string) => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('device_setting', { id: newId(), night_close_on: on, night_close_time: time })
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await flush()
    return document.body.textContent ?? ''
  }
  it('21시로 켜 두면 9시 알람', async () => {
    expect(await head(true, '21:00')).toContain('9시 알람 · ')
  })
  it('끄면 알람 말이 없음', async () => {
    expect(await head(false, '21:00')).not.toContain('알람 · ')
  })
})

describe("D-1226-39 '이번만'으로 옮긴 회차는 옮긴 시각이 보인다", () => {
  it('19:00 약을 19:30으로 옮긴 뒤 다시 열면 7:30, 이번만도 다시 켜짐', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 27, 12, 0) })
    const { ctx, me } = await selfCtx()
    const b = newId()
    const m = newId()
    const s = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '저녁 약', status: 'active' })
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: b, name: 'A약', amount: 1, unit: '정' })
    await ctx.store.write('dose_schedule', {
      id: s,
      person_id: me,
      bundle_id: b,
      fixed_time: '19:00',
      starts_date: addDays(todayIso(), -1),
      ends_date: null,
    })
    await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id: s, medication_id: m, amount: 1 })
    const open = () => renderWith(<TimeEdit scheduleIds={[s]} onBack={vi.fn()} history={vi.fn()} />, ctx, me, me)
    open()
    await flush()
    await tap(id('M7-once'))
    await tap(screen.getByLabelText('30분 뒤로'))
    await tap(id('M7-save'))
    await flush()
    cleanup()
    open()
    await flush()
    expect(id('M7-time').textContent).toContain('7:30')
    expect((id('M7-once') as HTMLButtonElement).disabled).toBe(false)
  })
  it('D-1226-51: 지금에 초가 남아 있어도 고른 시각 그대로, 다시 옮겨도 밀리지 않음', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 27, 12, 0, 40) })
    const { ctx, me } = await selfCtx()
    const b = newId()
    const m = newId()
    const s = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '저녁 약', status: 'active' })
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: b, name: 'A약', amount: 1, unit: '정' })
    await ctx.store.write('dose_schedule', {
      id: s,
      person_id: me,
      bundle_id: b,
      fixed_time: '19:00',
      starts_date: addDays(todayIso(), -1),
      ends_date: null,
    })
    await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id: s, medication_id: m, amount: 1 })
    const open = () => renderWith(<TimeEdit scheduleIds={[s]} onBack={vi.fn()} history={vi.fn()} />, ctx, me, me)
    open()
    await flush()
    await tap(id('M7-once'))
    await tap(screen.getByLabelText('30분 뒤로'))
    await tap(id('M7-save'))
    await flush()
    cleanup()
    open()
    await flush()
    expect(id('M7-time').textContent).toContain('7:30')
    await tap(id('M7-once'))
    await tap(screen.getByLabelText('30분 앞으로'))
    await tap(id('M7-save'))
    await flush()
    cleanup()
    open()
    await flush()
    expect(id('M7-time').textContent).toContain('7:00')
  })
})

describe('D-1226-40 카메라가 뜨기 전에는 영상 칸을 감춘다', () => {
  it('영상이 아직이면 video.off(안드로이드 ▶ 그림이 안내 글과 겹치지 않게)', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: () => new Promise(() => undefined) },
    })
    const { ctx, me } = await selfCtx()
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await flush()
    await tap(id('MN1-camera'))
    await flush()
    expect(document.querySelector('.mn-camera video')?.className).toBe('off')
  })
})

describe('D-1226-42 동의 줄은 이름 · 상태 · 버튼을 위아래로 놓는다', () => {
  it('세 덩어리가 따로(버튼이 이름 옆에 붙지 않음)', async () => {
    const { ctx, me } = await selfCtx()
    await memoryPeople(ctx.store, ctx.me).consent(me, me, ['share', 'sensitive', 'overseas'], true)
    renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, me, me)
    await flush()
    const rows = [...document.querySelectorAll('.consent-row')]
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows)
      expect([...r.children].map((c) => c.className)).toEqual(['consent-head', 'sub', 'consent-btns'])
  })
})

describe('D-1226-47 새 폰 옮긴 뒤 이미 켜진 허락은 다시 묻지 않는다', () => {
  it('알림 · 정확한 시간이 켜져 있으면 전체 화면만 물음', async () => {
    const { ctx, me } = await selfCtx()
    const asked: string[] = []
    ctx.store.alarmStatus = async () => ({ notifications: true, exactAlarm: true, fullScreen: false })
    ctx.store.requestPermission = async (k) => void asked.push(k)
    const app = { store: ctx.store, bump: () => undefined, setMe: () => undefined, setPerson: () => undefined }
    await arrive(app as never, { person_id: me, role: 'patient_phone' })
    expect(asked).toEqual(['fullScreen'])
  })
})
