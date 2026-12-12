// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Screen, Tabs } from './kit'

describe('B1 아래 탭 5칸 · 진행 막대', () => {
  it('탭은 5칸이고 가운데 ＋기록이 PLUS로 간다', () => {
    const go = vi.fn()
    const { container } = render(<Tabs on="H1" go={go} />)
    expect(container.querySelectorAll('.tabs button')).toHaveLength(5)
    fireEvent.click(screen.getByTestId('tab-PLUS'))
    expect(go).toHaveBeenCalledWith('PLUS')
    expect(screen.queryByTestId('tab-X2')).toBeNull()
  })
  it('인트로 4칸 진행 막대는 칸 아래 단계 이름과 n/4를 보인다', () => {
    const { container } = render(
      <Screen progress={[2, 4]} title="x">
        <p>본문</p>
      </Screen>,
    )
    expect(container.querySelectorAll('.progress .seg')).toHaveLength(4)
    expect(container.querySelector('.progress .seg.now span')?.textContent).toBe('가족과 나누기')
    expect(container.querySelector('.progress-count')?.textContent).toBe('2/4')
  })
})
