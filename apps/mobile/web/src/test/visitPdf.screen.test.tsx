// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { breaksOf, buildPdf, cutPages, elementPdf, type Row } from '../data/pdf'
import { VisitSheet } from '../screens/Visit'
import { renderWith } from './render'
import { selfCtx } from './scenarioKit'

const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}

const bridge = vi.hoisted(() => ({ pdfFile: vi.fn(async () => undefined) }))
vi.mock('../bridge/core', async (orig) => ({
  ...((await orig()) as object),
  DanaCore: { pdfFile: bridge.pdfFile, appInfo: () => Promise.resolve({ pdf: true }) },
}))
vi.mock('../data/localPrefs', async (real) => ({
  ...(await real<typeof import('../data/localPrefs')>()),
  appFeatures: vi.fn(async () => ({ pdf: true })),
}))
vi.mock('../data/pdf', async (real) => ({
  ...(await real<typeof import('../data/pdf')>()),
  elementPdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
}))

describe('X9 PDF 저장 · 공유', () => {
  const pdfFile = bridge.pdfFile
  beforeEach(() => pdfFile.mockClear())
  it.each([
    ['PDF 저장', 'save'],
    ['PDF 공유', 'share'],
  ])('%s → 누르는 것 없는 한 장을 PDF로 넘김', async (label, action) => {
    const { ctx, me } = await selfCtx()
    renderWith(<VisitSheet visitId={null} onBack={vi.fn()} />, ctx, me, me)
    await click(await screen.findByRole('button', { name: label }))
    await waitFor(() => expect(pdfFile).toHaveBeenCalled(), { timeout: 3000 })
    expect(pdfFile).toHaveBeenCalledWith(expect.objectContaining({ action, data: btoa('%PDF') }))
    const stage = vi.mocked(elementPdf).mock.calls.at(-1)![0]
    expect(stage.querySelector('button.btn-row, .x9-helped')).toBeNull()
    if (action === 'save') expect(screen.getByRole('status').textContent).toContain('‘다운로드’에 저장')
  })
})

describe('PDF 만들기', () => {
  it('쪽마다 그림 하나, xref 위치가 맞음', () => {
    const out = buildPdf([
      { jpeg: new Uint8Array([1, 2, 3]), w: 780, h: 1100 },
      { jpeg: new Uint8Array([4]), w: 780, h: 100 },
    ])
    const s = new TextDecoder('latin1').decode(out)
    expect(s.startsWith('%PDF-1.4')).toBe(true)
    expect(s).toContain('/Count 2')
    const at = Number(s.match(/startxref\n(\d+)/)![1])
    expect(s.slice(at, at + 4)).toBe('xref')
    for (const [i, line] of s.slice(at).split('\n').slice(3, 11).entries())
      expect(s.slice(Number(line.slice(0, 10))).startsWith(`${i + 1} 0 obj`)).toBe(true)
  })
  it('카드 아래 끝에서 쪽을 나누고, 긴 덩어리는 그 자리에서 자름', () => {
    expect(cutPages([100, 300, 500], 500, 350)).toEqual([
      [0, 300],
      [300, 500],
    ])
    expect(cutPages([900], 900, 400)).toEqual([
      [0, 400],
      [400, 800],
      [800, 900],
    ])
  })
  it('카드 사이에서 자르고, 소제목만 앞쪽에 남기지 않는다', () => {
    const run = (n: number, r: Row): Row[] => Array(n).fill(r)
    // 바탕 10 · 카드 100(빈 줄 포함) · 바탕 10 · 소제목 16 · 바탕 10 · 카드 50 · 바탕 40
    const rows = [
      ...run(10, 2),
      ...run(40, 0),
      ...run(20, 1),
      ...run(40, 0),
      ...run(10, 2),
      ...run(16, 0),
      ...run(10, 2),
      ...run(50, 0),
      ...run(40, 2),
    ]
    const { safe, best, total } = breaksOf(rows)
    expect(best).toEqual([5, 115, 216])
    expect(safe).toEqual([5, 60, 115, 216])
    expect(total).toBe(204)
    expect(cutPages(safe, total, 160, best)).toEqual([
      [0, 115],
      [115, 204],
    ])
  })
})
