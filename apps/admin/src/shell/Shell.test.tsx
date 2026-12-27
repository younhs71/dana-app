// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { alias } from '../data/alias'
import { MENU, menuOf } from '../data/menu'
import { Shell } from './Shell'

const reply = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

describe('공통 메뉴 · 틀(AT-ADM-NAV)', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'))
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('메뉴 16개 · 와이어프레임 순서 · 꼬리표', () => {
    expect(MENU.map((m) => `${m.label} ${m.tier}`)).toEqual([
      '상태판 P0',
      '대화 스튜디오 P0',
      '실행 이력 P0',
      '약·OCR P0',
      '배포 P0',
      '가족·기기 P0',
      '문의·결함 P0',
      '플래그·지표 P1',
      '여남이 문구 P1',
      '감사·동의 P0·P1',
      '코드·설정값 P0·P1',
      '오류·안내 메시지 P0·P1',
      '공지사항 P0',
      '홈·배너 P0·P1',
      '모임 P0',
      '구조 그래프 P0',
    ])
    expect(menuOf('/notices/12').key).toBe('notices')
    expect(menuOf('/nope').key).toBe('status')
  })

  it('들어오면 별명 · 권한을 메뉴 아래에, 메뉴를 누르면 제목과 aria-current가 바뀜', async () => {
    // /me만 신원으로 답한다. 상태판 데이터(/status)까지 신원 JSON으로 답하면 상태판이 시각을 못 읽어 가끔 깨졌다(A4에서 고침)
    const f = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((input) =>
        String(input) === '/admin/api/me'
          ? reply(200, { alias: '운영자 A', role: 'ops', role_word: '기술운영' })
          : reply(503, { code: 'COM0001', message: '시험: 데이터 없음' }),
      )
    render(<Shell />)
    expect(await screen.findByText('운영자 A · 기술운영 권한')).toBeTruthy()
    expect(f).toHaveBeenCalledWith('/admin/api/me', expect.objectContaining({ credentials: 'same-origin' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('운영 상태판')
    fireEvent.click(screen.getByRole('link', { name: /공지사항/ }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('공지사항')
    expect(screen.getByRole('link', { name: /공지사항/ }).getAttribute('aria-current')).toBe('page')
    expect(window.location.pathname).toBe('/notices')
  })

  it.each([
    [401, '관리자 로그인이 확인되지 않았어요'],
    [403, '관리자 명단에 없는 계정이에요'],
  ])('%i이면 들어갈 수 없음 안내', async (status, text) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => reply(status, { code: 'ADM', message: 'x' }))
    render(<Shell />)
    expect(await screen.findByText(new RegExp(text))).toBeTruthy()
    expect(screen.queryByText(/권한$/)).toBeNull()
  })

  it('서버가 늦으면 깨우는 중 표시, 답이 오면 사라짐', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let done: (r: Response) => void = () => {}
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>((r) => (done = r)))
    render(<Shell />)
    vi.advanceTimersByTime(1600)
    expect(await screen.findByText(/서버를 깨우는 중/)).toBeTruthy()
    done(new Response(JSON.stringify({ alias: '운영자 A', role: 'ops', role_word: '기술운영' }), { status: 200 }))
    await waitFor(() => expect(screen.queryByText(/서버를 깨우는 중/)).toBeNull())
    vi.useRealTimers()
  })
})

describe('가명 규칙(ADM-CMN-04)', () => {
  it('가구 H- · 기기 D- · 사람 P-', () => {
    expect(alias('household', '7q2a-11')).toBe('H-7Q2')
    expect(alias('device', '9f3b')).toBe('D-9F')
    expect(alias('person', '41a0c')).toBe('P-41A')
    expect(() => alias('person', '--')).toThrow()
  })
})
