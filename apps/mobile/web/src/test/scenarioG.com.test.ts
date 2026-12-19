import { describe, expect, it } from 'vitest'
import { createApi } from '../api/client'
import { failMessage, failOf, NeedNetwork, ServerError } from '../data/people'

/** 시나리오 연결 2차(공통): 시험 제목에 시나리오 ID를 둔다 */
describe('공통 오류 안내', () => {
  it('UT-COM-07: failMessage — 응답 없음 → 연결 안내, 5xx → 서버 안내, 그 밖 → 기본 문구', () => {
    expect(failMessage(failOf(null))).toBe('인터넷에 연결되면 다시 눌러 주세요')
    expect(failMessage(failOf({ status: 500 }))).toBe('잠시 뒤 다시 해 주세요 · 계속되면 알려 주세요')
    expect(failOf({ status: 503 })).toBeInstanceOf(ServerError)
    expect(failOf(null)).toBeInstanceOf(NeedNetwork)
    expect(failMessage(failOf({ status: 404 }))).toBe('하지 못했어요. 다시 눌러 주세요')
    expect(failMessage(new Error('x'), '내 문구')).toBe('내 문구')
  })
})

describe('client 시간 초과', () => {
  it('UT-COM-08: 정해진 시간 안에 답이 없으면 끊고(abort), 401은 한 번만 새 토큰으로 다시 시도', async () => {
    let aborted = false
    const never = (_u: string, init: RequestInit) =>
      new Promise<never>((_, rej) => {
        init.signal?.addEventListener('abort', () => {
          aborted = true
          rej(new Error('aborted'))
        })
      })
    const call = createApi('https://x.test', async () => ({ token: 't', appHeader: 'n1.w1.b1' }), never)
    await expect(call({ method: 'GET', path: '/v1/me', timeoutMs: 20 })).rejects.toThrow('aborted')
    expect(aborted).toBe(true)
    let n = 0
    const f = async () => ({ status: 401, text: async () => (n++, '') })
    const call2 = createApi('https://x.test', async () => ({ token: 't', appHeader: 'a' }), f)
    const r = await call2({ method: 'GET', path: '/v1/me' })
    expect(r.status).toBe(401)
    expect(n).toBe(2)
  })
})
