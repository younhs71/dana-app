// 관리자 API 호출은 여기 한곳(ADM-CMN-01). 같은 출처(/admin/api)만 부른다 — Cloudflare Access 쿠키가 붙고 서버가 JWT를 다시 본다.
// 서버가 잠들어 있으면(콜드 스타트 1~2분) onWaking으로 '서버 깨우는 중'을 띄운다(F-01과 같은 방식).

export type ApiError = { status: number; code: string; message: string }

export class AdminApiError extends Error {
  constructor(readonly info: ApiError) {
    super(info.message)
  }
}

const WAKE_AFTER_MS = 1500

export async function call<T>(
  path: string,
  opts: { onWaking?: (on: boolean) => void; init?: RequestInit } = {},
): Promise<T> {
  if (!path.startsWith('/')) throw new Error('경로는 /로 시작')
  const timer = setTimeout(() => opts.onWaking?.(true), WAKE_AFTER_MS)
  try {
    const r = await fetch(`/admin/api${path}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(opts.init?.headers ?? {}) },
      ...opts.init,
    })
    const body = await r.json().catch(() => ({}))
    if (!r.ok)
      // 서버가 붙인 덧값(ADM0081 before · after · changes 등)도 info에 함께 둔다
      throw new AdminApiError({
        ...body,
        status: r.status,
        code: String(body.code ?? ''),
        message: String(body.message ?? ''),
      })
    return body as T
  } finally {
    clearTimeout(timer)
    opts.onWaking?.(false)
  }
}

export type Me = { alias: string; role: string; role_word: string }
export const getMe = (onWaking?: (on: boolean) => void) => call<Me>('/me', { onWaking })

/** 빌드가 싣는 정적 글 파일(예: /graph/structure.html)을 글로 받는다. /admin/api가 아니라 화면 파일이라 오류 본문은 없다 */
export async function getStaticText(path: string): Promise<string> {
  const r = await fetch(path, { credentials: 'same-origin' })
  if (!r.ok) throw new Error(String(r.status))
  return r.text()
}
