// @vitest-environment jsdom
// AT-ADM-N10 · N11 · N12 · N13 · N14 · AUDIT(화면 쪽): 문서 판 · 크레딧 입력 · 메시지 · 중요 공지 확인 · 배너 저장
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import fx from '../../../tests/fixtures/ops.json'
import { Shell } from '../../shell/Shell'

const reply = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

type Call = { url: string; method: string; body: Record<string, unknown> | null }

function server(over: (c: Call) => Promise<Response> | undefined = () => undefined) {
  const calls: Call[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(input)
    const c = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null }
    calls.push(c)
    const o = over(c)
    if (o) return o
    if (url === '/admin/api/me') return reply({ alias: '운영자 A', role: 'ops', role_word: '기술운영' })
    if (url === '/admin/api/policy-docs') return reply(fx.docs)
    if (url.startsWith('/admin/api/audit')) return reply(fx.audit)
    if (url === '/admin/api/config') return reply(fx.config)
    if (url === '/admin/api/messages') return reply(fx.messages)
    if (url === '/admin/api/notices') return reply(fx.notices)
    if (url === '/admin/api/banners') return reply(fx.banners)
    return reply({})
  })
  return calls
}

const at = (path: string) => window.history.replaceState(null, '', path)

describe('A6 감사 · 공지 · 설정 · 배너 화면', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('⑩ 문서 판: 표 · 동의 문구 사람 수 · 감사 이력으로', async () => {
    server()
    at('/audit')
    render(<Shell />)
    expect(await screen.findByText('3 보관 · 지우기(문의 1년) · 5 국외 이전')).toBeTruthy()
    expect(screen.getByText('동의 41명')).toBeTruthy()
    fireEvent.click(screen.getByText('감사 이력 ›'))
    expect(await screen.findByText('관리자 조치 · 4건')).toBeTruthy()
    expect(screen.getByText('D-7KQ2').getAttribute('href')).toBe('/audit/devices/D-7KQ2')
  })

  it('감사 이력: 조치 거르기는 서버에 묻는다', async () => {
    const calls = server()
    at('/audit/log')
    render(<Shell />)
    await screen.findByText('관리자 조치 · 4건')
    fireEvent.change(screen.getByLabelText('조치'), { target: { value: 'device_revoke' } })
    await waitFor(() => expect(calls.some((c) => c.url.includes('action=device_revoke'))).toBe(true))
  })

  it('⑪ 크레딧 잔액 넣기 → 서버로 · 지금 값 바뀜', async () => {
    const calls = server((c) =>
      c.url === '/admin/api/config/credit'
        ? reply({ credit: { amount: 79.5, on: '2026-12-10', source: 'admin' }, credit_by: '운영자 A' })
        : undefined,
    )
    at('/config')
    render(<Shell />)
    expect(await screen.findByText('초대 링크 · 코드')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('잔액(USD)'), { target: { value: '79.5' } })
    fireEvent.change(screen.getByLabelText('기준일'), { target: { value: '2026-12-10' } })
    fireEvent.click(screen.getByRole('button', { name: '넣기' }))
    expect(await screen.findByText(/크레딧 잔액을 넣었어요/)).toBeTruthy()
    const sent = calls.find((c) => c.url === '/admin/api/config/credit')!
    expect(sent.body).toMatchObject({ amount: 79.5, on: '2026-12-10' })
    expect(screen.getByText(/지금 \$79.5 · 기준일 2026-12-10/)).toBeTruthy()
  })

  it('⑫ 메시지: 새 코드 꼬리표 · 7일 건수', async () => {
    server()
    at('/messages')
    render(<Shell />)
    expect(await screen.findByText('새로 · F-03')).toBeTruthy()
    expect(screen.getByText(/서버 오류\(5xx\)는 따로 7일 0건/)).toBeTruthy()
  })

  it('⑬ 중요 공지: 409 확인 → 알림 보내고 게시(confirm)', async () => {
    let first = true
    const calls = server((c) => {
      if (c.url === '/admin/api/notices' && c.method === 'POST') {
        if (first) {
          first = false
          return reply({ code: 'ADM0062', message: '확인', audience: 41, week_news: 1, week_limit: 1 }, 409)
        }
        return reply({ ...fx.notices.items[0], id: 'n-x', signal: { sent: 3, failed: 0 }, week_warn: true })
      }
      return undefined
    })
    at('/notices')
    render(<Shell />)
    await screen.findByText('12월 20일 새벽 점검 안내')
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '점검 안내' } })
    fireEvent.change(screen.getByLabelText('본문 (글과 링크만)'), { target: { value: '본문' } })
    fireEvent.click(screen.getByLabelText('중요(소식 방 한 줄 + 알림)'))
    fireEvent.click(screen.getByRole('button', { name: '게시' }))
    expect(await screen.findByText(/가족 폰 41명/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '알림 보내고 게시' }))
    expect(await screen.findByText(/알림 신호를 보냈어요/)).toBeTruthy()
    const posts = calls.filter((c) => c.method === 'POST')
    expect(posts.map((c) => c.body?.confirm)).toEqual([undefined, true])
    expect(screen.getByText(/주 1회\)을 넘었어요/)).toBeTruthy()
  })

  it('⑭ 배너: 첫 배너 고치기 → 저장(PATCH)', async () => {
    const calls = server((c) =>
      c.method === 'PATCH' ? reply({ ...fx.banners, saved: 'b-1', over: false }) : undefined,
    )
    at('/banners')
    render(<Shell />)
    expect(await screen.findByText('1 · 고치기')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText(/저장했어요/)).toBeTruthy()
    const p = calls.find((c) => c.method === 'PATCH')!
    expect(p.url).toBe('/admin/api/banners/b-1')
    expect(p.body).toMatchObject({ link: 'MN1', order: 1, on: true })
  })
})
