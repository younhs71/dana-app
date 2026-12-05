import { describe, expect, it } from 'vitest'
import { NeedNetwork, serverPeople, StepError } from './people'
import type { Store } from './store'

const store = (sync: () => Promise<void>) => ({ sync }) as unknown as Store

describe('처음 등록 다시 누르기', () => {
  it('앞 시도에서 서버에 이미 만들어졌으면(409) 그 사람으로 이어간다', async () => {
    const calls: string[] = []
    const call = (async (req: { method: string; path: string }) => {
      calls.push(`${req.method} ${req.path}`)
      if (req.path === '/v1/me/person') return { status: 409, data: { code: 'FAM0002' } }
      return { status: 200, data: { person_id: 'p1' } }
    }) as never
    const id = await serverPeople(
      call,
      store(async () => {}),
    ).createMe({
      display_name: '하늘이',
      birth_year: null,
      relation: 'self',
      phone_kind: 'own',
    })
    expect(id).toBe('p1')
    expect(calls).toEqual(['POST /v1/me/person', 'GET /v1/me'])
  })

  it('서버에 닿지 않으면 NeedNetwork, 동기화가 실패하면 단계 이름이 붙는다', async () => {
    const none = (async () => {
      throw new Error('offline')
    }) as never
    await expect(
      serverPeople(
        none,
        store(async () => {}),
      ).createMe({ display_name: 'a', birth_year: null, relation: 'self', phone_kind: 'own' }),
    ).rejects.toBeInstanceOf(NeedNetwork)
    const ok = (async () => ({ status: 201, data: { person_id: 'p2' } })) as never
    const failing = store(async () => {
      throw new Error('HTTP 500')
    })
    await expect(
      serverPeople(ok, failing).createMe({ display_name: 'a', birth_year: null, relation: 'self', phone_kind: 'own' }),
    ).rejects.toBeInstanceOf(StepError)
  })
})
