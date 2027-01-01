/**
 * 공지 · 홈 배너(B6: X17 · X17a · H1b · C7b · H1 배너 칸, FR-COM-010).
 *
 * - 공지는 서버(GET /v1/notices)에서 받아 폰에 두고, 연결이 없으면 마지막 목록을 보인다. 열면 읽음(POST …/read).
 * - 홈 배너는 연결이 없거나 못 받으면 칸째 숨긴다(오래된 배너를 보이지 않는다). 최대 3장.
 * - 닫은 배너는 '오늘만' 또는 '7일 동안' 이 폰에서 숨긴다(localStorage). 눌러 본 · 닫은 수는 지표로만(배너 id뿐).
 * - 브라우저(개발)는 서버가 없어 빈 목록. 화면 캡처(?demo)만 와이어프레임 B4 v4.5의 견본 글을 보인다.
 */
import type { ApiRequest, ApiResponse } from '../api/client'
import { setting } from './settings'

export interface NoticeItem {
  id: string
  title: string
  body: string
  important: boolean
  pinned: boolean
  /** 정해진 앱 화면 ID(예: X14c). 비면 공지 보기(X17a) */
  link: string
  starts_at: string
  read: boolean
}

export interface BannerItem {
  id: string
  title: string
  sub: string
  /** 정해진 앱 화면 ID(예: MN1) 또는 'notice:<id>' */
  link: string
}

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>
let call: Call | null = null
export function setNoticesApi(c: Call | null) {
  call = c
}

const NOTICES_KEY = 'dana.notices'
const CLOSED_KEY = 'dana.banner.closed'
/** 견본 글을 보이는 때: 화면 캡처(?demo) · 접근성 검사(스크립트가 __danaDemoNotices를 켬). 앱 안에서는 쓰지 않는다 */
const demo = () =>
  typeof window !== 'undefined' &&
  (/[?&]demo\b/.test(window.location.search) || Boolean((window as { __danaDemoNotices?: boolean }).__danaDemoNotices))

/** 화면 캡처 견본(와이어프레임 B4 v4.5 X17 · C12 · H1). 날짜는 시험 시각(2026-12-07) 기준 */
const DEMO_NOTICES: NoticeItem[] = [
  {
    id: 'demo-maint',
    title: '12월 20일 새벽 점검 안내',
    body:
      '12월 20일 새벽 2시~4시 점검이 있어요.\n서버를 더 튼튼하게 고치는 점검이에요.\n' +
      '· 점검 중에도 약 알람은 폰에서 그대로 울려요\n· 그 사이 적은 기록은 폰에 두었다가 점검이 끝나면 가족 폰에 보내요\n' +
      '· 가족 폰에는 조금 늦게 보일 수 있어요\n궁금한 점은 더보기 › 도움·문의에서 물어봐 주세요',
    important: true,
    pinned: true,
    link: '',
    starts_at: '2026-12-05T09:00:00+09:00',
    read: false,
  },
  {
    id: 'demo-policy',
    title: '개인정보 처리방침이 바뀌어요',
    body: '개인정보 처리방침 새 판이 나왔어요.',
    important: false,
    pinned: false,
    link: 'X14c',
    starts_at: '2026-12-03T09:00:00+09:00',
    read: false,
  },
  {
    id: 'demo-release',
    title: '다나 새 판이 나왔어요',
    body: '약봉투 사진으로 약을 적는 길이 더 쉬워졌어요.',
    important: false,
    pinned: false,
    link: '',
    starts_at: '2026-11-28T09:00:00+09:00',
    read: true,
  },
]
const DEMO_BANNERS: BannerItem[] = [
  { id: 'demo-b1', title: '약봉투 사진으로 약 적기', sub: '찍으면 이름 · 시간을 읽어 드려요', link: 'MN1' },
  { id: 'demo-b2', title: '가족과 같이 보기', sub: '가족을 초대하면 기록을 같이 봐요', link: 'X3' },
  { id: 'demo-b3', title: '12월 20일 새벽 점검 안내', sub: '점검 중에도 약 알람은 울려요', link: 'notice:demo-maint' },
]

