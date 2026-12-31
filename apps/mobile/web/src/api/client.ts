import { markUpdateRequired } from '../data/update'
import { markRevoked } from '../data/revoked'
import { Capacitor } from '@capacitor/core'
import { DanaCore } from '../bridge/core'
import { BRIDGE_LEVEL } from '../bridge/level'

/**
 * 서버 호출 (12/5 결정: React가 WebView 안에서 fetch로 dana-api를 바로 부른다).
 *
 * - 앱 안: 기기 토큰과 판 머리글은 네이티브(DanaCore)에게 받아 **메모리에만** 둔다(저장소에 쓰지 않음).
 *   토큰 보관(Keystore)과 앱이 닫혀 있을 때의 동기화는 네이티브가 맡는다.
 * - 브라우저(보호자 웹·개발 화면): 같은 코드로 같은 경로를 부른다(보호자 로그인은 뒤에 붙인다).
 * - 경로는 /v1/ 로 시작하는 상대 경로만. 새 API를 부를 때 네이티브 코드를 고칠 필요가 없다 → APK 배포 없음.
 */

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface ApiRequest {
  method: Method
  path: string
  body?: unknown
  /** 이 시간 안에 답이 없으면 끊는다(D-054: 2분 멈춤 대신 '연결' 안내). 기본 20초 */
  timeoutMs?: number
}

export const DEFAULT_TIMEOUT_MS = 20_000

export interface ApiResponse<T = unknown> {
  status: number
  data: T | null
}

const SAFE = /^\/v1\/[A-Za-z0-9\-._~/%]*(\?[A-Za-z0-9\-._~=&%+,]*)?$/

/** /v1/ 아래 상대 경로만. 다른 주소·상위 폴더(..)·두 겹 슬래시는 거부 */
export function isAllowedPath(path: string): boolean {
  if (!SAFE.test(path)) return false
  const p = path.split('?')[0]
  if (p.includes('//')) return false
  return !p.split('/').some((seg) => seg === '..' || seg === '.' || seg.toLowerCase().startsWith('%2e'))
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

/** 요청에 붙일 인증·판 정보. refresh=true면 토큰을 새로 받는다(401 뒤 한 번) */
export type AuthSource = (refresh: boolean) => Promise<{ token: string | null; appHeader: string }>

type FetchLike = (url: string, init: RequestInit) => Promise<{ status: number; text(): Promise<string> }>

export function createApi(base: string, auth: AuthSource, fetchImpl: FetchLike = (u, i) => fetch(u, i)) {
  const root = base.replace(/\/$/, '')
  async function send(req: ApiRequest, refresh: boolean) {
    const { token, appHeader } = await auth(refresh)
    const headers: Record<string, string> = { Accept: 'application/json', 'X-Dana-App': appHeader }
    if (token) headers.Authorization = `Bearer ${token}`
    if (req.body !== undefined) headers['Content-Type'] = 'application/json'
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), req.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      return await fetchImpl(root + req.path, {
        method: req.method,
        headers,
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        signal: ctl.signal,
      })
    } finally {
      clearTimeout(timer)
    }
  }
  return async function call<T = unknown>(req: ApiRequest): Promise<ApiResponse<T>> {
    if (!isAllowedPath(req.path)) throw new ApiError(`허용되지 않은 경로: ${req.path}`, 0)
    let res = await send(req, false)
    let text = await res.text()
    if (res.status === 401) {
      // F-03: 해제된 기기(DEV0003)면 폰 사본을 비우고 O00r로(새 토큰으로 다시 부르는 것은 그대로)
      const why = bodyOf(text)
      if (why?.code === 'DEV0003') markRevoked(why)
      res = await send(req, true)
      text = await res.text()
    }
    if (res.status === 426) {
      // FR-PLT-005: 어느 화면에서든 오류 문구 대신 X14a
      markUpdateRequired()
      throw new ApiError('앱 업데이트가 필요해요', 426)
    }
    return { status: res.status, data: text ? (JSON.parse(text) as T) : null }
  }
}

function bodyOf(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text) as Record<string, unknown> | null
  } catch {
    return null
  }
}

/** 앱 안: 네이티브에서 토큰·판을 받아 메모리에 둔다 */
export function nativeAuth(): AuthSource {
  let cache: { token: string | null; appHeader: string } | null = null
  return async (refresh) => {
    if (!cache || refresh) {
      // D-695-02: 401을 받은 토큰을 함께 보낸다 — 그새 폰이 새 토큰을 받아 두었으면 기기를 또 등록하지 않고 그것을 쓴다
      const [t, info] = await Promise.all([
        DanaCore.getToken({ refresh, stale: refresh ? (cache?.token ?? null) : null }),
        DanaCore.appInfo(),
      ])
      // 아이폰 앱은 판을 따로 세므로 끝에 .ios를 붙인다(네이티브의 머리글과 같게)
      const os = Capacitor.getPlatform() === 'ios' ? '.ios' : ''
      cache = { token: t.token, appHeader: `n${info.native}.w${info.web}.b${info.bridge}${os}` }
    }
    return cache
  }
}

/** 브라우저: 토큰 없음(보호자 웹 로그인은 뒤에) */
export function browserAuth(webVersion: number): AuthSource {
  return async () => ({ token: null, appHeader: `n0.w${webVersion}.b${BRIDGE_LEVEL}` })
}

export function defaultApi(base: string, webVersion: number) {
  return createApi(base, Capacitor.isNativePlatform() ? nativeAuth() : browserAuth(webVersion))
}
