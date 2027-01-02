// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, monthDay } from '../app/time'
import type { Checked } from '../data/drugDict'
import type { Envelope } from '../data/envelope'
import { todayIso } from '../data/store'
import { MedNew, type IntroMeds } from '../screens/MedNew'
import { makeCtx, renderWith } from './render'

/** MN31o 오래된 봉투 물음(명세 v4.52): 사진 읽기(폰)만 정한 값으로 바꾸고, 그 뒤 화면 · 저장은 실제 그대로 */
const read = vi.hoisted(() => ({ env: null as unknown, meds: [] as unknown[] }))
vi.mock('../data/photoShots', async (orig) => ({
  ...(await orig<typeof import('../data/photoShots')>()),
  fileToDataUrl: async () => 'data:image/jpeg;base64,x',
  readShots: async () => read,
}))
vi.mock('../bridge/core', async (orig) => {
  const o = await orig<typeof import('../bridge/core')>()
  return {
    ...o,
    DanaCore: new Proxy(o.DanaCore, {
      get: (t, k) => (k === 'appInfo' ? async () => ({ readImage: true }) : Reflect.get(t, k)),
    }),
  }
})

const today = () => todayIso()
const ago = (n: number) => addDays(today(), -n)
const env = (received: string | null, days: number | null = null): Envelope => ({
  meds: [],
  received,
  days,
  timesPerDay: 2,
  hospital: null,
  pharmacy: null,
})
const med = (name: string, days: number | null, more: Partial<Checked> = {}): Checked =>
  ({
    name,
    amount: 1,
    unit: '정',
    times: 2,
    days: days ?? undefined,
    when: { slots: ['morning', 'dinner'], before: [] },
    needsCheck: false,
    strengthSure: true,
    ...more,
  }) as unknown as Checked

const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const ask = () => screen.queryByTestId('MN31o-ask')
const count = () => screen.queryByText(/^확인할 것/)?.textContent ?? null

async function open(e: Envelope, meds: Checked[], props: Partial<React.ComponentProps<typeof MedNew>> = {}) {
  Object.assign(read, { env: e, meds })
  const r = renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} {...props} />, makeCtx(), 'p1', 'p1')
  await act(async () => undefined)
  await act(async () => {
    fireEvent.change(screen.getByTestId('MN1-gallery-input'), {
      target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] },
    })
  })
  await screen.findByTestId('MN31-summary')
  return r
}
/** 저장 → (처음) MN7 → MN34 → MN8 → MN9 */
async function saveOn() {
  await tap('MN7-next')
  await tap('MN34-save')
  await tap('MN8-agree')
  await screen.findByTestId('screen-MN9')
}
const pickDate = async (d: string) => {
  await act(async () => {
    fireEvent.change(screen.getByTestId('MN51-start'), { target: { value: d } })
  })
}

