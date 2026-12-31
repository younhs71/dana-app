import { Capacitor } from '@capacitor/core'
import { describe, expect, it, vi } from 'vitest'
import { DanaCore } from '../bridge/core'
import { ApiError, createApi, isAllowedPath, nativeAuth } from './client'

vi.mock('../bridge/core', () => ({ DanaCore: { getToken: vi.fn(), appInfo: vi.fn() } }))

describe('nativeAuth 판 머리글', () => {
  it('아이폰만 끝에 .ios가 붙는다', async () => {
    vi.mocked(DanaCore.getToken).mockResolvedValue({ token: 't' })
    vi.mocked(DanaCore.appInfo).mockResolvedValue({ native: 7, web: 12, bridge: 5 })
    const os = vi.spyOn(Capacitor, 'getPlatform')
    for (const [name, header] of [
      ['android', 'n7.w12.b5'],
      ['ios', 'n7.w12.b5.ios'],
    ]) {
      os.mockReturnValue(name)
      expect(await nativeAuth()(false)).toEqual({ token: 't', appHeader: header })
    }
    os.mockRestore()
  })
})

describe('isAllowedPath', () => {
  it('/v1/ 아래 상대 경로만 허용', () => {
    expect(isAllowedPath('/v1/me')).toBe(true)
    expect(isAllowedPath('/v1/sync/pull?cursor=12&limit=50')).toBe(true)
  })
  it('다른 주소·바깥 경로는 거부', () => {
    for (const p of [
      'https://evil.example/v1/me',
      '//evil.example/v1/me',
      '/internal/app/policy',
      '/v1/../internal',
      '/v1/%2e%2e/x',
      '/v1//me',
      'v1/me',
      '/v2/me',
    ]) {
      expect(isAllowedPath(p), p).toBe(false)
    }
  })
})

type Sent = { url: string; init: RequestInit }

function fakeFetch(statuses: number[], body = '{"ok":true}') {
  const sent: Sent[] = []
  const impl = async (url: string, init: RequestInit) => {
    sent.push({ url, init })
    const status = statuses.shift() ?? 200
    return { status, text: async () => body }
  }
  return { sent, impl }
}

describe('createApi', () => {
  it('토큰·판 머리글을 붙여 fetch로 바로 부른다', async () => {
    const f = fakeFetch([200])
    const call = createApi(
      'https://dana-api.yoonmaru.com/',
      async () => ({ token: 't1', appHeader: 'n3.w5.b1' }),
      f.impl,
    )
    const r = await call<{ ok: boolean }>({ method: 'POST', path: '/v1/devices', body: { a: 1 } })
    expect(r.data?.ok).toBe(true)
    expect(f.sent[0].url).toBe('https://dana-api.yoonmaru.com/v1/devices')
    const h = f.sent[0].init.headers as Record<string, string>
    expect(h.Authorization).toBe('Bearer t1')
    expect(h['X-Dana-App']).toBe('n3.w5.b1')
    expect(f.sent[0].init.body).toBe('{"a":1}')
  })
  it('401이면 토큰을 새로 받아 한 번만 다시 시도', async () => {
    const f = fakeFetch([401, 200])
    const refreshes: boolean[] = []
    const call = createApi(
      'https://x',
      async (refresh) => {
        refreshes.push(refresh)
        return { token: refresh ? 'new' : 'old', appHeader: 'n1.w1.b1' }
      },
      f.impl,
    )
    await call({ method: 'GET', path: '/v1/me' })
    expect(refreshes).toEqual([false, true])
    expect((f.sent[1].init.headers as Record<string, string>).Authorization).toBe('Bearer new')
  })
  it('허용 안 된 경로는 보내지 않는다', async () => {
    const f = fakeFetch([200])
    const call = createApi('https://x', async () => ({ token: null, appHeader: 'n0.w0.b1' }), f.impl)
    await expect(call({ method: 'GET', path: '/internal/x' })).rejects.toBeInstanceOf(ApiError)
    expect(f.sent.length).toBe(0)
  })
  it('426은 업데이트 안내 오류', async () => {
    const f = fakeFetch([426])
    const call = createApi('https://x', async () => ({ token: 't', appHeader: 'n1.w1.b1' }), f.impl)
    await expect(call({ method: 'GET', path: '/v1/me' })).rejects.toMatchObject({ status: 426 })
  })
})
