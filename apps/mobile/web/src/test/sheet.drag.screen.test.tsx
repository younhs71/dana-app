// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Sheet } from '../ui/kit'

afterEach(cleanup)

const drag = (el: Element, dy: number, dx = 0) => {
  fireEvent.touchStart(el, { touches: [{ clientX: 100, clientY: 100 }] })
  fireEvent.touchMove(el, { touches: [{ clientX: 100 + dx, clientY: 100 + dy }] })
  fireEvent.touchEnd(el, { changedTouches: [{ clientX: 100 + dx, clientY: 100 + dy }] })
}

function open() {
  const onClose = vi.fn()
  render(
    <Sheet title="창" onClose={onClose}>
      <p>본문</p>
      <input aria-label="글" />
    </Sheet>,
  )
  return { onClose, sheet: screen.getByRole('dialog') }
}

describe('아래에서 올라온 창 끌어 내려 닫기(명세 v4.157)', () => {
  it('길게 끌어 내리면 닫힘', () => {
    const { onClose } = open()
    drag(screen.getByText('본문'), 160)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('짧게 · 위로 · 옆으로 · 입력칸에서는 안 닫힘', () => {
    const { onClose, sheet } = open()
    drag(screen.getByText('본문'), 20)
    drag(screen.getByText('본문'), -160)
    drag(screen.getByText('본문'), 100, 200)
    drag(screen.getByLabelText('글'), 160)
    expect(onClose).not.toHaveBeenCalled()
    expect(sheet.style.transform).toBe('')
  })

  it('창 안을 내려 본 상태(scrollTop > 0)에서는 안 닫힘', () => {
    const { onClose, sheet } = open()
    Object.defineProperty(sheet, 'scrollTop', { value: 30 })
    drag(screen.getByText('본문'), 160)
    expect(onClose).not.toHaveBeenCalled()
  })
})
