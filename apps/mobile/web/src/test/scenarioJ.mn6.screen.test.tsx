// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Checked } from '../data/drugDict'
import { MedNew } from '../screens/MedNew'
import { makeCtx, renderWith } from './render'

/** 시나리오 연결 6차(새 약 등록 · 사진으로 읽기 MN1 · MN1c · MN2 · MN32 · MNV). 사진 읽기만 가짜로 바꾼다 */
const read = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock('../data/photoShots', () => ({
  readShots: (...a: unknown[]) => read.run(...a),
  fileToDataUrl: async () => 'data:image/jpeg;base64,AA',
}))

vi.mock('../bridge/core', async (orig) => {
  const m = await orig<typeof import('../bridge/core')>()
  const real = m.DanaCore as unknown as Record<string, (...a: unknown[]) => unknown>
  return {
    ...m,
    DanaCore: new Proxy({} as typeof m.DanaCore, {
      get: (_, k: string) => (k === 'appInfo' ? async () => ({ readImage: true }) : real[k]),
    }),
  }
})

const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const sheet = (id: string) => document.querySelector(`[data-testid="screen-${id}"]`)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const press = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const known = (name: string, extra: Partial<Checked> = {}): Checked =>
  ({
    name,
    amount: 1,
    unit: '정',
    times: 3,
    days: 7,
    needsCheck: false,
    strengthSure: true,
    when: { slots: ['morning', 'lunch', 'dinner'], before: [], prn: false },
    ...(extra as object),
  }) as Checked
const unknownWhen = (name: string) => known(name, { times: null, when: undefined } as never)
const result = (meds: Checked[]) => ({
  env: { meds, received: null, days: 7, timesPerDay: null, hospital: null, pharmacy: null },
  meds,
})

/** 카메라: 켜지는 가짜 영상 + 그림 뜨기 */
function camera() {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
  })
  HTMLMediaElement.prototype.play = async () => undefined
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 640 })
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 480 })
  HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: () => undefined })) as never
  let n = 0
  HTMLCanvasElement.prototype.toDataURL = () => `data:image/jpeg;base64,${++n}`
}
async function open(props: Partial<React.ComponentProps<typeof MedNew>> = {}) {
  renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} {...props} />, makeCtx(), 'p1', 'p1')
  await act(async () => new Promise((r) => setTimeout(r, 20)))
}
async function gallery() {
  await act(async () => {
    fireEvent.change(screen.getByTestId('MN1-gallery-input'), {
      target: { files: [new File(['a'], 'a.jpg', { type: 'image/jpeg' })] },
    })
    await new Promise((r) => setTimeout(r, 20))
  })
}
const shutter = async () => {
  await waitFor(() => expect((screen.getByTestId('MN1c-shutter') as HTMLButtonElement).disabled).toBe(false))
  await tap('MN1c-shutter')
}

afterEach(() => {
  vi.restoreAllMocks()
  read.run.mockReset()
})

describe('MN1 · MN1c 찍기', () => {
  it('UT-MN1-V02: 카메라로 찍기 → MN1c(이 화면에서 더 찍는 큰 카메라)', async () => {
    camera()
    await open()
    await tap('MN1-camera')
    expect(at()).toBe('MN1c')
  })
  it('UT-MN1-V03: 사진첩에서 고르기 → 여러 장 고르기 창 → 고르면 MN2 읽는 중', async () => {
    read.run.mockReturnValue(new Promise(() => undefined))
    await open()
    expect((screen.getByTestId('MN1-gallery-input') as HTMLInputElement).multiple).toBe(true)
    await gallery()
    expect(at()).toBe('MN2')
    expect(screen.getByText('약봉투를 읽고 있어요')).toBeTruthy()
  })
  it('UT-MN1c-V02 · UT-MN1c-V03 · UT-MN1c-V04: 셔터는 이 화면에 그대로 쌓고 ×로 뺌, 0장이면 읽기 꺼짐, n장 읽기 → MN2, ‹ → MN1', async () => {
    camera()
    read.run.mockReturnValue(new Promise(() => undefined))
    await open()
    await tap('MN1-camera')
    const done = () => screen.getByTestId('MN1c-done') as HTMLButtonElement
    expect(done().disabled).toBe(true)
    await shutter()
    await shutter()
    expect(at()).toBe('MN1c')
    expect(document.querySelectorAll('.mn-thumb')).toHaveLength(2)
    expect(done().textContent).toContain('2장 읽기')
    await press(screen.getAllByRole('button', { name: '사진 빼기' })[0])
    expect(done().textContent).toContain('1장 읽기')
    await tap('MN1c-back')
    expect(at()).toBe('MN1')
    await tap('MN1-camera')
    await shutter()
    await tap('MN1c-done')
    expect(at()).toBe('MN2')
  })
})

