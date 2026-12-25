// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SortTable } from './SortTable'

afterEach(cleanup)

type Row = { name: string; n: number | null; state: string }
const rows: Row[] = [
  { name: '다', n: 10, state: '끊김' },
  { name: '가', n: null, state: '확인됨' },
  { name: '나', n: 9, state: '확인됨' },
]

const view = () =>
  render(
    <SortTable
      rows={rows}
      cols={[
        { label: '이름', by: (r) => r.name },
        { label: '수', by: (r) => r.n },
      ]}
      status={(r) => r.state}
    >
      {(r, _i, no) => (
        <tr key={r.name}>
          {no}
          <td>{r.name}</td>
          <td>{r.n ?? '—'}</td>
        </tr>
      )}
    </SortTable>,
  )

const lines = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.textContent)

describe('SortTable', () => {
  it('총 건수와 상태별 건수', () => {
    const { container } = view()
    expect(container.querySelector('.a-count')?.textContent).toBe('총 3건끊김 1확인됨 2')
  })
  it('누를 때마다 오름 → 내림 → 원래 순서, 순번은 보이는 차례, 빈 값은 맨 아래', () => {
    view()
    const head = screen.getByRole('button', { name: '수' })
    expect(lines()).toEqual(['1다10', '2가—', '3나9'])
    fireEvent.click(head)
    expect(lines()).toEqual(['1나9', '2다10', '3가—'])
    expect(head.closest('th')?.getAttribute('aria-sort')).toBe('ascending')
    fireEvent.click(head)
    expect(lines()).toEqual(['1다10', '2나9', '3가—'])
    fireEvent.click(head)
    expect(lines()).toEqual(['1다10', '2가—', '3나9'])
  })
})
