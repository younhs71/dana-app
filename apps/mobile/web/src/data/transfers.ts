import type { ApiRequest, ApiResponse } from '../api/client'
import { failOf, NeedNetwork } from './people'
import { fillText } from './settings'
import { todayIso } from '../app/time'
import { appFeatures } from './localPrefs'

/**
 * 새 폰으로 옮기기(B2 · X7t 이전 폰, O03a 새 폰 — 아키텍처 v4.1 3.2 · /v1/transfers).
 * QR 내용과 6자리 번호는 화면 메모리에만 둔다. 기본 1시간 · 한 번, 번호 5번 틀리면 10분 잠금.
 */
export interface TransferTicket {
  transfer_id: string
  qr: string
  code: string
  expires_at: string
}

/** 폰에 있는 개수(내용 없음). 새 폰이 받은 것과 견준다 */
export type MoveCounts = { meds: number; doses: number; symptoms: number; visits: number; family: number }

/** 받음. moving: 두 단계 — [옮기기 마치기]를 누를 때까지 이전 폰이 그대로다 */
export type Taken = { person_id: string; role: string; moving?: boolean }

/** 이전 폰에 묻는 것(O00q): 번호를 만든 가족 · 새 폰 이름 · 때 */
export type MoveAsk = { id: string; by: string; phone: string | null; at: string | null }

export type MoveState = 'open' | 'waiting' | 'allowed' | 'refused' | 'expired' | 'received' | 'done'

/** 폰에서 읽은 알람 상태. next: 다음 약 알림이 걸렸는지(걸 약이 없으면 null) */
export type AlarmReport = { notify: boolean; exact: boolean; next: boolean | null }

/** 두 단계 옮기기(WDR-2, 명세 v4.106 · v4.116 · /v1/moves) */
export interface Moves {
  /** O03w 새 폰: 이전 폰이 답했나 · 그만두기 · 허락 뒤 받기 */
  wait(id: string): Promise<MoveState>
  quit(id: string): Promise<void>
  take(id: string): Promise<Taken>
  /** O00q 이전 폰: 답할 것 · 답 */
  ask(): Promise<MoveAsk | null>
  answer(id: string, allow: boolean): Promise<void>
  /** X3w · X3x 번호를 만든 가족 */
  help(id: string): Promise<{ state: MoveState; can_force: boolean }>
  force(id: string): Promise<void>
  /** O03v 받은 개수 견주기 · 알람 상태 · 마치기 */
  check(input: MoveCounts & { since: string; person_id: string }): Promise<{ same: boolean; from_old: boolean }>
  alarm(input: AlarmReport): Promise<void>
  finish(): Promise<void>
}

export interface Transfers {
  moves: Moves
  /** X7t 새 번호 받기(앞 번호는 바로 못 씀). counts: 이 폰의 개수 */
  create(counts?: MoveCounts): Promise<TransferTicket>
  /** X3 '새 폰 연결해 주기'(정의 v4.2 M2): 이어진 가족의 새 폰이 넣을 번호(10분 · 한 번) */
  forFamily(personId: string): Promise<TransferTicket>
  /** O03a 옮겨오기: QR 내용 또는 번호. ask: 가족이 만든 번호라 이전 폰의 허락을 기다려야 함(O03w) */
  claim(input: { qr?: string; code?: string }): Promise<Taken | { ask: string }>
}

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

/** 명세 v4.21 O03a 오류 문구(틀림 · 지남 · 이미 씀은 한 문구 — 어느 쪽인지 알려 주지 않음) */
export const TRANSFER_ERRORS: Record<string, string> = {
  DEV0004: '번호가 맞지 않거나 시간이 지났어요',
  DEV0005: '너무 많이 틀렸어요. {code_minutes}분 뒤에 다시 해 주세요',
  FAM0002: '이 폰은 이미 쓰고 있어요. 더보기 › 프로필 › 앱/프로필 초기화를 한 뒤 옮겨 주세요',
  DEV0006: '이 가족은 연결된 폰이 없어요. 가족 초대의 폰 연결를 써 주세요',
  FAM0018: '아이 폰은 안드로이드에서 쓸 수 있어요',
}
const MOVE_FAIL = '옮겨 오지 못했어요. 다시 눌러 주세요'
/** 이전 폰이 '아니요'를 눌렀을 때(명세 v4.116 O03a) */
export const MOVE_REFUSED = '이전 폰에서 옮기지 않기로 했어요'

/** 카메라 허락을 거절했을 때(명세 v4.21 O03a) */
export const CAMERA_DENIED = '6자리 번호로 옮길 수 있어요'

/** 잠금(DEV0005)인지 — 잠금 중에는 [옮겨오기]를 끈다 */
export function isLocked(e: unknown): boolean {
  return e instanceof TransferError && e.code === 'DEV0005'
}

export class TransferError extends Error {
  constructor(
    message: string,
    readonly code = '',
  ) {
    super(fillText(message))
  }
}

/** 두 단계를 아는 앱인가. 모르는 앱은 전처럼 한 번에 옮긴다(마칠 때까지 알람을 멈추지 못하므로) */
export const twoStep = async () => Boolean((await appFeatures())?.twoStep)

