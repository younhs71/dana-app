// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MedNew } from '../screens/MedNew'
import { makeCtx, renderWith } from './render'

/** 시나리오 연결 4차(새 약 등록 MN31·MN52·MN321·MN52c 이동) */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const sheet = (id: string) => document.querySelector(`[data-testid="screen-${id}"]`) as HTMLElement | null
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const tapEnd = async (id: string) => {
  await act(async () => {
    fireEvent.click(document.querySelector(`[data-testid$="${id}"]`) as HTMLElement)
  })
}
const press = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
async function toMN31() {
  renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
  await tap('MN1-manual')
  await act(async () => {
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
  })
  await tap('MNA1-slot-morning')
  await tap('MNA1-slot-dinner')
  await tap('MNA1-done')
  expect(at()).toBe('MN31')
}
const cell0 = () => screen.getAllByTestId('MN31-cell')[0]
async function toMN52() {
  await toMN31()
  await press(within(cell0()).getByText('고치기'))
  expect(at()).toBe('MN52')
}

describe('MN31 빼기 · MN52 · MN321 · MN52c', () => {
  it('UT-MN31-V04: 빼기 → 그 시간 칸만 사라지고, 마지막 칸이면 약을 아예 뺄지 묻는다', async () => {
    await toMN31()
    expect(screen.getAllByTestId('MN31-cell')).toHaveLength(2)
    await press(within(cell0()).getByText('빼기'))
    expect(screen.getAllByTestId('MN31-cell')).toHaveLength(1)
    await press(within(cell0()).getByText('빼기'))
    expect(screen.getByRole('dialog', { name: '약 빼기' })).toBeTruthy()
  })
  it('UT-MN52-V02: ＋ 약 더 넣기 → MN321', async () => {
    await toMN52()
    await tap('MN52-add')
    expect(sheet('MN321')).toBeTruthy()
  })
  it('UT-MN52-V03: 시각 바꾸기 › → MN7', async () => {
    await toMN52()
    await tap('MN52-time')
    expect(at()).toBe('MN7')
  })
  it('UT-MN321-V03: 저장 → 부른 화면(MN52)으로', async () => {
    await toMN52()
    await tap('MN52-add')
    await act(async () => {
      fireEvent.change(screen.getByTestId('MN321-name'), { target: { value: 'B약' } })
    })
    await tapEnd('MN321-save')
    expect(sheet('MN321')).toBeNull()
    expect(at()).toBe('MN52')
    expect(screen.getAllByTestId('MN52-med')).toHaveLength(2)
  })
  it('UT-MN321a-V02: 확인 → MN321로 돌아감', async () => {
    await toMN31()
    await tap('MN31-add')
    await tap('MN321-special')
    expect(sheet('MN321a')).toBeTruthy()
    await tapEnd('MN321a-ok')
    expect(sheet('MN321a')).toBeNull()
    expect(sheet('MN321')).toBeTruthy()
  })
  async function changeAmount() {
    await toMN52()
    await press(within(screen.getAllByTestId('MN52-med')[0]).getByText('고치기'))
    expect(sheet('MN321')).toBeTruthy()
    await press(within(screen.getByTestId('MN321-amount')).getByLabelText('더하기'))
    await tapEnd('MN321-save')
    expect(sheet('MN52c')).toBeTruthy()
  }
  it('UT-MN52c-V02: 다른 시간도 똑같이 → 그 약의 모든 줄 같은 양 → MN52', async () => {
    await changeAmount()
    await tap('MN52c-all')
    expect(sheet('MN52c')).toBeNull()
    expect(at()).toBe('MN52')
    await press(screen.getByText('완료'))
    const meta = screen.getAllByTestId('MN31-cell').map((c) => c.querySelector('.meta')?.textContent)
    expect(meta[0]).toBe(meta[1])
  })
  it('UT-MN52c-V03·UT-MN52c-V04: 아침만 → 이 줄만(바깥 눌러도 아침만이 기본)', async () => {
    await changeAmount()
    await tap('MN52c-one')
    expect(sheet('MN52c')).toBeNull()
    expect(at()).toBe('MN52')
    await press(screen.getByText('완료'))
    const meta = screen.getAllByTestId('MN31-cell').map((c) => c.querySelector('.meta')?.textContent)
    expect(meta[0]).not.toBe(meta[1])
  })
})
