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

describe('가족 권한·지우기(1.5)', () => {
  it('서버 경로를 부르고 동기화한다. 실패 코드는 화면 문구로 바꾼다', async () => {
    const calls: string[] = []
    let synced = 0
    const call = (async (req: { method: string; path: string; body?: unknown }) => {
      calls.push(`${req.method} ${req.path} ${JSON.stringify(req.body ?? null)}`)
      if (req.path.endsWith('/erase')) return { status: 200, data: { erase_after: '2027-01-04T00:00:00Z' } }
      if (req.method === 'DELETE') return { status: 409, data: { code: 'FAM0007' } }
      return { status: 204, data: null }
    }) as never
    const p = serverPeople(
      call,
      store(async () => {
        synced += 1
      }),
    )
    await p.setPermission('kid', 'dad', 'manage')
    expect(await p.erase('kid')).toBe('2027-01-04T00:00:00Z')
    await expect(p.removeGuardian('kid', 'mom')).rejects.toThrow('대신 적는 가족(보호자)가 한 명은')
    expect(calls).toEqual([
      'PUT /v1/people/kid/guardians/dad {"permission":"manage"}',
      'POST /v1/people/kid/erase {"confirm":true}',
      'DELETE /v1/people/kid/guardians/mom null',
    ])
    expect(synced).toBe(2)
  })

  it('서버에 닿지 않으면 NeedNetwork', async () => {
    const none = (async () => {
      throw new Error('offline')
    }) as never
    await expect(
      serverPeople(
        none,
        store(async () => {}),
      ).erase('kid'),
    ).rejects.toBeInstanceOf(NeedNetwork)
  })
})
