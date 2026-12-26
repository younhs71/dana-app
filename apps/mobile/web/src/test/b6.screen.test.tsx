// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { now as nowMs } from '../app/clock'
import {
  canDefer,
  closeBanner,
  deferReconsent,
  loadBanners,
  loadNotices,
  markNoticeRead,
  orderNotices,
  setNoticesApi,
  unreadOf,
} from '../data/notices'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { Home } from '../screens/Home'
import { More } from '../screens/More'
import { ConsentFlow, NewsRoom, NoticeList, NoticeView } from '../screens/News'
import { makeCtx, renderWith } from './render'

/** B6 공지 · 다나 소식 방 · 홈 배너 · 다시 동의(화면명세 v4.8 X17 · X17a · C12 · H1 배너 · X14c). 예시 글은 지어낸 것 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null

beforeEach(() => window.history.pushState({}, '', '/?demo')) // 견본 공지 3 · 배너 3(서버 없음)
afterEach(() => {
  setNoticesApi(null)
  window.history.pushState({}, '', '/')
})

async function mom() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me }
}
async function med(ctx: ReturnType<typeof makeCtx>, person: string, at: string) {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: person, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: person,
    bundle_id: b,
    slot: null,
    fixed_time: at,
    starts_date: todayIso(),
    ends_date: null,
  })
}

describe('공지 데이터', () => {
  it('고정이 맨 위, 나머지는 최신순 · 안 읽은 수', () => {
    const base = { body: '', important: false, link: '', read: false }
    const list = orderNotices([
      { ...base, id: 'a', title: 'a', pinned: false, starts_at: '2026-12-01T00:00:00Z' },
      { ...base, id: 'b', title: 'b', pinned: false, starts_at: '2026-12-05T00:00:00Z' },
      { ...base, id: 'c', title: 'c', pinned: true, starts_at: '2026-11-01T00:00:00Z', read: true },
    ])
    expect(list.map((n) => n.id)).toEqual(['c', 'b', 'a'])
    expect(unreadOf(list)).toBe(2)
  })
  it('서버에서 받아 폰에 두고, 연결이 없으면 마지막 목록 · 열면 읽음', async () => {
    const item = {
      id: 'n1',
      title: '점검',
      body: '내용',
      important: true,
      pinned: false,
      link: '',
      starts_at: '2026-12-05T00:00:00Z',
      read: false,
    }
    const call = vi.fn().mockResolvedValueOnce({ status: 200, data: { items: [item] } })
    setNoticesApi(call as never)
    const first = await loadNotices()
    expect(first.items).toHaveLength(1)
    expect(first.offline).toBe(false)
    call.mockRejectedValueOnce(new Error('offline'))
    const off = await loadNotices()
    expect(off.offline).toBe(true)
    expect(off.items[0].title).toBe('점검')
    call.mockResolvedValue({ status: 204 })
    await markNoticeRead('n1')
    expect(call).toHaveBeenLastCalledWith({ method: 'POST', path: '/v1/notices/n1/read' })
    call.mockRejectedValueOnce(new Error('offline'))
    expect((await loadNotices()).items[0].read).toBe(true)
  })
  it('IT-V4-005N: 배너: 못 받으면 칸째 숨김 · 닫으면 오늘 · 7일 동안 안 보임 · 최대 3장 · 지표는 배너 id뿐', async () => {
    const call = vi.fn().mockRejectedValue(new Error('offline'))
    setNoticesApi(call as never)
    expect(await loadBanners(nowMs())).toEqual([])
    const items = [1, 2, 3, 4].map((i) => ({ id: `b${i}`, title: `배너 ${i}`, sub: '', link: 'MN1' }))
    call.mockReset().mockResolvedValue({ status: 200, data: { items } })
    expect((await loadBanners(nowMs())).map((b) => b.id)).toEqual(['b1', 'b2', 'b3'])
    closeBanner('b1', 7, nowMs())
    expect((await loadBanners(nowMs())).map((b) => b.id)).toEqual(['b2', 'b3', 'b4'])
    expect((await loadBanners(nowMs() + 8 * 24 * 3600_000)).map((b) => b.id)).toContain('b1')
    const metric = call.mock.calls.map((c) => c[0]).find((r) => r.path === '/v1/metrics')
    expect(metric.body).toEqual({ name: 'banner_close', props: { banner: 'b1', days: '7' } })
  })
  it('다시 동의: 한 번만 7일 미룸', () => {
    expect(canDefer('1.3')).toBe(true)
    expect(deferReconsent('1.3', nowMs())).toBe(true)
    expect(canDefer('1.3')).toBe(false)
    expect(deferReconsent('1.3', nowMs())).toBe(false)
  })
})

describe('공지 화면', () => {
  it('IT-V4-004N: X17: 고정 · 중요 꼬리표 · 안 읽음 · 줄을 누르면 열기', async () => {
    const open = vi.fn()
    renderWith(<NoticeList onBack={vi.fn()} open={open} />)
    await settle()
    const rows = screen.getByTestId('X17-list')
    expect(rows.textContent).toContain('고정')
    expect(rows.textContent).toContain('12월 20일 새벽 점검 안내')
    expect(rows.textContent).toMatch(/안 읽음/)
    fireEvent.click(byId('X17-demo-maint')!)
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'demo-maint' }))
  })
  it('IT-V4-004N: X17a: 열면 읽음 · 다나 소식 방 보기', async () => {
    const news = vi.fn()
    renderWith(<NoticeView id="demo-maint" onBack={vi.fn()} news={news} />)
    await settle()
    expect(screen.getByText('12월 20일 새벽 점검 안내')).toBeTruthy()
    expect((await loadNotices()).items.find((n) => n.id === 'demo-maint')?.read).toBe(true)
    fireEvent.click(byId('X17a-news')!)
    expect(news).toHaveBeenCalled()
  })
  it('IT-V4-004N: C12: 오래된 소식이 위 · 답장 칸 없음 · 지난 공지 · 앱 화면 링크는 해 볼게요', async () => {
    const go = vi.fn()
    const list = vi.fn()
    renderWith(<NewsRoom onBack={vi.fn()} notice={vi.fn()} list={list} go={go} />)
    await settle()
    expect(screen.getByText('운영팀 소식 · 답장 없음')).toBeTruthy()
    expect(document.querySelector('textarea, input')).toBeNull()
    fireEvent.click(byId('C12-list')!)
    expect(list).toHaveBeenCalled()
  })
  it('X1: 공지 줄에 새 글 수 알약', async () => {
    const { ctx, me } = await mom()
    renderWith(
      <More
        tab={vi.fn()}
        lifeTime={vi.fn()}
        places={vi.fn()}
        records={vi.fn()}
        invite={vi.fn()}
        visit={vi.fn()}
        alarm={vi.fn()}
        info={vi.fn()}
        display={vi.fn()}
        notices={vi.fn()}
      />,
      ctx,
      me,
      me,
    )
    await settle()
    // 견본 3건 중 안 읽은 것(앞 시험에서 연 것은 읽음)
    const n = unreadOf((await loadNotices()).items)
    expect(n).toBeGreaterThan(0)
    expect(byId('X1-notices-new')?.textContent).toContain(`새 글 ${n}`)
  })
})

describe('H1 배너 칸', () => {
  // 23:59 약이 '1시간 넘게 남음'이 되게 낮 시각으로 고정(CI가 밤 11시대에 돌면 실패하던 시계 의존)
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 7, 9, 30))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const home = (extra = {}) => (
    <Home tab={vi.fn()} addMed={vi.fn()} openRoom={vi.fn()} go={vi.fn()} openLink={vi.fn()} {...extra} />
  )
  it('IT-V4-005N: 빠른 버튼 4개는 없고, 다음 약이 1시간 넘게 남으면 배너 칸이 보임 · 누르면 정해진 화면', async () => {
    const { ctx, me } = await mom()
    await med(ctx, me, '23:59')
    const open = vi.fn()
    renderWith(home({ openLink: open }), ctx, me, me)
    await settle()
    expect(document.querySelector('.quick4')).toBeNull()
    expect(byId('H1-banner')).toBeTruthy()
    fireEvent.click(byId('H1-banner-demo-b1')!)
    expect(open).toHaveBeenCalledWith('MN1')
  })
  it('IT-V4-005N: × → 닫기 / 7일 동안 보지 않기 고르기, 닫으면 그 배너는 빠짐', async () => {
    const { ctx, me } = await mom()
    await med(ctx, me, '23:59')
    renderWith(home(), ctx, me, me)
    await settle()
    fireEvent.click(byId('H1-banner-x')!)
    expect(byId('H1-banner-close')).toBeTruthy()
    fireEvent.click(byId('H1-banner-close7')!)
    await settle()
    expect(byId('H1-banner-demo-b1')).toBeNull()
    expect(byId('H1-banner-demo-b2')).toBeTruthy()
  })
  it('D-3 재결정(12/13): 오늘 약을 다 했거나 약이 없어도(H3) 배너 칸을 보임', async () => {
    const { ctx, me } = await mom()
    renderWith(home(), ctx, me, me)
    await settle()
    expect(byId('H1-banner')).toBeTruthy()
  })
})

describe('X14c 바뀐 약관 다시 동의', () => {
  const doc = {
    kind: 'privacy' as const,
    title: '개인정보 처리방침',
    version: '1.3',
    effective: '2027년 1월 1일',
    changes: '3. 보관 · 지우기 — 1년 동안 두고 지워요',
  }
  it('체크해야 동의하고 계속 · 나중에는 한 번만(두 번째는 버튼 없음)', async () => {
    const { ctx, me } = await mom()
    const done = vi.fn()
    const r = renderWith(<ConsentFlow doc={doc} onDone={done} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('X14c-change').textContent).toContain('3. 보관 · 지우기')
    expect((byId('X14c-agree') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(byId('X14c-check')!)
    fireEvent.click(byId('X14c-agree')!)
    await settle()
    const rows = await ctx.store.select('consent', { person_id: me })
    expect(rows.some((c) => c.text_version === '1.3' && c.kind === 'sensitive')).toBe(true)
    expect(done).toHaveBeenCalledTimes(1)
    r.unmount()
    renderWith(<ConsentFlow doc={doc} onDone={done} />, ctx, me, me)
    fireEvent.click(byId('X14c-later')!)
    expect(done).toHaveBeenCalledTimes(2)
    expect(canDefer('1.3')).toBe(false)
  })
})
