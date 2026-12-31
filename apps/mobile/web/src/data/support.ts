import type { ChangeEntry } from './changeLog'
/**
 * 도움·문의(FR-COM-004~008, B4 v0.82 X10~X13a): 자주 묻는 질문 · 운영팀과 1:1 문의 · 오류 신고.
 *
 * - 문의 · 신고는 서버의 내 것만(가족도 못 봄). 사용자끼리 공개 게시판은 없다(3단계, Q-44).
 * - 자주 묻는 질문은 서버에서 받아 폰에 둔다(연결 없어도 봄).
 * - 연결이 없으면 보낼 문의를 폰(localStorage)에 두었다가 다음에 보낸다. 사진은 미리 작게 줄여 둔다.
 * - 오류 신고는 대화 탭의 '오류 접수' 방(C13, 명세 v4.122)에서도 보내고 이어 적는다. 어디서 보내도 같은 접수다.
 * - 원격 스위치 support가 꺼져 있으면(파일럿) 진입점을 숨긴다 — 동의 문구(Q-43) 결정 전까지 가족용 켬 · 파일럿 끔.
 */
import type { ApiRequest, ApiResponse } from '../api/client'
import { bytesOf } from './attach'
import { noteSettings } from './settings'
import { markUpdateRequired } from './update'
import { noteNewNative } from './updateNotice'

export type TicketKind = 'question' | 'bug'
export type TicketStatus = 'received' | 'checking' | 'answered' | 'fixed' | 'resolved'

export interface Ticket {
  id: string
  kind: TicketKind
  category: string
  title: string
  status: TicketStatus
  target_device: 'this' | 'child' | null
  ref_no: string | null
  created_at: string
  updated_at: string
  new_answer: boolean
  /** 고친 기록이 있음(옛 서버는 안 줌) */
  fixed?: boolean
  /** 아직 서버에 못 보냄(연결되면 보낼게요) */
  pending?: boolean
}

export interface Message {
  id: string
  author: 'user' | 'operator'
  body: string
  created_at: string
  /** 아직 서버에 못 보낸 말 */
  pending?: boolean
}

/** 붙인 것 하나(내용은 file()로 따로 받는다) */
export interface FileInfo {
  id: string
  /** 어느 말에 붙였나(옛 사진은 null → 첫 말) */
  message_id: string | null
  name: string | null
  mime: string
  size: number
  /** 보관 기간이 지나 지움 */
  purged: boolean
  /** 아직 보내지 못해 폰에 있는 내용(base64) */
  data?: string
}

export interface DeviceInfo {
  app_ver: string | null
  web_ver: string | null
  model: string | null
  os: string | null
  sent_at: string | null
  /** R-1220-04 진단 기록(최근 약 시각 · 일정 바뀜, 시각 · 칸 · 날짜만) */
  trail?: ChangeEntry[]
}

export interface TicketFix {
  summary: string
  fixed_at: string
  deploy_ver: string | null
}

export interface TicketDetail extends Ticket {
  /** 처리 완료 기록(고친 내용 · 일시 · 판). 옛 서버는 안 줌 */
  fixes?: TicketFix[]
  messages: Message[]
  photos: number
  /** 붙인 것 목록(옛 서버는 안 줌) */
  files?: FileInfo[]
  device_info: DeviceInfo | null
}

export interface Photo {
  mime: string
  /** base64(머리말 없이) */
  data: string
  /** 문서 이름(사진은 없음) */
  name?: string
}

/** 이어 적는 글 */
export interface NewMessage {
  id: string
  body: string
  attachments?: Photo[]
  device_info?: DeviceInfo | null
}

export interface NewTicket {
  id: string
  message_id: string
  kind: TicketKind
  category: string
  title?: string
  body: string
  target_device?: 'this' | 'child' | null
  /** 모임에서 물을 때(CM8q) */
  cm_group_id?: string
  attachments?: Photo[]
  device_info?: DeviceInfo | null
}

export interface Faq {
  id: string
  category: string
  question: string
  answer: string
  order: number
  published?: boolean
  updated_at?: string
}