// 첫 복용 칸(CR-08)이 시각에 따라 달라지지 않게 아침 전으로 고정
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 25, 6, 0) })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('MN31o 오래된 봉투', () => {
  it('UT-MN31o-V01: 받은 날 7일 전 7일분(어제 끝남)이면 물음, 6일 전(오늘이 마지막 날)이면 없음', async () => {
    const { unmount } = await open(env(ago(7)), [med('A약', 7)])
    expect(ask()?.textContent).toContain('이미 끝난 약일 수 있어요')
    expect(ask()?.textContent).toContain(`${monthDay(ago(7))}에 받은 7일분이에요 · 언제부터 먹나요?`)
    unmount()
    await open(env(ago(6)), [med('A약', 7)])
    expect(ask()).toBeNull()
    expect(count()).toBeNull()
  })

  it('UT-MN31o-V02: 오늘부터 → 물음이 지워지고 시작일은 오늘', async () => {
    await open(env(ago(7)), [med('A약', 7)])
    await tap('MN31o-today')
    expect(ask()).toBeNull()
    expect(count()).toBeNull()
    expect(screen.getByTestId('MN31-summary').textContent).toContain(`${monthDay(today())} 아침부터`)
  })

  it('UT-MN31o-V02: 날짜 고르기 → 닫으면 물음 그대로, 저장하면 고른 날부터 · 물음 지워짐', async () => {
    await open(env(ago(7)), [med('A약', 7)])
    await tap('MN31o-pick')
    await pickDate(addDays(today(), 2))
    const sheet = document.querySelector('[data-testid="screen-MN51"]') as HTMLElement
    await act(async () => {
      fireEvent.click(within(sheet).getByRole('button', { name: '닫기' }))
    })
    expect(ask()).not.toBeNull()
    expect(screen.getByTestId('MN31-summary').textContent).toContain(monthDay(today()))
    await tap('MN31o-pick')
    await pickDate(addDays(today(), 2))
    await tap('MN31-MN51-save')
    expect(ask()).toBeNull()
    expect(screen.getByTestId('MN31-summary').textContent).toContain(
      `${monthDay(addDays(today(), 2))} 아침부터 · ${monthDay(addDays(today(), 8))}까지`,
    )
  })

  it('요약 고치기에서 진료과만 고치면 물음은 남고, 날짜를 바꾸면 지워짐', async () => {
    await open(env(ago(7)), [med('A약', 7)])
    await tap('MN31-sum-edit')
    await act(async () => {
      fireEvent.change(screen.getByTestId('MN51-dept'), { target: { value: '소아청소년과' } })
    })
    await tap('MN31-MN51-save')
    expect(ask()).not.toBeNull()
    await tap('MN31-sum-edit')
    await pickDate(addDays(today(), 1))
    await tap('MN31-MN51-save')
    expect(ask()).toBeNull()
  })

  it('UT-MN31o-V03: 답하지 않고 저장 → 확인할 것 · MNV가 한 번 더 묻고, 그대로 저장은 오늘부터', async () => {
    const { store } = await open(env(ago(7)), [med('A약', 7)])
    expect(count()).toBe('확인할 것')
    await tap('MN31-save')
    const mnv = screen.getByTestId('screen-MNV')
    expect(mnv.textContent).toContain('확인 안 한 항목이 1개 있어요')
    expect(mnv.textContent).toContain('언제부터 먹는지')
    await tap('MNV-check')
    expect(ask()).not.toBeNull()
    await tap('MN31-save')
    await tap('MNV-save')
    await saveOn()
    const sch = await store.select('dose_schedule', { person_id: 'p1' })
    expect(new Set(sch.map((s) => s.starts_date))).toEqual(new Set([today()]))
  })

  it('UT-MN31o-V04: 받은 날 · 며칠분을 못 읽음 · 필요할 때 약만이면 묻지 않음', async () => {
    const cases: [Envelope, Checked[]][] = [
      [env(null), [med('A약', 7)]],
      [env(ago(30)), [med('A약', null)]],
      [env(ago(30)), [med('A약', 7, { when: { slots: [], before: [], prn: true } } as unknown as Partial<Checked>)]],
    ]
    for (const [e, m] of cases) {
      const { unmount } = await open(e, m)
      expect(ask()).toBeNull()
      unmount()
    }
  })

  it('UT-MN31o-V04: 직접 입력이면 묻지 않음', async () => {
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
    await tap('MN1-manual')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
    await tap('MNA1-slot-morning')
    await tap('MNA1-done')
    expect(screen.getByTestId('MN31-summary')).toBeTruthy()
    expect(ask()).toBeNull()
  })

  it('UT-MN31o-V05: 약마다 며칠분이 다르면(3일 · 85일) 가장 긴 약으로 세어 묻지 않음', async () => {
    await open(env(ago(10)), [med('A약', 3), med('B약', 85)])
    expect(ask()).toBeNull()
  })

  it('IT-R-022E: 20일 전 7일분 → 고른 날부터 7일이 일정 · 약 · 받은 날에 그대로 저장됨', async () => {
    const { store } = await open(env(ago(20)), [med('A약', 7), med('B약', 7)])
    const start = addDays(today(), 1)
    await tap('MN31o-pick')
    await pickDate(start)
    await tap('MN31-MN51-save')
    await tap('MN31-save')
    await saveOn()
    const sch = await store.select('dose_schedule', { person_id: 'p1' })
    expect(sch.length).toBeGreaterThan(0)
    expect(new Set(sch.map((s) => s.starts_date))).toEqual(new Set([start]))
    expect(new Set(sch.map((s) => s.ends_date))).toEqual(new Set([addDays(start, 6)]))
    const meds = await store.select('medication', { person_id: 'p1' })
    expect(meds).toHaveLength(2)
    expect(new Set(meds.map((m) => m.ends_date))).toEqual(new Set([addDays(start, 6)]))
    expect(new Set(meds.map((m) => m.prescribed_date))).toEqual(new Set([ago(20)]))
  })

  it('인트로(환자 혼자 · 보호자가 환자 만들기)에서도 물음과 고른 시작일이 넘어감', async () => {
    const done = vi.fn<(r: IntroMeds) => void>()
    await open(env(ago(20)), [med('A약', 7)], {
      intro: { self: true, name: '하늘이', onBack: vi.fn(), later: vi.fn(), done },
    })
    expect(ask()).not.toBeNull()
    await tap('MN31o-pick')
    await pickDate(addDays(today(), 1))
    await tap('MN31-MN51-save')
    await tap('MN31-save')
    await tap('MN7-next')
    await tap('MN34-save')
    await tap('MN8-skip')
    expect(done.mock.calls[0][0].draft.startDate).toBe(addDays(today(), 1))
    expect(done.mock.calls[0][0].again).toBe(true)
  })
})

describe('MN8 알림 받을 폰(ER-13)', () => {
  it('혼자 쓰면 이름 대신 내 폰 하나만(D-1226-75)', async () => {
    await open(env(today()), [med('A약', 7)], { first: true } as never)
    await tap('MN31-save')
    await tap('MN7-next')
    await tap('MN34-save')
    expect(screen.getAllByTestId('MN8-on').map((b) => b.textContent)).toEqual(['내 폰'])
    expect(screen.getAllByTestId('MN8-miss').map((b) => b.textContent)).toEqual(['내 폰'])
  })
  it("놓쳤을 때 내 폰은 켜진 채로 시작하고, 끄면 '한 번 더 묻기'가 꺼진다", async () => {
    const { store } = await open(env(today()), [med('A약', 7)], { first: true } as never)
    await tap('MN31-save')
    await tap('MN7-next')
    await tap('MN34-save')
    expect(screen.getByTestId('MN8-miss').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('15분 지나도 기록이 없으면 한 번 더')).toBeTruthy()
    await tap('MN8-miss')
    await tap('MN8-agree')
    await waitFor(async () => expect((await store.select('device_setting', {}))[0]?.ask_again).toBe(false))
  })
})
