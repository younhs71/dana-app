// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MedNew } from '../screens/MedNew'
import { makeCtx, renderWith } from './render'

const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const summary = () => screen.getByTestId('MN31-summary').textContent

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 22, 40) })
})
afterEach(() => {
  vi.useRealTimers()
})

it('D-1226-94 밤 10:40에 넣은 밤 11시 약은 오늘부터, 내일로 고르면 내일부터 그대로', async () => {
  renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
  await tap('MN1-manual')
  fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
  await tap('MNA1-direct')
  await tap('MN321a-add-time')
  for (let i = 0; i < 4; i++) await tap('TP1-step-30') // 오후 9:00 → 11:00
  await tap('TP1-ok')
  await tap('MNA1-MN321a-ok')
  await tap('MNA1-done')
  expect(summary()).toContain('12월 26일 오후 11:00부터 · 12월 28일까지')

  await tap('MN31-sum-edit')
  expect(screen.getByText('오늘 오후 11:00 약이 남아 오늘부터로 정했어요')).toBeTruthy()
  fireEvent.change(screen.getByTestId('MN51-start'), { target: { value: '2026-12-27' } })
  await tap('MN31-MN51-save')
  expect(summary()).toContain('12월 27일 아침부터 · 12월 29일까지')
})
