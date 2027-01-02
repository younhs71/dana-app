// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MedNew } from '../screens/MedNew'
import { makeCtx, renderWith } from './render'

/** 시나리오 연결 4차(새 약 등록 처음 화면 사이 이동) */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
function intro() {
  const p = { name: '하늘이', self: true, onBack: vi.fn(), later: vi.fn(), done: vi.fn() }
  renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} intro={p} />, makeCtx(), 'p1', 'p1')
  return p
}

describe('MN1 · MN2e 이동', () => {
  it('UT-MN1-V05: 나중에 할게요 → 인트로로 돌아감(인트로에서만 보임)', async () => {
    const p = intro()
    await tap('MN1-later')
    expect(p.later).toHaveBeenCalledTimes(1)
  })
  it('UT-MN1-V06: 인트로에서 뒤로 ‹ → OP8', async () => {
    const p = intro()
    await act(async () => {
      fireEvent.click(screen.getByLabelText('뒤로'))
    })
    expect(p.onBack).toHaveBeenCalledTimes(1)
  })
  it('UT-MN1-V05: 인트로가 아니면 나중에 할게요가 없다', async () => {
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
    expect(at()).toBe('MN1')
    expect(screen.queryByTestId('MN1-later')).toBeNull()
  })
})
