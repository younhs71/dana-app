import type { ApiRequest, ApiResponse } from '../api/client'
import { DanaCore, type AccountReason } from '../bridge/core'
import { getFor, setFor } from '../app/personKeys'
import { appFeatures } from './localPrefs'
import { failOf, NeedNetwork } from './people'
import { twoStep, type Taken } from './transfers'

/**
 * 회원 계정(Google · 카카오 · 아이폰의 Apple, 설계 v4.1 5장 · 9.5절, /v1/identity). 가입(연결) · 쓰던 기록 불러오기 · 연결 끊기.
 * 한 사람은 하나로만 가입한다. 카카오와 Apple에서 받는 것은 고유 번호뿐이라 주소가 없다.
 * ID 토큰은 화면 메모리에만 두고 본문으로만 보낸다 — 폰 저장소 · 주소 · 로그에 남기지 않는다.
 */
export type Provider = 'google' | 'kakao' | 'apple'
export const PROVIDER_WORD: Record<Provider, string> = { kakao: '카카오', google: 'Google', apple: 'Apple' }

export interface AccountStatus {
  linked: boolean
  /** 없으면 google(카카오를 모르는 서버) */
  provider?: Provider | null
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
      /** name: 폰 기종('Galaxy S22'). 서버가 모르면 없음(D-1226-26) */
      old_phone: { name?: string | null; last_seen_at: string | null } | null
      /** 마지막으로 쓴 폰(이미 풀렸어도). 아래 칸들은 WDR-1 서버부터 */
      last_phone?: { name?: string | null; last_seen_at: string | null } | null
      med_count?: number
      family_count?: number
      /** 쓰던 폰에서 앱을 다시 깐 것으로 보임 → 불러오기에서는 묻지 않는다 */
      same_phone?: boolean
      /** 이어 쓰기 전에 카카오 비밀번호를 다시 확인해야 함(그 창을 열 수 있는 앱에만 true) */
      reauth?: boolean
      email_hint?: string | null
      /** 확인에 쓴 계정(화면이 붙임) */
      provider?: Provider
    }
  | { found: 'invite' | 'none'; email_hint?: string | null }

export type FoundRecord = Extract<Found, { found: 'record' }>

export type SignIn = { token: string; reason: null } | { token: null; reason: AccountReason }

export interface Account {
  /** 이 폰에서 가입할 수 있나(Google 클라이언트 ID 또는 카카오 앱 키가 든 APK) */
  available(): Promise<boolean>
  /** 카카오 로그인을 쓸 수 있나(앱 키가 든 APK). 아니면 화면은 카카오를 보이지 않는다 */
  kakao(): Promise<boolean>
  /** Apple 로그인을 쓸 수 있나(애플 등록 뒤의 아이폰 앱) */
  apple(): Promise<boolean>
  /** Google 로그인을 못 쓴다고 앱이 알려 줄 때만 거짓(클라이언트 ID가 없는 아이폰 앱, D-0102-04) */
  google(): Promise<boolean>
  /** Google 계정 고르는 창 · 카카오톡(없으면 카카오계정 화면) */
  signIn(provider?: Provider): Promise<SignIn>
  /** Google만: 전에 허락한 계정이 있으면 묻지 않고(없으면 null) */
  silent(): Promise<string | null>
  /** 폰의 Google 자동 선택 지우기(연결 끊기 · 다른 계정 고르기) */
  forget(): Promise<void>
  status(): Promise<AccountStatus>
  /** 토큰을 준 쪽(providerOf)으로 잇는다 */
  link(token: string): Promise<AccountStatus>
  /** 카카오면 카카오 쪽 연결도 함께 끊는다 */
  unlink(provider?: Provider): Promise<void>
  /** 초기화 바로 앞: Apple로 가입했으면 Apple 쪽 연결을 끊는다(지운 뒤에는 서버에 부탁할 수 없다). 못 끊어도 그대로 간다 */
  leave(provider?: Provider | null): Promise<void>
  /** switchTo: 이미 사람이 있는 폰에서 '예전 기록으로 가기'(AC2) */
  preview(token: string, switchTo?: boolean): Promise<Found>
  /** 카카오계정 창에서 비밀번호를 다시 확인한다(reauth일 때만) */
  reauth(): Promise<SignIn>
  /** token: 다시 확인한 토큰(reauth) */
  restore(ticket: string, token?: string): Promise<Taken>
}

