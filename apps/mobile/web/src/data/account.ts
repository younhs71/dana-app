import type { ApiRequest, ApiResponse } from '../api/client'
import { DanaCore, type AccountReason } from '../bridge/core'
import { getFor, setFor } from '../app/personKeys'
import { appFeatures } from './localPrefs'
import { failOf, NeedNetwork } from './people'

/**
 * Google 계정(묶음 IDN-3 · 설계 v4.1 5장, /v1/identity). 가입(연결) · 쓰던 기록 불러오기 · 연결 끊기.
 * ID 토큰은 화면 메모리에만 두고 본문으로만 보낸다 — 폰 저장소 · 주소 · 로그에 남기지 않는다.
 */
export interface AccountStatus {
  linked: boolean
  /** 가린 주소(mi***@gmail.com) */
  email_hint?: string | null
  linked_at?: string | null
}

/** 서버 판단(전체 흐름 '한 가지 규칙'): 쓰던 기록 있음 / 이 주소로 온 초대 있음(IDN-4부터) / 없음 */
export type Found =
  | {
      found: 'record'
      ticket: string
      person_id: string
      name: string
      as: 'patient' | 'guardian'
      last_saved_at: string | null
      old_phone: { last_seen_at: string | null } | null
      email_hint?: string | null
    }
  | { found: 'invite' | 'none'; email_hint?: string | null }

export type FoundRecord = Extract<Found, { found: 'record' }>

export type SignIn = { token: string; reason: null } | { token: null; reason: AccountReason }

export interface Account {
  /** 이 폰에서 Google 계정을 쓸 수 있나(클라이언트 ID가 든 APK) */
  available(): Promise<boolean>
  /** 계정 고르는 창 */
  signIn(): Promise<SignIn>
  /** 전에 허락한 계정이 있으면 묻지 않고(없으면 null) */
  silent(): Promise<string | null>
  /** 폰의 자동 선택 지우기(연결 끊기 · 다른 계정 고르기) */
  forget(): Promise<void>
  status(): Promise<AccountStatus>
  link(token: string): Promise<AccountStatus>
  unlink(): Promise<void>
  /** switchTo: 이미 사람이 있는 폰에서 '예전 기록으로 가기'(AC2) */
  preview(token: string, switchTo?: boolean): Promise<Found>
  restore(ticket: string): Promise<{ person_id: string; role: string }>
}

/**
 * 이 폰의 사람이 가입했는지 마지막으로 안 것(D-1226-02). 앱을 막 켜 첫 받기가 도는 동안은 서버 답이 1분 넘게 늦을 수 있어
 * 그동안 이것으로 보여 준다. 주소는 두지 않는다. 사람이 바뀌면(다른 id) 쓰지 않는다.
 */
const KNOWN = 'dana.account'
export function knownAccount(me: string | null): AccountStatus | null {
  const v = getFor(KNOWN, me)
  return v ? { linked: v === '1' } : null
}
export const noteAccount = (me: string, linked: boolean) => setFor(KNOWN, me, linked ? '1' : '0')

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

export const ACCOUNT_ERRORS: Record<string, string> = {
  IDN0001: 'Google 확인이 안 됐어요. 다시 눌러 주세요',
  IDN0002: '이 Google 계정에 다른 다나 기록이 있어요',
  IDN0003: '이 기록은 다른 Google 계정으로 가입돼 있어요',
  IDN0004: '확인 시간이 지났어요. 다시 눌러 주세요',
  IDN0005: '아직 Google 가입을 준비하고 있어요',
  IDN0006: '가족 연결 중에는 끊을 수 없어요',
  IDN0007: '아이 폰은 가입하지 않아도 돼요',
}
/** 계정 창에서 돌아온 까닭 → 안내 한 줄(닫음 cancel은 오류가 아니라 안내 없음, 흐름 X8) */
export const SIGN_IN_MESSAGE: Record<AccountReason, string> = {
  cancel: '',
  none: '폰 설정에서 Google 계정을 추가해 주세요',
  error: ACCOUNT_ERRORS.IDN0001,
  not_ready: ACCOUNT_ERRORS.IDN0005,
}