/** 화면 캡처(?demo) 견본: 와이어프레임 B4 v4.5 X14c */
const DEMO_PENDING: PendingDoc = {
  kind: 'privacy',
  title: '개인정보 처리방침',
  version: '1.3',
  effective: '2027년 1월 1일',
  changes:
    '3. 보관 · 지우기 — 문의 · 오류 신고의 글과 사진은 1년 동안 두고 지워요\n5. 국외 이전 — 기록을 두는 서버의 나라와 회사를 적었어요',
}

function cachedNotices(): NoticeItem[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(NOTICES_KEY) ?? 'null') as NoticeItem[] | null
    return Array.isArray(v) ? v : null
  } catch {
    return null
  }
}
function saveNotices(items: NoticeItem[]) {
  try {
    localStorage.setItem(NOTICES_KEY, JSON.stringify(items))
  } catch {
    // 저장이 안 되면 이번에만
  }
}

/** 고정이 맨 위, 나머지는 최신순 */
export function orderNotices(items: NoticeItem[]): NoticeItem[] {
  return [...items].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || String(b.starts_at).localeCompare(String(a.starts_at)),
  )
}

/** 받은 목록(새 것) · 연결이 없으면 마지막 목록. offline: 마지막 목록을 보이는 중인지 */
export async function loadNotices(): Promise<{ items: NoticeItem[]; offline: boolean }> {
  if (!call) return { items: demo() ? readLocal(DEMO_NOTICES) : [], offline: false }
  const r = await call<{ items: NoticeItem[] }>({ method: 'GET', path: '/v1/notices' }).catch(() => null)
  if (r?.status === 200 && r.data?.items) {
    const items = orderNotices(r.data.items)
    saveNotices(items)
    return { items, offline: false }
  }
  return { items: orderNotices(cachedNotices() ?? []), offline: true }
}

// 견본(?demo)의 읽음은 이 폰에만 둔다
const DEMO_READ = new Set<string>()
function readLocal(base: NoticeItem[]): NoticeItem[] {
  return orderNotices(base.map((n) => ({ ...n, read: n.read || DEMO_READ.has(n.id) })))
}

/** 열면 읽음. 서버에 알리고(실패해도 폰 목록은 읽음으로) 폰에 둔 목록도 바꾼다 */
export async function markNoticeRead(id: string): Promise<void> {
  DEMO_READ.add(id)
  const cur = cachedNotices()
  if (cur) saveNotices(cur.map((n) => (n.id === id ? { ...n, read: true } : n)))
  if (call) await call({ method: 'POST', path: `/v1/notices/${id}/read` }).catch(() => null)
}

/** 안 읽은 수(더보기 공지 줄 알약) */
export const unreadOf = (items: NoticeItem[]) => items.filter((n) => !n.read).length

/** 지금 폰에 있는 목록(기다리지 않고). 안내 줄이 화면을 연 뒤 늦게 끼어들지 않게 */
export const peekNotices = (): NoticeItem[] =>
  call ? orderNotices(cachedNotices() ?? []) : demo() ? readLocal(DEMO_NOTICES) : []

// ── 공지 한 줄(H1b · C7b): 안 읽었고, 닫지 않았고, 올린 지 notice_line_days일이 안 지난 공지 하나. 중요한 것 먼저, 그다음 새것
const LINE_KEY = 'dana.notice.closed'
function closedLines(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(LINE_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}
export function noticeForLine(items: NoticeItem[], nowMs: number): NoticeItem | null {
  const off = closedLines()
  const from = nowMs - setting('notice_line_days') * 24 * 3600 * 1000
  return (
    items
      .filter((n) => !n.read && !off.includes(n.id) && new Date(n.starts_at).getTime() >= from)
      .sort(
        (a, b) => Number(b.important) - Number(a.important) || String(b.starts_at).localeCompare(String(a.starts_at)),
      )[0] ?? null
  )
}
/** × — 이 공지의 줄만 이 폰에서 닫는다. 읽음은 아니라 더보기 › 공지에는 '안 읽음'으로 남는다 */
export function closeNoticeLine(id: string) {
  try {
    localStorage.setItem(LINE_KEY, JSON.stringify([...closedLines().filter((x) => x !== id), id].slice(-50)))
  } catch {
    // 저장이 안 되면 이번 화면에서만
  }
}

// ── 홈 배너(H1)

interface Closed {
  [id: string]: number
}
function closed(): Closed {
  try {
    return JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '{}') as Closed
  } catch {
    return {}
  }
}