/**
 * 이 폰의 사람이 가입했는지 마지막으로 안 것(D-1226-02). 앱을 막 켜 첫 받기가 도는 동안은 서버 답이 1분 넘게 늦을 수 있어
 * 그동안 이것으로 보여 준다. 주소는 두지 않는다. 사람이 바뀌면(다른 id) 쓰지 않는다.
 */
const KNOWN = 'dana.account'
export function knownAccount(me: string | null): AccountStatus | null {
  const v = getFor(KNOWN, me)
  if (!v) return null
  return v === 'kakao' || v === 'apple' ? { linked: true, provider: v } : { linked: v === '1' }
}
export const noteAccount = (me: string, linked: boolean, provider?: Provider | null) =>
  setFor(KNOWN, me, !linked ? '0' : provider === 'kakao' || provider === 'apple' ? provider : '1')

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

export const ACCOUNT_ERRORS: Record<string, string> = {
  IDN0001: '계정 확인이 안 됐어요. 다시 눌러 주세요',
  IDN0002: '이 계정에 다른 다나 기록이 있어요',
  IDN0003: '이미 가입돼 있어요',
  IDN0004: '확인 시간이 지났어요. 다시 눌러 주세요',
  IDN0005: '아직 가입을 준비하고 있어요',
  IDN0006: '가족 연결 중에는 끊을 수 없어요',
  IDN0007: '아이 폰은 가입하지 않아도 돼요',
  IDN0008: '카카오 비밀번호를 다시 확인해 주세요',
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

/** ID 토큰 안의 글 한 칸(저장하지 않음, 믿을지는 서버가 정한다). 읽을 수 없으면 빈 글 */
function claimOf(token: string, key: 'email' | 'iss'): string {
  try {
    const body = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const v = (JSON.parse(atob(body)) as Record<string, unknown>)[key]
    return typeof v === 'string' ? v : ''
  } catch {
    return ''
  }
}
/** OGW '내 Google 주소' 표시용 */
export const emailOf = (token: string) => claimOf(token, 'email')
const ISSUER: Record<string, Provider> = { 'https://kauth.kakao.com': 'kakao', 'https://appleid.apple.com': 'apple' }
/** 토큰을 준 쪽: 카카오 · Apple이 아니면 google */
export const providerOf = (token: string): Provider => ISSUER[claimOf(token, 'iss')] ?? 'google'

/** 계정 창에서 끝내지 않고 돌아옴(닫음 · 실패). 안내 글은 SIGN_IN_MESSAGE와 같다 */
export class SignInStopped extends Error {
  constructor(reason: AccountReason) {
    super(SIGN_IN_MESSAGE[reason])
  }
}

/** 서버가 아직 가입을 안 켬(IDN0005) — 가입을 건너뛰고 예전 길로 */
export const isOff = (e: unknown) => e instanceof AccountError && e.code === 'IDN0005'

export function serverAccount(call: Call): Account {
  async function send<T>(method: ApiRequest['method'], path: string, body?: unknown): Promise<T> {
    const r = await call<T & { code?: string; can_return?: boolean }>({ method, path, body }).catch(() => null)
    const code = r?.data?.code ?? ''
    if (r && r.status !== 200 && code.startsWith('IDN')) throw new AccountError(code, Boolean(r.data?.can_return))
    if (!r || r.status !== 200 || !r.data) throw failOf(r)
    return r.data
  }
  async function leave(provider?: Provider | null) {
    if (provider !== 'apple') return
    // Apple은 방금 다시 확인한 코드가 있어야 끊어 준다
    const { code } = await DanaCore.appleSignIn().catch(() => ({ code: null }))
    if (code) await send('POST', '/v1/identity/apple/revoke', { code }).catch(() => undefined)
  }
  return {
    async available() {
      const f = await appFeatures()
      return Boolean(f?.account || f?.kakao || f?.apple)
    },
    apple: async () => Boolean((await appFeatures())?.apple),
    google: async () => (await appFeatures())?.account !== false,
    leave,
    kakao: async () => Boolean((await appFeatures())?.kakao),
    async signIn(provider = 'google') {
      const open =
        provider === 'kakao'
          ? DanaCore.kakaoSignIn()
          : provider === 'apple'
            ? DanaCore.appleSignIn()
            : DanaCore.accountSignIn()
      const r = await open.catch(() => ({ idToken: null, reason: 'error' as const }))
      return r.idToken ? { token: r.idToken, reason: null } : { token: null, reason: r.reason ?? 'error' }
    },
    silent: async () => (await DanaCore.accountSilent().catch(() => null))?.idToken ?? null,
    forget: () => DanaCore.accountSignOut().catch(() => undefined),
    status: () => send('GET', '/v1/identity'),
    link: (id_token) => send('POST', `/v1/identity/${providerOf(id_token)}`, { id_token }),
    async unlink(provider = 'google') {
      await leave(provider)
      await send<AccountStatus>('DELETE', `/v1/identity/${provider}`)
      // 카카오 쪽은 못 끊어도(인터넷 · 지난 로그인) 다나에서는 이미 끊겼다
      if (provider === 'kakao') await DanaCore.kakaoUnlink().catch(() => undefined)
    },
    async preview(id_token, switchTo) {
      const f = await send<Found>('POST', '/v1/identity/restore/preview', {
        id_token,
        ...(switchTo ? { switch: true } : {}),
        ...((await appFeatures())?.kakaoReauth ? { can_reauth: true } : {}),
      })
      return f.found === 'record' ? { ...f, provider: providerOf(id_token) } : f
    },
    async reauth() {
      const r = await DanaCore.kakaoReauth().catch(() => ({ idToken: null, reason: 'error' as const }))
      return r.idToken ? { token: r.idToken, reason: null } : { token: null, reason: r.reason ?? 'error' }
    },
    restore: async (ticket, id_token) =>
      send('POST', '/v1/identity/restore', {
        ticket,
        ...(id_token ? { id_token } : {}),
        ...((await twoStep()) ? { two_step: true } : {}),
      }),
  }
}

const noServer = () => Promise.reject(new NeedNetwork('서버 없음'))

/** 브라우저(서버 없음): Google 창이 없는 폰과 같다 */
export const offlineAccount: Account = {
  available: async () => false,
  kakao: async () => false,
  apple: async () => false,
  google: async () => true,
  leave: async () => undefined,
  signIn: async () => ({ token: null, reason: 'not_ready' }),
  silent: async () => null,
  forget: async () => undefined,
  status: async () => ({ linked: false }),
  link: noServer,
  unlink: noServer,
  preview: noServer,
  reauth: async () => ({ token: null, reason: 'not_ready' }),
  restore: noServer,
}

/** 서명이 없는 견본(발급한 곳만 적음) */
const demoToken = (iss: string) => `demo.${btoa(`{"iss":"${iss}"}`)}.demo`
const DEMO_TOKEN: Record<Provider, string> = {
  google: 'demo',
  kakao: demoToken('https://kauth.kakao.com'),
  apple: demoToken('https://appleid.apple.com'),
}

/**
 * 화면 캡처 · 시험용(?demo): 서버에 아무것도 만들지 않는 고정 답.
 * ?account=record 쓰던 기록 있음(O03r) · taken 다른 기록에 묶인 계정(AC2) · off 가입 전(X7p 계정 줄 → AC1) ·
 * kakao 카카오로 가입한 사람(X7gk) · apple Apple로 가입한 사람. 뒤에 -apple을 붙이면 Apple 단추도(아이폰), -google을 붙이면 카카오가 없는 APK(예: off-google)
 */
export function demoAccount(query: string | null): Account {
  const DAY = 24 * 60 * 60 * 1000
  const [kind, only] = (query ?? '').split('-')
  const status: AccountStatus = {
    linked: kind !== 'off' && kind !== 'taken',
    ...(kind === 'kakao' || kind === 'apple' ? { provider: kind as Provider } : { email_hint: 'mi***@gmail.com' }),
    linked_at: '2026-12-25T03:00:00Z',
  }
  return {
    ...offlineAccount,
    available: async () => true,
    kakao: async () => only !== 'google',
    apple: async () => only === 'apple',
    signIn: async (provider = 'google') => ({ token: DEMO_TOKEN[provider], reason: null }),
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
            old_phone: { name: 'Galaxy S22', last_seen_at: new Date(Date.now() - DAY).toISOString() },
            med_count: 2,
            family_count: 1,
          }
        : { found: 'none', email_hint: 'mi***@gmail.com' },
  }
}
