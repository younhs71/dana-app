// @vitest-environment jsdom
// AT-ADM-N7-1 · N7-2 · F2-1(화면 쪽): 목록 → 상세, 단계 누르면 서버로, 금지어 경고 뒤 한 번 더 눌러 보냄, FAQ 게시
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fx from '../../tests/fixtures/support.json'
import { Shell } from '../shell/Shell'

const ok = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))

type Call = { url: string; method: string; body: unknown }

function server(over: (c: Call) => unknown = () => undefined) {
  const calls: Call[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(input)
    const c = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null }
    calls.push(c)
    const o = over(c)
    if (o !== undefined) return ok(o)
    if (url === '/admin/api/me') return ok({ alias: '운영자 A', role: 'ops', role_word: '기술운영' })
    if (url.startsWith('/admin/api/support/tickets?')) return ok(fx.tickets)
    const m = url.match(/^\/admin\/api\/support\/tickets\/([^/]+)(\/\w+)?$/)
    if (m) {
      const row = fx.tickets.items.find((t) => t.id === m[1])!
      if (m[2] === '/stage') return ok({ ...row, stage: (c.body as { stage: string }).stage, status: 'checking' })
      if (m[2]) return ok(row)
      return ok({ ...row, ...(fx.detail as Record<string, object>)[m[1]] })
    }
    if (url === '/admin/api/words/check') return ok({ hits: [] })
    if (url === '/admin/api/faq') return ok(fx.faq)
    if (url.startsWith('/admin/api/faq/')) return ok({ ...fx.faq.items[2], version: 2, draft: false })
    return ok({})
  })
  return calls
}

describe('문의 · FAQ 화면(A4)', () => {
  beforeEach(() => window.history.replaceState(null, '', '/support'))
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('문의함 목록: 번호 · 분류 · 바로 메일 · 앱 상태 · 내부 단계 · 담당', async () => {
    server()
    render(<Shell />)
    expect(await screen.findByRole('heading', { level: 1, name: '문의함' })).toBeTruthy()
    expect(await screen.findByText('R-1207-03')).toBeTruthy()
    expect(screen.getByText(/12\/7 10:05 · 바로 메일/)).toBeTruthy()
    expect(screen.getByText('답이 왔어요(answered)')).toBeTruthy()
    expect(screen.getByRole('tab', { name: '문의함' }).getAttribute('aria-selected')).toBe('true')
  })

  it('붙인 문서는 이름으로 내려받고, 이어 적은 글에는 보낸 폰, 지운 것은 수만(명세 v4.122)', async () => {
    const f = { message_id: 'm1', size: 1258291, purged: false, mime: 'application/pdf' }
    server((c) =>
      c.url.endsWith('/tickets/t-r1207')
        ? {
            ...fx.tickets.items[0],
            ...fx.detail['t-r1207'],
            messages: [
              {
                id: 'm1',
                author: 'user',
                body: '두 번 울려요',
                created_at: '2026-12-07T01:05:00Z',
                phone: { app_ver: 'n3', web_ver: 'w41.b3', model: '시험 폰', os: 'Android 16' },
              },
            ],
            files: [
              { ...f, id: 'f1', name: '알림 기록.pdf' },
              { ...f, id: 'f2', name: null, purged: true },
            ],
          }
        : undefined,
    )
    render(<Shell />)
    fireEvent.click(await screen.findByText('R-1207-03'))
    const link = await screen.findByRole('link', { name: '알림 기록.pdf' })
    expect(link.getAttribute('href')).toBe('/admin/api/support/tickets/t-r1207/photos/f1')
    expect(screen.getByText(/시험 폰 · Android 16/)).toBeTruthy()
    expect(screen.getByText('붙인 것 1개는 보관 기간이 지나 지웠어요.')).toBeTruthy()
  })

  it('오류 신고를 열면 단계 7칸 · 사진 · 분류 · 연결된 정보, 단계를 누르면 서버로', async () => {
    const calls = server()
    render(<Shell />)
    fireEvent.click(await screen.findByText('R-1207-03'))
    expect(window.location.pathname).toBe('/support/t-r1207')
    expect(await screen.findByRole('img', { name: '사진 1' })).toBeTruthy()
    const steps = within(screen.getByRole('group', { name: /처리 단계/ })).getAllByRole('button')
    expect(steps.map((s) => s.textContent)).toEqual([
      '접수 10:05',
      '분류',
      '담당',
      '조치',
      '수정 판 배포',
      '재시험',
      '종료',
    ])
    expect(screen.getByRole('radio', { name: '결함 (요구사항과 다름)' })).toHaveProperty('checked', true)
    expect(screen.getByText('사람 P-7A2')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '조치' }))
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/stage') && c.method === 'POST')).toBe(true))
    expect(calls.find((c) => c.url.endsWith('/stage'))!.body).toEqual({ stage: 'action' })
  })

  it('답: 금지어가 있으면 경고만, 한 번 더 누르면 보냄', async () => {
    const calls = server((c) =>
      c.url === '/admin/api/words/check' ? { hits: [{ kind: 'judge', word: '드세요' }] } : undefined,
    )
    window.history.replaceState(null, '', '/support/t-q1211')
    render(<Shell />)
    const box = await screen.findByRole('textbox', { name: /답 \(1분 안에/ })
    fireEvent.change(box, { target: { value: '저녁에 한 번 더 드세요' } })
    fireEvent.click(screen.getByRole('button', { name: '답 보내기' }))
    expect(await screen.findByText(/복용 판단 '드세요'/)).toBeTruthy()
    expect(calls.some((c) => c.url.endsWith('/reply'))).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '그대로 보내기' }))
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/reply'))).toBe(true))
    expect(calls.find((c) => c.url.endsWith('/reply'))!.body).toEqual({ body: '저녁에 한 번 더 드세요' })
  })

  it('자주 묻는 질문: 초안 · 판 · 30% 표시, 고르고 게시하면 저장 → 게시', async () => {
    const calls = server()
    window.history.replaceState(null, '', '/support/faq')
    render(<Shell />)
    expect(await screen.findByText('게시 · 판 3')).toBeTruthy()
    expect(screen.getByText('초안 · 판 2 (지금 앱은 판 1)')).toBeTruthy()
    expect(screen.getByText(/'안 됐어요' 30% 넘음/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '폰을 바꾸면 기록은 어떻게 되나요?' }))
    fireEvent.click(screen.getByRole('button', { name: '미리 보기' }))
    expect(screen.getByLabelText('앱 X11a 미리 보기')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '게시' }))
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/publish'))).toBe(true))
    const i = calls.findIndex((c) => c.url === '/admin/api/faq' && c.method === 'POST')
    expect(i).toBeGreaterThan(-1)
    expect(calls.findIndex((c) => c.url.endsWith('/publish'))).toBeGreaterThan(i)
    expect(await screen.findByText(/게시했어요\(판 2\)/)).toBeTruthy()
  })
})