export class AccountError extends Error {
  constructor(
    readonly code: string,
    /** IDN0002: 같은 역할이라 '예전 기록으로 가기'가 됨 */
    readonly canReturn = false,
  ) {
    super(ACCOUNT_ERRORS[code] ?? '하지 못했어요. 다시 눌러 주세요')
  }
}

/** ID 토큰 안의 주소(OGW '내 Google 주소' 표시용, 저장하지 않음). 읽을 수 없으면 빈 글 */
export function emailOf(token: string): string {
  try {
    const body = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const email = (JSON.parse(atob(body)) as { email?: unknown }).email
    return typeof email === 'string' ? email : ''
  } catch {
    return ''
  }
}

/** 서버가 아직 Google 가입을 안 켬(IDN0005) — 가입을 건너뛰고 예전 길로 */
export const isOff = (e: unknown) => e instanceof AccountError && e.code === 'IDN0005'

export function serverAccount(call: Call): Account {
  async function send<T>(method: ApiRequest['method'], path: string, body?: unknown): Promise<T> {
    const r = await call<T & { code?: string; can_return?: boolean }>({ method, path, body }).catch(() => null)
    const code = r?.data?.code ?? ''
    if (r && r.status !== 200 && code.startsWith('IDN')) throw new AccountError(code, Boolean(r.data?.can_return))
    if (!r || r.status !== 200 || !r.data) throw failOf(r)
    return r.data
  }
  return {
    available: async () => Boolean((await appFeatures())?.account),
    async signIn() {
      const r = await DanaCore.accountSignIn().catch(() => ({ idToken: null, reason: 'error' as const }))
      return r.idToken ? { token: r.idToken, reason: null } : { token: null, reason: r.reason ?? 'error' }
    },
    silent: async () => (await DanaCore.accountSilent().catch(() => null))?.idToken ?? null,
    forget: () => DanaCore.accountSignOut().catch(() => undefined),
    status: () => send('GET', '/v1/identity'),
    link: (id_token) => send('POST', '/v1/identity/google', { id_token }),
    unlink: () => send<AccountStatus>('DELETE', '/v1/identity/google').then(() => undefined),
    preview: (id_token, switchTo) =>
      send('POST', '/v1/identity/restore/preview', { id_token, ...(switchTo ? { switch: true } : {}) }),
    restore: (ticket) => send('POST', '/v1/identity/restore', { ticket }),
  }
}

const noServer = () => Promise.reject(new NeedNetwork('서버 없음'))

/** 브라우저(서버 없음): Google 창이 없는 폰과 같다 */
export const offlineAccount: Account = {
  available: async () => false,
  signIn: async () => ({ token: null, reason: 'not_ready' }),
  silent: async () => null,
  forget: async () => undefined,
  status: async () => ({ linked: false }),
  link: noServer,
  unlink: noServer,
  preview: noServer,
  restore: noServer,
}

/**
 * 화면 캡처 · 시험용(?demo): 서버에 아무것도 만들지 않는 고정 답.
 * ?account=record 쓰던 기록 있음(O03r) · taken 다른 기록에 묶인 계정(AC2) · off 가입 전(X7p 계정 줄 → AC1)
 */
export function demoAccount(kind: string | null): Account {
  const DAY = 24 * 60 * 60 * 1000
  const status: AccountStatus = {
    linked: kind !== 'off' && kind !== 'taken',
    email_hint: 'mi***@gmail.com',
    linked_at: '2026-12-25T03:00:00Z',
  }
  return {
    ...offlineAccount,
    available: async () => true,
    signIn: async () => ({ token: 'demo', reason: null }),
    status: async () => status,
    link: async () => {
      if (kind === 'taken') throw new AccountError('IDN0002', true)
      return { ...status, linked: true }
    },
    unlink: async () => undefined,
    preview: async () =>
      kind === 'record'
        ? {
            found: 'record',
            ticket: 'demo',
            person_id: 'demo',
            name: '하늘이',
            as: 'patient',
            last_saved_at: new Date(Date.now() - 2 * DAY).toISOString(),
            old_phone: { last_seen_at: new Date(Date.now() - DAY).toISOString() },
          }
        : { found: 'none', email_hint: 'mi***@gmail.com' },
  }
}