export interface Support {
  /** 원격 스위치(앱이 켜질 때 받은 값, 못 받으면 마지막 값) */
  enabled(): Promise<boolean>
  faq(): Promise<Faq[]>
  feedback(id: string, helpful: boolean): Promise<void>
  list(): Promise<{ items: Ticket[]; newAnswers: number }>
  get(id: string): Promise<TicketDetail | null>
  /** 보내기. 연결이 없으면 폰에 두고 pending으로 돌려준다 */
  create(t: NewTicket): Promise<Ticket>
  more(id: string, body: string): Promise<TicketDetail | null>
  /** 오류 접수 방(C13): 내 오류 신고 전부, 오래된 것부터. ok=false면 받지 못해 지난번 받은 것 */
  room(): Promise<{ items: TicketDetail[]; ok: boolean }>
  /** 이 접수에 이어 적기(C13r). 연결이 없으면 폰에 둔다 */
  say(ticket: string, m: NewMessage): Promise<void>
  category(id: string, category: string): Promise<void>
  /** 올린 사진 하나. 못 받으면 null */
  file(ticket: string, id: string): Promise<Photo | null>
  resolve(id: string): Promise<void>
  /** 폰에 둔 문의를 보내 본다(화면을 열 때) */
  flush(): Promise<void>
}

// ── 분류(B4 v0.82)

export const FAQ_CATS: { id: string; label: string }[] = [
  { id: 'start', label: '시작하기' },
  { id: 'alarm', label: '약 알림' },
  { id: 'record', label: '기록' },
  { id: 'family', label: '가족 연결' },
  { id: 'child', label: '아이 폰' },
  { id: 'privacy', label: '개인정보' },
]
export const QUESTION_CATS: { id: string; label: string }[] = [
  { id: 'use', label: '쓰는 법' },
  { id: 'alarm', label: '약 알림' },
  { id: 'family', label: '가족 연결' },
  { id: 'child', label: '아이 폰' },
  { id: 'privacy', label: '개인정보' },
  { id: 'other', label: '그 밖' },
]
/** 모임에서 온 물음(CM8q) */
export const CM_CATS = [
  { id: 'cm_hard', label: '모임에 올리기 어려운 이야기' },
  { id: 'cm_wrong', label: '자료가 틀렸어요' },
  { id: 'cm_review', label: '처분을 다시 봐 주세요' },
  { id: 'other', label: '그 밖에' },
] as const
export const BUG_CATS: { id: string; label: string }[] = [
  { id: 'alarm', label: '약 알림' },
  { id: 'record', label: '기록' },
  { id: 'family', label: '가족 연결' },
  { id: 'screen', label: '화면' },
  { id: 'other', label: '그 밖' },
]

export function catLabel(kind: TicketKind | 'faq', id: string): string {
  const list = kind === 'faq' ? FAQ_CATS : kind === 'bug' ? BUG_CATS : [...QUESTION_CATS, ...CM_CATS]
  return list.find((c) => c.id === id)?.label ?? '그 밖'
}

export const STATUS_LABEL: Record<TicketStatus, string> = {
  received: '받음',
  checking: '확인 중',
  answered: '답이 왔어요',
  fixed: '고쳤어요',
  resolved: '해결됐어요',
}

export const MAX_BODY = 1000
export const MAX_PHOTOS = 3

// ── 폰 안 낱말 찾기(X11 · 연결 없어도)

export function searchFaq(items: Faq[], q: string, cat: string | null): Faq[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items
    .filter((f) => f.published !== false)
    .filter((f) => !cat || f.category === cat)
    .filter((f) => words.every((w) => `${f.question} ${f.answer}`.toLowerCase().includes(w)))
    .sort((a, b) => a.order - b.order)
}

/** 이름 · 병명 · 약 이름으로 보이는 낱말이 들어 있나(보내기는 막지 않고 한 줄 안내만) */
export function hasPrivateWord(text: string, words: string[]): boolean {
  const t = text.toLowerCase()
  return words.some((w) => w.trim().length >= 2 && t.includes(w.trim().toLowerCase()))
}

// ── 자동 정보(오류 신고 '함께 보낼 정보'): 앱 · 화면 판, 기종 · OS, 보낸 시각. 건강 기록은 없다

