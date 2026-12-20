// @vitest-environment jsdom
// AT-AUTO-07(화면 쪽): 자동 처리 질문 — 열린 질문 · 추천 표시 · 고르면 서버로 답, 탭에서 들어옴
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Shell } from '../shell/Shell'

const ok = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))

const Q = {
  id: 'q1',
  ref_no: 'R-1220-04',
  title: '새벽 0:00 두 장 수정 방법',
  detail: 'MN321 시각 줄',
  options: ['시각 줄 지우기', '선택창 고치기'],
  recommended: 1,
  status: 'open',
  answer: null,
  created_at: '2026-12-20T00:00:00Z',
  answered_at: null,
}

describe('자동 처리 질문', () => {
  beforeEach(() => window.history.replaceState(null, '', '/support/auto'))
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('열린 질문을 보여 주고 고르면 답을 보낸다', async () => {
    const calls: { url: string; body: unknown }[] = []
    let answered = false
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = String(input)
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null })
      if (url === '/admin/api/me') return ok({ alias: '운영자 A', role: 'ops', role_word: '기술운영' })
      if (url === '/admin/api/auto/questions')
        return ok(answered ? { items: [{ ...Q, status: 'answered', answer: 1 }], open: 0 } : { items: [Q], open: 1 })
      if (url === '/admin/api/auto/questions/q1/answer') {
        answered = true
        return ok({ ...Q, status: 'answered', answer: 1 })
      }
      return ok({})
    })
    render(<Shell />)
    expect(await screen.findByRole('heading', { level: 1, name: '자동 처리 질문' })).toBeTruthy()
    expect(await screen.findByText('R-1220-04 · 새벽 0:00 두 장 수정 방법')).toBeTruthy()
    expect(screen.getByRole('tab', { name: '자동 처리 질문' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '2. 선택창 고치기 (추천)' }))
    await waitFor(() => expect(calls.some((c) => c.url === '/admin/api/auto/questions/q1/answer')).toBe(true))
    expect(calls.find((c) => c.url.endsWith('/answer'))!.body).toEqual({ choice: 1 })
    expect(await screen.findByText('지금 여쭐 것이 없어요.')).toBeTruthy()
  })
})