/** 받은 배너 중 닫지 않은 것(최대 3장). 못 받으면 빈 줄 → 칸째 숨김 */
export async function loadBanners(nowMs: number): Promise<BannerItem[]> {
  let items: BannerItem[] = []
  if (!call) items = demo() ? DEMO_BANNERS : []
  else {
    const r = await call<{ items: BannerItem[] }>({ method: 'GET', path: '/v1/home/banners' }).catch(() => null)
    if (r?.status === 200 && r.data?.items) items = r.data.items
  }
  const hide = closed()
  return items.filter((b) => !hide[b.id] || hide[b.id] <= nowMs).slice(0, 3)
}

/** 배너 닫기: days 0은 오늘만(다음 날 새벽부터 다시), 그 밖(7)은 설정 banner_hide_days(기본 7)일 동안 보지 않기 */
export function closeBanner(id: string, days: 0 | 7, nowMs: number) {
  const d = new Date(nowMs)
  const until =
    days === 0
      ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
      : nowMs + setting('banner_hide_days') * 24 * 3600 * 1000
  try {
    localStorage.setItem(CLOSED_KEY, JSON.stringify({ ...closed(), [id]: until }))
  } catch {
    // 저장이 안 되면 이번 화면에서만
  }
  bannerMetric('banner_close', id, { days: String(days) })
}

/** 지표(보기 · 누름 · 닫기): 배너 id만. 이름 · 건강 정보는 보내지 않는다 */
export function bannerMetric(name: 'banner_view' | 'banner_tap' | 'banner_close', id: string, extra = {}) {
  if (!call) return
  void call({ method: 'POST', path: '/v1/metrics', body: { name, props: { banner: id, ...extra } } }).catch(() => null)
}

// ── X14c 다시 동의

export interface PendingDoc {
  kind: 'privacy' | 'terms'
  title: string
  version: string
  effective: string
  changes: string
}
const DEFER_KEY = 'dana.reconsent.deferred'

/** 다시 동의가 필요한 문서 판(없으면 빈 줄). 이 폰에서 7일 미룬 판은 그 기간 동안 건너뛴다 */
export async function loadPending(nowMs: number, ignoreDefer = false): Promise<PendingDoc[]> {
  if (!call) return demo() && ignoreDefer ? [DEMO_PENDING] : []
  const r = await call<{ items: PendingDoc[] }>({ method: 'GET', path: '/v1/consents/pending' }).catch(() => null)
  const items = r?.status === 200 && r.data?.items ? r.data.items : []
  const deferred = deferredUntil()
  return ignoreDefer ? items : items.filter((d) => !(deferred[d.version] > nowMs))
}
function deferredUntil(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(DEFER_KEY) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}
/** '나중에 할게요': 이 판은 consent_defer_days(기본 7)일 동안 한 번만 미룬다(두 번째 미루기는 없다) */
export function deferReconsent(version: string, nowMs: number): boolean {
  const cur = deferredUntil()
  if (cur[version]) return false
  try {
    localStorage.setItem(
      DEFER_KEY,
      JSON.stringify({ ...cur, [version]: nowMs + setting('consent_defer_days') * 24 * 3600 * 1000 }),
    )
  } catch {
    // 저장이 안 되면 이번에만
  }
  return true
}
export const canDefer = (version: string) => !deferredUntil()[version]