export function deviceFromUa(ua: string): { model: string | null; os: string | null } {
  const m = /Android ([\d.]+);\s*([^;)]+?)(?: Build|\)|;)/.exec(ua)
  if (m) return { os: `Android ${m[1]}`, model: m[2].trim() }
  // 아이폰의 판은 화면이 못 본다(웹뷰가 옛 판으로 적는다). 기종과 판은 앱 머리글로 서버가 안다
  if (/iPhone/.test(ua)) return { os: 'iOS', model: 'iPhone' }
  const a = /Android ([\d.]+)/.exec(ua)
  return { os: a ? `Android ${a[1]}` : null, model: null }
}

// ── 폰에 둔 보낼 줄

const QUEUE = 'dana.supportQueue'
const SWITCH = 'dana.switches'

/** 접수 하나에 이어 적은 글(to = 접수 id) */
type Later = (NewTicket | (NewMessage & { to: string })) & { queued_at?: string }

function readQueue(): Later[] {
  try {
    const raw = localStorage.getItem(QUEUE)
    return raw ? (JSON.parse(raw) as Later[]) : []
  } catch {
    return []
  }
}

/** false = 폰에 둘 자리가 없음(붙인 문서가 큼) */
function writeQueue(q: Later[]): boolean {
  try {
    if (q.length) localStorage.setItem(QUEUE, JSON.stringify(q))
    else localStorage.removeItem(QUEUE)
    return true
  } catch {
    return false
  }
}

/** 연결이 없어 폰에 둔다. 자리가 없으면 보내지 못한 것으로 알린다(적은 글은 화면에 남음) */
function keepLater(x: Later): void {
  const q = [...readQueue().filter((o) => o.id !== x.id), { ...x, queued_at: new Date().toISOString() }]
  if (!writeQueue(q)) throw new Error('폰에 둘 자리가 없음')
}

const waitingTickets = () => readQueue().filter((x): x is NewTicket & { queued_at?: string } => !('to' in x))

function pendingOf(t: NewTicket, at: string): Ticket {
  return {
    id: t.id,
    kind: t.kind,
    category: t.category,
    title: t.title ?? '',
    status: 'received',
    target_device: t.target_device ?? null,
    ref_no: null,
    created_at: at,
    updated_at: at,
    new_answer: false,
    pending: true,
  }
}

const filesOf = (message: string, list: Photo[] = []): FileInfo[] =>
  list.map((f, i) => ({
    id: `${message}-${i}`,
    message_id: message,
    name: f.name ?? null,
    mime: f.mime,
    size: bytesOf(f.data),
    purged: false,
    data: f.data,
  }))

function pendingDetail(t: NewTicket & { queued_at?: string }): TicketDetail {
  const at = t.queued_at ?? new Date().toISOString()
  return {
    ...pendingOf(t, at),
    messages: [{ id: t.message_id, author: 'user', body: t.body, created_at: at, pending: true }],
    photos: t.attachments?.length ?? 0,
    files: filesOf(t.message_id, t.attachments),
    device_info: t.device_info ?? null,
  }
}

/** 받은 접수에 아직 못 보낸 접수와 이어 적은 글을 더한다 */
function withWaiting(items: TicketDetail[]): TicketDetail[] {
  const out = [
    ...items,
    ...waitingTickets()
      .filter((t) => t.kind === 'bug' && !items.some((x) => x.id === t.id))
      .map(pendingDetail),
  ]
  for (const m of readQueue()) {
    if (!('to' in m)) continue
    const i = out.findIndex((x) => x.id === m.to)
    if (i < 0 || out[i].messages.some((x) => x.id === m.id)) continue
    const at = m.queued_at ?? new Date().toISOString()
    out[i] = {
      ...out[i],
      messages: [...out[i].messages, { id: m.id, author: 'user', body: m.body, created_at: at, pending: true }],
      files: [...(out[i].files ?? []), ...filesOf(m.id, m.attachments)],
    }
  }
  return out
}

/** 붙인 것이 있으면 올리는 동안 끊지 않게 넉넉히 기다린다 */
const UPLOAD_MS = 110_000
const waitFor = (list?: Photo[]) => (list?.length ? { timeoutMs: UPLOAD_MS } : {})

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