function serverMoves(call: Call): Moves {
  /** 못 닿음 · 서버 오류는 NeedNetwork · ServerError, 거절은 TransferError */
  async function send<T>(method: ApiRequest['method'], path: string, body?: unknown): Promise<T> {
    const r = await call<T & { code?: string }>({ method, path: `/v1/moves${path}`, body }).catch(() => null)
    if (!r || r.status >= 500) throw failOf(r)
    if (r.status >= 300) throw new TransferError(MOVE_FAIL, r.data?.code ?? String(r.status))
    return r.data as T
  }
  return {
    wait: async (id) => (await send<{ state: MoveState }>('GET', `/wait/${id}`)).state,
    quit: (id) => send('DELETE', `/wait/${id}`),
    take: async (id) => send('POST', `/take/${id}`, { two_step: await twoStep() }),
    ask: async () => (await send<{ ask: MoveAsk | null }>('GET', '/ask')).ask,
    answer: (id, allow) => send('POST', `/ask/${id}`, { allow }),
    help: (id) => send('GET', `/help/${id}`),
    force: (id) => send('POST', `/help/${id}/force`),
    check: (input) => send('POST', '/check', input),
    async alarm(input) {
      const r = await call({ method: 'POST', path: '/v1/devices/alarm', body: input }).catch(() => null)
      if (!r || r.status >= 300) throw failOf(r)
    },
    finish: () => send('POST', '/finish'),
  }
}

export function serverTransfers(call: Call): Transfers {
  return {
    moves: serverMoves(call),
    async create(counts) {
      const body = counts ? { counts } : {}
      const r = await call<TransferTicket>({ method: 'POST', path: '/v1/transfers', body }).catch(() => null)
      if (!r || r.status !== 201 || !r.data) throw failOf(r)
      return r.data
    },
    async forFamily(personId) {
      const r = await call<TransferTicket & { code?: string }>({
        method: 'POST',
        path: '/v1/transfers/family',
        body: { person_id: personId },
      }).catch(() => null)
      if (r && r.status === 409 && r.data?.code === 'DEV0006')
        throw new TransferError(TRANSFER_ERRORS.DEV0006, 'DEV0006')
      if (!r || r.status !== 201 || !r.data) throw failOf(r)
      return r.data
    },
    async claim(input) {
      const r = await call<Taken & { ask?: string; code?: string }>({
        method: 'POST',
        path: '/v1/transfers/claim',
        body: { ...input, two_step: await twoStep(), can_wait: true },
      }).catch(() => null)
      if (!r || r.status >= 500) throw failOf(r)
      if (r.status === 200 && r.data?.ask) return { ask: r.data.ask }
      if (r.status !== 200 || !r.data?.person_id)
        throw new TransferError(TRANSFER_ERRORS[r.data?.code ?? ''] ?? MOVE_FAIL, r.data?.code ?? '')
      return r.data
    },
  }
}

const noServer = () => Promise.reject(new NeedNetwork('서버 없음'))

export const offlineMoves: Moves = {
  wait: noServer,
  quit: noServer,
  take: noServer,
  ask: async () => null,
  answer: noServer,
  help: noServer,
  force: noServer,
  check: noServer,
  alarm: noServer,
  finish: noServer,
}

/** 브라우저(서버 없음) */
export const offlineTransfers: Transfers = {
  moves: offlineMoves,
  create: noServer,
  forFamily: noServer,
  claim: noServer,
}

/**
 * 화면 캡처 · 시험용(?demo): 고정 번호(서버에 아무것도 만들지 않음).
 * ?move=wait 이전 폰의 답을 기다림(O03w · X3w) · ask 이전 폰이 물음을 받음(O00q) · same 받은 개수가 같음(O03v)
 */
export const demoTransfers = (move: string | null = null): Transfers => ({
  moves: {
    ...offlineMoves,
    wait: async () => 'waiting',
    help: async () => ({ state: move === 'wait' ? 'waiting' : 'open', can_force: move === 'wait' }),
    ask: async () =>
      move === 'ask'
        ? { id: 'demo', by: '엄마', phone: '갤럭시 S26 Ultra', at: new Date(`${todayIso()}T08:41:00`).toISOString() }
        : null,
    check: async () => ({ same: true, from_old: true }),
  },
  create: async () => ({
    transfer_id: 'demo',
    qr: 'dana-transfer:demo',
    code: '731204',
    expires_at: '2026-12-08T00:30:00Z',
  }),
  forFamily: async () => ({
    transfer_id: 'demo-family',
    qr: 'dana-transfer:demo-family',
    code: '508317',
    expires_at: '2026-12-08T00:10:00Z',
  }),
  claim: () =>
    move === 'wait'
      ? Promise.resolve({ ask: 'demo' })
      : Promise.reject(new TransferError(TRANSFER_ERRORS.DEV0004, 'DEV0004')),
})

/**
 * 명세 v4.21 O03a: 옮긴 뒤 기록 받기에 실패하면 도착 화면(C7 · G5) 위 '기록을 받아 오는 중이에요' 줄 + 자동 다시 받기.
 * 표시는 이 폰에만(폰 저장소) 둔다.
 */
const MOVE_PENDING = 'dana.movePending'
export function markMovePending(on: boolean) {
  try {
    if (on) localStorage.setItem(MOVE_PENDING, '1')
    else localStorage.removeItem(MOVE_PENDING)
  } catch {
    /* 저장소를 못 쓰면 줄만 안 보인다 */
  }
}
export function movePending(): boolean {
  try {
    return localStorage.getItem(MOVE_PENDING) === '1'
  } catch {
    return false
  }
}