describe('MN2 읽는 중 · MN2e', () => {
  it('UT-MN2-V02: 다 읽으면 저절로 — 모두 명확하면 MN31', async () => {
    read.run.mockResolvedValue(result([known('가나정')]))
    await open()
    await gallery()
    await waitFor(() => expect(at()).toBe('MN31'))
  })
  it('UT-MN2-V02: 다 읽으면 저절로 — 하나라도 모르면 MN32, 하나도 못 읽으면 MN2e', async () => {
    read.run.mockResolvedValue(result([known('가나정'), unknownWhen('다라정')]))
    await open()
    await gallery()
    await waitFor(() => expect(at()).toBe('MN32'))
  })
  it('UT-MN2-V02: 약을 하나도 못 읽음(ER-01) → MN2e "사진에서 약을 찾지 못했어요"', async () => {
    read.run.mockResolvedValue(result([]))
    await open()
    await gallery()
    await waitFor(() => expect(sheet('MN2e')).toBeTruthy())
    expect(screen.getByText('사진에서 약을 찾지 못했어요')).toBeTruthy()
  })
  it('UT-MN2-V04: 그만 읽고 돌아가기 → MN1 (늦게 온 결과는 버림)', async () => {
    let done: (v: unknown) => void = () => undefined
    read.run.mockReturnValue(new Promise((r) => (done = r)))
    await open()
    await gallery()
    await tap('MN2-stop')
    expect(at()).toBe('MN1')
    await act(async () => done(result([known('가나정')])))
    expect(at()).toBe('MN1')
  })
  it('UT-MN2e-V03: 직접 입력 → MNA1 (다시 시도는 MN1로)', async () => {
    read.run.mockRejectedValue(new Error('x'))
    await open()
    await gallery()
    await waitFor(() => expect(sheet('MN2e')).toBeTruthy())
    await tap('MN2e-retry')
    expect(at()).toBe('MN1')
    await gallery()
    await waitFor(() => expect(sheet('MN2e')).toBeTruthy())
    await tap('MN2e-manual')
    expect(at()).toBe('MNA1')
  })
})

describe('MN32 모르는 약 정하기', () => {
  async function toMN32() {
    read.run.mockResolvedValue(result([known('가나정'), unknownWhen('다라정')]))
    await open()
    await gallery()
    await waitFor(() => expect(at()).toBe('MN32'))
  }
  it('UT-MN32-V02: ＋ 약 더 넣기 → MN321 공통 시트', async () => {
    await toMN32()
    await tap('MN32-add')
    expect(sheet('MN321')).toBeTruthy()
  })
  it('UT-MN32-V03: 모든 약을 정해야 다음이 켜지고, 누르면 MN31', async () => {
    await toMN32()
    const next = () => screen.getByRole('button', { name: /^다음/ }) as HTMLButtonElement
    expect(next().disabled || next().getAttribute('aria-disabled') === 'true').toBe(true)
    await press(screen.getByRole('button', { name: '언제 먹는지 정하기' }))
    const s = sheet('MN321') as HTMLElement
    await tap('MN321-slot-morning')
    await press(within(s).getByText('저장'))
    expect(next().disabled).toBe(false)
    await press(next())
    expect(at()).toBe('MN31')
  })
})

describe('MNV 노란 항목 확인 · MN7 시각', () => {
  async function toMNV() {
    read.run.mockResolvedValue(result([known('가나정', { amount: 0 })]))
    await open()
    await gallery()
    await waitFor(() => expect(at()).toBe('MN31'))
    await tap('MN31-save')
    expect(sheet('MNV')).toBeTruthy()
  }
  it('UT-MNV-V02: 그대로 저장 → 처음이면 MN7', async () => {
    await toMNV()
    await tap('MNV-save')
    expect(at()).toBe('MN7')
  })
  it('UT-MNV-V03: 확인하러 가기 → 창을 닫고 MN31', async () => {
    await toMNV()
    await tap('MNV-check')
    expect(sheet('MNV')).toBeNull()
    expect(at()).toBe('MN31')
  })
  it('UT-MN7-V02: 시각 칸 → 오전/오후를 고르는 시각 창', async () => {
    await toMNV()
    await tap('MNV-save')
    await tap('MN7-slot-morning')
    expect(screen.getAllByText('오전').length).toBeGreaterThan(0)
    expect(screen.getAllByText('오후').length).toBeGreaterThan(0)
  })
})
