// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { now as nowMs } from '../app/clock'
import { Shell } from '../App'
import { closeNoticeLine, noticeForLine, setNoticesApi, type NoticeItem } from '../data/notices'
import { noteSettings, resetSettings } from '../data/settings'
import { ChatBadge } from '../screens/ChatBadge'
import { ChatList } from '../screens/ChatList'
import { NoticeLine } from '../ui/NoticeLine'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 공지 한 줄(명세 v4.143 H1b · C7b). 예시 글은 지어낸 것 */
const DAY = 24 * 3600 * 1000
const item = (id: string, o: Partial<NoticeItem> = {}, days = 1): NoticeItem => ({
  id,
  title: `공지 ${id}`,
  body: '내용',
  important: false,
  pinned: false,
  link: '',
  starts_at: new Date(nowMs() - days * DAY).toISOString(),
  read: false,
  ...o,
})
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null
const click = (id: string) =>
  act(async () => {
    fireEvent.click(byId(id)!)
  })
/** 서버 흉내: 읽음을 기억한다 */
function serve(items: NoticeItem[]) {
  const call = vi.fn(async (r: { method: string; path: string }) => {
    const m = /^\/v1\/notices\/(.+)\/read$/.exec(r.path)
    if (m) items = items.map((n) => (n.id === m[1] ? { ...n, read: true } : n))
    return r.path === '/v1/notices' ? { status: 200, data: { items } } : { status: 204 }
  })
  setNoticesApi(call as never)
  return { call, add: (n: NoticeItem) => (items = [n, ...items]) }
}

beforeEach(() => {
  localStorage.clear()
  resetSettings()
})
afterEach(() => setNoticesApi(null))

describe('고르기', () => {
  it('UT-H1b-01: 안 읽은 것 가운데 중요한 것 먼저, 그다음 새것 · 읽은 것과 닫은 것은 뺌', () => {
    const list = [item('a', {}, 1), item('b', { important: true }, 3), item('c', { read: true, important: true }, 0)]
    expect(noticeForLine(list, nowMs())?.id).toBe('b')
    closeNoticeLine('b')
    expect(noticeForLine(list, nowMs())?.id).toBe('a')
    closeNoticeLine('a')
    expect(noticeForLine(list, nowMs())).toBeNull()
  })
  it('UT-H1b-02: 올린 지 14일이 지나면 안 보임 · 날수는 서버 설정을 따름', () => {
    expect(noticeForLine([item('a', {}, 13)], nowMs())?.id).toBe('a')
    expect(noticeForLine([item('a', {}, 15)], nowMs())).toBeNull()
    noteSettings({ notice_line_days: 30 })
    expect(noticeForLine([item('a', {}, 15)], nowMs())?.id).toBe('a')
  })
})

describe('대화 목록 · 홈', () => {
  const noop = () => undefined
  it('UT-C7b-01: 대화 목록 맨 위 한 줄, 다나 소식 방은 없고 탭 배지에 공지를 세지 않음', async () => {
    serve([item('a')])
    const { ctx, me } = await selfCtx()
    const notice = vi.fn()
    renderWith(
      <>
        <ChatList tab={noop} open={noop} family={noop} notice={notice} />
        <ChatBadge />
      </>,
      ctx,
      me,
      me,
    )
    await settle()
    expect(byId('notice-line')!.textContent).toContain('공지 a')
    expect(screen.queryByText('다나 소식')).toBeNull()
    expect(byId('tab-unread')).toBeNull()
    await click('notice-line-go')
    expect(notice).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }))
    await click('notice-line-x')
    expect(byId('notice-line')).toBeNull()
  })
  it('UT-H1b-03: 홈을 보는 동안 온 공지는 끼어들지 않고, 앱으로 돌아올 때 뜸', async () => {
    const s = serve([])
    const { ctx, me } = await selfCtx()
    const line = <NoticeLine still open={noop} />
    renderWith(line, ctx, me, me)
    await settle()
    s.add(item('late'))
    // 다른 화면이 목록을 새로 받아 폰에 둔 뒤에도 그대로
    const { loadNotices } = await import('../data/notices')
    await loadNotices()
    await settle()
    expect(byId('notice-line')).toBeNull()
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(byId('notice-line')!.textContent).toContain('공지 late')
  })
  it('IT-H1b-01: 줄 → 공지 보기 → ‹ 공지 목록, 읽으면 줄이 사라짐', async () => {
    serve([item('a')])
    const { loadNotices } = await import('../data/notices')
    await loadNotices()
    const { ctx, me } = await selfCtx()
    renderWith(<Shell firstTime={false} />, ctx, me, me)
    await settle()
    await click('notice-line-go')
    await settle()
    expect(screen.getByRole('heading', { name: '공지 보기' })).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByLabelText('뒤로'))
    })
    expect(byId('X17-list')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByLabelText('뒤로'))
    })
    await settle()
    expect(byId('tab-C7')).toBeTruthy()
    expect(byId('notice-line')).toBeNull()
  })
  it('IT-H1b-02: 앱 화면으로 바로 가는 공지도 누르면 읽음으로', async () => {
    const s = serve([item('a', { link: 'X14c' })])
    const { loadNotices } = await import('../data/notices')
    await loadNotices()
    const { ctx, me } = await selfCtx()
    renderWith(<Shell firstTime={false} />, ctx, me, me)
    await settle()
    await click('notice-line-go')
    expect(s.call).toHaveBeenCalledWith({ method: 'POST', path: '/v1/notices/a/read' })
  })
  it('IT-N-01: 폰의 공지 알림을 누르면 더보기 › 공지', async () => {
    serve([item('a')])
    const { ctx, me } = await selfCtx()
    renderWith(<Shell firstTime={false} />, ctx, me, me)
    await settle()
    act(() => void window.__danaOpen!('news'))
    await settle()
    expect(byId('X17-list')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByLabelText('뒤로'))
    })
    expect(screen.getByRole('heading', { name: '더보기' })).toBeTruthy()
  })
})
