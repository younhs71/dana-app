// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Checked } from '../data/drugDict'
import type { Envelope } from '../data/envelope'
import { todayIso } from '../data/store'
import { MedNew } from '../screens/MedNew'
import { makeCtx, renderWith } from './render'

/** D-1226-35 MN31 노란 확인 거리(명세 v4.90): 사진 읽기(폰)만 정한 값으로 바꾸고, 그 뒤 화면 · 저장은 실제 그대로 */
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
const noWhen = { slots: [], before: [] }
const byCount = (name: string, times: number, more: Partial<Checked> = {}) =>
  med(name, 7, { times, when: noWhen, ...more } as Partial<Checked>)
const badge = () => document.querySelector('.mn-head .confirm-tag')?.textContent ?? null
const yellow = () => [...document.querySelectorAll('[data-testid="MN31-cell"] .guess')].map((e) => e.textContent)
const press = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getAllByRole('button', { name })[0])
  })
}

describe('D-1226-35 읽은 결과의 노란 확인 거리', () => {
  it('하루 1 · 2 · 4번과 3번이 섞인 봉투: 추정한 약 이름 옆에만 노란 추정, 배지는 숫자 없이', async () => {
    await open(env(today()), [byCount('A약', 1), byCount('B약', 2), byCount('C약', 3), byCount('D약', 4)])
    expect(badge()).toBe('확인할 것')
    const cells = screen.getAllByTestId('MN31-cell').map((c) => c.textContent)
    expect(cells[0]).toContain('A약 추정 1정')
    expect(cells[0]).toContain('B약 추정 1정')
    expect(cells[0]).toContain('D약 추정 1정')
    expect(cells[0]).not.toContain('C약 추정')
    // 아침(A·B·D) · 점심(D) · 저녁(B·D) · 자기 전(D)
    expect(yellow()).toHaveLength(7)
  })

  it('누르면 그 약은 모든 칸에서 지워지고, 다 지우면 배지도 사라짐', async () => {
    await open(env(today()), [byCount('A약', 2), byCount('B약', 2)])
    await press('A약 먹는 때가 맞아요')
    expect(yellow()).toEqual(['추정', '추정'])
    expect(badge()).toBe('확인할 것')
    await press('B약 먹는 때가 맞아요')
    expect(yellow()).toEqual([])
    expect(badge()).toBeNull()
  })

  it('1회 양 추정 · 며칠분 확인도 노랑으로 보이고 눌러서 지움', async () => {
    const when = { slots: ['morning', 'dinner'], before: [] }
    await open(env(today()), [
      med('A약', 7, { amount: null, when } as unknown as Partial<Checked>),
      med('B약', 140, { when } as unknown as Partial<Checked>),
    ])
    expect(yellow().filter((t) => t === '1정 추정')).toHaveLength(2)
    expect(yellow().filter((t) => t === '(140일)')).toHaveLength(2)
    await press('1회 양 1정이 맞아요')
    await press('며칠분이 맞아요')
    expect(yellow()).toEqual([])
    expect(badge()).toBeNull()
  })

  it('저장 때 되묻기(MNV)는 개수와 약 이름을 그대로 보여 줌', async () => {
    await open(env(today()), [byCount('A약', 2), byCount('B약', 1)])
    await tap('MN31-save')
    expect(screen.getByRole('dialog').textContent).toContain('확인 안 한 항목이 2개 있어요')
  })
})