/** 앱 안: 서버 */
export function serverSupport(call: Call): Support {
  const send = (t: NewTicket) =>
    call<Ticket>({ method: 'POST', path: '/v1/support/tickets', body: t, ...waitFor(t.attachments) })
  const sendMore = (id: string, m: NewMessage) =>
    call<TicketDetail>({
      method: 'POST',
      path: `/v1/support/tickets/${id}/messages`,
      body: m,
      ...waitFor(m.attachments),
    })
  /** 지난번 받은 방(연결이 끊긴 동안 보여 줄 것, 메모리에만) */
  let seen: TicketDetail[] = []
  let flushing: Promise<void> | null = null
  const self: Support = {
    async enabled() {
      const r = await call<{
        switches?: Record<string, boolean>
        update_native?: boolean
        new_native?: unknown
        settings?: unknown
      }>({
        method: 'GET',
        path: '/v1/app/version',
      }).catch(() => null)
      // P-6 설정 키: 켤 때 받은 값을 저장해 둔다(없으면 마지막 값 · 기본값 그대로)
      if (r?.status === 200) noteSettings(r.data?.settings)
      if (r?.status === 200) noteNewNative(r.data?.new_native)
      // FR-PLT-005: 이 앱 판이 최소 판보다 낮으면 X14a
      if (r?.status === 200 && r.data?.update_native) markUpdateRequired()
      if (r?.status === 200 && r.data?.switches) {
        try {
          localStorage.setItem(SWITCH, JSON.stringify(r.data.switches))
        } catch {
          /* 없음 */
        }
        return r.data.switches.support !== false
      }
      try {
        const saved = JSON.parse(localStorage.getItem(SWITCH) ?? '{}') as Record<string, boolean>
        // 받은 적이 없으면 숨김(꺼진 서버에 문의가 쌓이지 않게)
        return saved.support === true
      } catch {
        return false
      }
    },
    async faq() {
      let saved: { at: string | null; items: Faq[] } = { at: null, items: [] }
      try {
        saved = JSON.parse(localStorage.getItem('dana.faq') ?? 'null') ?? saved
      } catch {
        /* 처음 */
      }
      const q = saved.at ? `?since=${encodeURIComponent(saved.at)}` : ''
      const r = await call<{ items: Faq[]; server_time: string }>({ method: 'GET', path: `/v1/faq${q}` }).catch(
        () => null,
      )
      if (r?.status === 200 && r.data) {
        const byId = new Map(saved.items.map((f) => [f.id, f]))
        for (const f of r.data.items) {
          if (f.published === false) byId.delete(f.id)
          else byId.set(f.id, f)
        }
        saved = { at: r.data.server_time, items: [...byId.values()] }
        try {
          localStorage.setItem('dana.faq', JSON.stringify(saved))
        } catch {
          /* 다음에 다시 받음 */
        }
      }
      return saved.items
    },
    async feedback(id, helpful) {
      await call({ method: 'POST', path: `/v1/faq/${encodeURIComponent(id)}/feedback`, body: { helpful } }).catch(
        () => null,
      )
    },
    async list() {
      await self.flush()
      const r = await call<{ items: Ticket[]; new_answers: number }>({ method: 'GET', path: '/v1/support/tickets' })
        .then((x) => x)
        .catch(() => null)
      const pend = waitingTickets().map((t) => pendingOf(t, t.queued_at ?? new Date().toISOString()))
      if (r?.status === 200 && r.data) return { items: [...pend, ...r.data.items], newAnswers: r.data.new_answers }
      return { items: pend, newAnswers: 0 }
    },
    async get(id) {
      const r = await call<TicketDetail>({ method: 'GET', path: `/v1/support/tickets/${id}` }).catch(() => null)
      if (r?.status === 200 && r.data) return r.data
      const q = waitingTickets().find((t) => t.id === id)
      return q ? pendingDetail(q) : null
    },
    async create(t) {
      const r = await send(t).catch(() => null)
      if (r?.status === 201 && r.data) return r.data
      if (r && r.status < 500) throw new Error(`보내지 못함 ${r.status}`)
      // 연결 없음 · 서버 오류: 폰에 두었다가 보냄
      keepLater(t)
      return pendingOf(t, new Date().toISOString())
    },
    async more(id, body) {
      const r = await sendMore(id, { id: crypto.randomUUID(), body }).catch(() => null)
      return r?.status === 201 && r.data ? r.data : null
    },
    async room() {
      await self.flush()
      const r = await call<{ items: TicketDetail[] }>({ method: 'GET', path: '/v1/support/room' }).catch(() => null)
      const ok = r?.status === 200 && r.data !== null
      if (ok) seen = r.data!.items
      return { items: withWaiting(seen), ok }
    },
    async say(ticket, m) {
      // 앞에 못 보낸 것이 있으면 차례가 바뀌지 않게 뒤에 세운다
      const r = readQueue().length ? null : await sendMore(ticket, m).catch(() => null)
      if (r?.status === 201) return
      if (r && r.status < 500) throw new Error(`보내지 못함 ${r.status}`)
      keepLater({ ...m, to: ticket })
    },
    async category(id, category) {
      const r = await call({ method: 'POST', path: `/v1/support/tickets/${id}/category`, body: { category } })
      if (r.status !== 200) throw new Error(`바꾸지 못함 ${r.status}`)
    },
    async file(ticket, id) {
      const r = await call<Photo>({ method: 'GET', path: `/v1/support/tickets/${ticket}/files/${id}` }).catch(
        () => null,
      )
      return r?.status === 200 ? r.data : null
    },
    async resolve(id) {
      await call({ method: 'POST', path: `/v1/support/tickets/${id}/resolve`, body: {} })
    },
    async flush() {
      flushing ??= (async () => {
        for (const x of readQueue()) {
          let r: ApiResponse<unknown> | null
          if ('to' in x) {
            r = await sendMore(x.to, x).catch(() => null)
          } else {
            r = await send(x).catch(() => null)
          }
          // 적은 차례대로 보내려고, 연결이 없으면 여기서 멈춘다
          if (!r || r.status >= 500) break
          // 4xx(분류 · 사진 문제)는 다시 보내도 안 되므로 버린다. 그새 새로 둔 것은 남긴다
          writeQueue(readQueue().filter((o) => o.id !== x.id))
        }
      })().finally(() => (flushing = null))
      return flushing
    },
  }
  return self
}

