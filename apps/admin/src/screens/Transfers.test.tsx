// @vitest-environment jsdom
// D-1226-31: '옮길 사람' 칸에 보이는 사람이 곧 고른 값(환자 폰 역할이 없어도 확인이 바로 켜짐)
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Transfers } from './Transfers'

const ok = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))

describe('수동 옮기기', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('환자 폰 역할이 없으면 첫 사람이 골라지고, 그 사람으로 확인을 보냄', async () => {
    const calls: { url: string; body: string }[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = String(input)
      calls.push({ url, body: String(init?.body ?? '') })
      if (url.endsWith('/transfers/check')) return ok({ household_ok: true, permission_ok: true, sender: null })
      return ok({
        items: [],
        admins: 1,
        people: [{ person_id: 'p-self', person: '나', role_word: '본인', device: '폰 1', revoked: false }],
      })
    })
    render(<Transfers alias="h1" go={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText(/문의 번호/), { target: { value: 'Q-1227-01' } })
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/transfers/check'))).toBe(true), { timeout: 2000 })
    expect(calls.find((c) => c.url.endsWith('/transfers/check'))!.body).toContain('p-self')
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('p-self')
  })

  it('방법마다 옮김과 실패를 세고, 끝까지 가지 못한 것은 멈춘 단계와 가구를 보임(IT-WDR-ADM-01)', async () => {
    const stuck = { id: 't1', at: '2026-12-28T00:00:00Z', method: 'family', method_word: '가족 도움(X7L)' }
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
      String(input).endsWith('/transfers/summary')
        ? ok({
            days: 30,
            methods: [{ method: 'qr', method_word: 'QR(O03a) · 1회', done: 3, moving: 1, failed: 2 }],
            stuck: [{ ...stuck, status: 'failed', result: '실패 · 받기 · 이전 폰에서 멈춤', household: 'H-7Q2' }],
          })
        : ok({ items: [], admins: 1, people: [] }),
    )
    const go = vi.fn()
    render(<Transfers alias="h1" go={go} />)
    expect((await screen.findByLabelText('방법별 옮기기')).textContent).toContain('QR(O03a) · 1회312')
    expect(screen.getByText('실패 · 받기 · 이전 폰에서 멈춤')).toBeTruthy()
    fireEvent.click(screen.getByText('H-7Q2'))
    expect(go).toHaveBeenCalledWith('/family/H-7Q2')
  })
})
