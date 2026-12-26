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
})