/** 브라우저(개발 · 화면 시험): 메모리. 자주 묻는 질문은 B4 v0.82 예시 몇 개 */
export function memorySupport(opts: { enabled?: boolean } = {}): Support & {
  answer(id: string, body: string): void
  /** 고친 기록을 남기고 닫는다(서버의 배포 뒤 처리) */
  fix(id: string, summary: string, at?: string): void
} {
  const tickets: TicketDetail[] = []
  const counts: Record<string, number> = {}
  const faqItems: Faq[] = [
    {
      id: 'alarm-silent',
      category: 'alarm',
      question: '약 알림이 안 울려요',
      answer:
        '폰이 배터리를 아끼느라 다나를 멈추면 알림이 늦거나 안 와요.\n1. 더보기 › 알림 › 배터리 제한 풀기\n2. 같은 화면 › 정확한 시간 켜기\n3. 방해 금지 모드에서 다나를 예외로',
      order: 1,
    },
    {
      id: 'child-link',
      category: 'child',
      question: '아이 폰은 어떻게 잇나요?',
      answer:
        "더보기 › 가족 · 연결 관리 › 가족 초대에서 6자리 코드를 만들고, 아이 폰에서 '초대를 받았어요'를 골라 그 코드를 넣어요.",
      order: 1,
    },
    {
      id: 'proxy-view',
      category: 'record',
      question: '대신 적은 기록은 가족에게 어떻게 보이나요?',
      answer: "기록 줄에 '엄마가 대신'처럼 누가 적었는지 함께 보여요.",
      order: 1,
    },
    {
      id: 'show-doctor',
      category: 'record',
      question: '기록을 의사에게 보여 주려면?',
      answer: '더보기 › 진료 관리 › 보여 줄 한 장을 열어 진료 때 보여 주세요.',
      order: 2,
    },
    {
      id: 'new-phone',
      category: 'start',
      question: '폰을 바꾸면 기록은 어떻게 되나요?',
      answer: '더보기 › 프로필 › 폰 바꾸기 · 동기화 › 새 폰으로 옮기기에서 링크나 QR로 옮겨요.',
      order: 1,
    },
    {
      id: 'no-med-name',
      category: 'privacy',
      question: '알림에 약 이름이 안 나오는 이유',
      answer: '잠금 화면에서 다른 사람이 볼 수 있어서, 알림에는 약 이름 · 아픈 곳을 넣지 않아요.',
      order: 1,
    },
  ]
  const summary = (t: TicketDetail): Ticket => ({
    id: t.id,
    kind: t.kind,
    category: t.category,
    title: t.title,
    status: t.status,
    target_device: t.target_device,
    ref_no: t.ref_no,
    created_at: t.created_at,
    updated_at: t.updated_at,
    new_answer: t.new_answer,
    fixed: Boolean(t.fixes?.length),
  })
  const push = (t: TicketDetail, m: NewMessage) => {
    const now = new Date().toISOString()
    t.messages = [...t.messages, { id: m.id, author: 'user', body: m.body, created_at: now }]
    t.files = [...(t.files ?? []), ...filesOf(m.id, m.attachments)]
    t.status = 'received'
    t.updated_at = now
  }
  return {
    enabled: async () => opts.enabled ?? true,
    faq: async () => faqItems,
    feedback: async () => undefined,
    list: async () => {
      const items = [...tickets].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(summary)
      return { items, newAnswers: items.filter((t) => t.new_answer).length }
    },
    get: async (id) => {
      const t = tickets.find((x) => x.id === id)
      if (!t) return null
      t.new_answer = false
      return { ...t, messages: [...t.messages] }
    },
    create: async (n) => {
      const now = new Date().toISOString()
      const d = new Date()
      const head = `${n.kind === 'bug' ? 'R' : 'Q'}-${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-`
      counts[head] = (counts[head] ?? 0) + 1
      const t: TicketDetail = {
        id: n.id,
        kind: n.kind,
        category: n.category,
        title: n.title ?? '',
        status: 'received',
        target_device: n.kind === 'bug' ? (n.target_device ?? null) : null,
        ref_no: `${head}${String(counts[head]).padStart(2, '0')}`,
        created_at: now,
        updated_at: now,
        new_answer: false,
        messages: [{ id: n.message_id, author: 'user', body: n.body, created_at: now }],
        photos: n.attachments?.length ?? 0,
        files: filesOf(n.message_id, n.attachments),
        device_info: n.kind === 'bug' ? (n.device_info ?? null) : null,
      }
      tickets.push(t)
      return summary(t)
    },
    more: async (id, body) => {
      const t = tickets.find((x) => x.id === id)
      if (!t) return null
      push(t, { id: crypto.randomUUID(), body })
      return { ...t }
    },
    room: async () => {
      const items = tickets.filter((t) => t.kind === 'bug').map((t) => ({ ...t }))
      for (const t of tickets) if (t.kind === 'bug') t.new_answer = false
      return { items, ok: true }
    },
    say: async (id, m) => {
      const t = tickets.find((x) => x.id === id)
      if (t) push(t, m)
    },
    category: async (id, category) => {
      const t = tickets.find((x) => x.id === id)
      if (t) t.category = category
    },
    file: async (id, file) => {
      const f = tickets.find((x) => x.id === id)?.files?.find((x) => x.id === file)
      return f?.data ? { mime: f.mime, data: f.data } : null
    },
    resolve: async (id) => {
      const t = tickets.find((x) => x.id === id)
      if (t) {
        t.status = 'resolved'
        t.new_answer = false
      }
    },
    flush: async () => undefined,
    answer(id, body) {
      const t = tickets.find((x) => x.id === id)
      if (!t) return
      const now = new Date().toISOString()
      t.messages.push({ id: crypto.randomUUID(), author: 'operator', body, created_at: now })
      t.status = 'answered'
      t.new_answer = true
      t.updated_at = now
    },
    fix(id, summary, at = new Date().toISOString()) {
      const t = tickets.find((x) => x.id === id)
      if (!t) return
      t.fixes = [...(t.fixes ?? []), { summary, fixed_at: at, deploy_ver: null }]
      t.status = 'fixed'
      t.new_answer = true
      t.updated_at = at
    },
  }
}

// ── 앱이 쓰는 하나(App.tsx가 앱 안이면 서버로 바꾼다)

let current: Support = memorySupport()

export function setSupport(s: Support): void {
  current = s
}

export function getSupport(): Support {
  return current
}
