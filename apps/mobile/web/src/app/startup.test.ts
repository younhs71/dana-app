import { describe, expect, it } from 'vitest'
import { memoryStore } from '../data/store'
import { pickMine, startUp, wakeServer } from './startup'

/** 받기(sync)가 끝나지 않는 동안에도 첫 화면이 열리는지 보려고, 손으로 끝내는 받기 */
function slowSync(store: ReturnType<typeof memoryStore>, onSync?: () => Promise<void>) {
  let done!: (ok: boolean) => void
  const wait = new Promise<boolean>((r) => (done = r))
  store.sync = async () => {
    const ok = await wait
    if (onSync) await onSync()
    return ok
  }
  return done
}
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('UT-CMN06-01 F-01 첫 화면 먼저(폰 DB로 열고 받기는 뒤에서)', () => {
  it('사람이 있으면 받기 전에 대화 목록을 열고, 받기 뒤 한 번 다시 읽는다', async () => {
    const store = memoryStore('local')
    await store.write('person', { id: 'p1', relation: 'self', display_name: '하늘이' })
    const finish = slowSync(store)
    const shown: unknown[] = []
    const synced: unknown[] = []
    const run = startUp({
      store,
      native: true,
      pendingLink: async () => 'x',
      show: (s) => shown.push(s),
      synced: (me) => synced.push(me),
    })
    await tick()
    expect(shown).toEqual([{ me: 'p1', link: null }]) // 받기를 기다리지 않음
    expect(synced).toEqual([])
    finish(true)
    await run
    expect(synced).toEqual(['p1'])
  })
  it('사람이 없으면 바로 첫 실행(초대 링크 포함), 받기로 사람이 생기면 알린다(다시 깐 폰)', async () => {
    const store = memoryStore('local')
    const finish = slowSync(store, async () => {
      await store.write('person', { id: 'p2', relation: 'self', display_name: '하늘이' })
    })
    const shown: unknown[] = []
    const synced: unknown[] = []
    const run = startUp({
      store,
      native: true,
      pendingLink: async () => 'tok',
      show: (s) => shown.push(s),
      synced: (me) => synced.push(me),
    })
    await tick()
    expect(shown).toEqual([{ me: null, link: 'tok' }])
    finish(true)
    await run
    expect(synced).toEqual(['p2'])
  })
  it('받기가 실패하면 화면은 그대로(다시 읽지 않음)', async () => {
    const store = memoryStore('local')
    const finish = slowSync(store)
    const synced: unknown[] = []
    const run = startUp({
      store,
      native: true,
      pendingLink: async () => {
        throw new Error('브리지 없음')
      },
      show: () => undefined,
      synced: (me) => synced.push(me),
    })
    finish(false)
    await run
    expect(synced).toEqual([])
  })
  it('브라우저(개발)는 받기를 부르지 않는다', async () => {
    const store = memoryStore('local')
    let called = false
    store.sync = async () => (called = true)
    const shown: unknown[] = []
    // 링크는 브라우저에서도 받는다(캡처 ?demo&link=… → OGL), 받기(sync)만 안 부른다
    await startUp({ store, native: false, pendingLink: async () => 'x', show: (s) => shown.push(s), synced: () => 0 })
    expect(shown).toEqual([{ me: null, link: 'x' }])
    expect(called).toBe(false)
  })
  it('이 폰의 사람: self 우선, 없으면 한 명일 때만', () => {
    expect(
      pickMine([
        { id: 'a', relation: 'child' },
        { id: 'b', relation: 'self' },
      ] as never)?.id,
    ).toBe('b')
    expect(pickMine([{ id: 'a', relation: 'child' }] as never)?.id).toBe('a')
    expect(pickMine([{ id: 'a' }, { id: 'b' }] as never)).toBeUndefined()
  })
  it('D-695-02 페르소나별 나: 환자 폰이 받은 보호자 줄(self)을 나로 고르지 않는다', () => {
    const G = { id: 'g', relation: 'self' } // 보호자(엄마)
    const V = { id: 'v', relation: 'parent' } // 보호자가 만든 가상 환자
    const P = { id: 'p', relation: 'self' } // 환자 먼저 가입한 본인
    const l = (g: string, p: string) => ({ id: g + p, guardian_id: g, person_id: p })
    // 환자 혼자: 그대로
    expect(pickMine([P] as never, null, [l('p', 'p')] as never)?.id).toBe('p')
    // 보호자만 · 가상 환자(보호자 폰): 보호자 자신
    expect(pickMine([G, V] as never, null, [l('g', 'g'), l('g', 'v')] as never)?.id).toBe('g')
    // 가상 환자에 환자 폰이 합류(PG-03): 보호자 줄 · 환자 줄을 받지만 나는 환자
    expect(pickMine([G, V] as never, null, [l('g', 'v')] as never)?.id).toBe('v')
    // 환자 먼저 → 보호자 연결(PG-01): 보호자 폰은 보호자, 환자 폰은 환자
    expect(pickMine([P, G] as never, null, [l('p', 'p'), l('g', 'p'), l('g', 'g')] as never)?.id).toBe('g')
    expect(pickMine([G, P] as never, null, [l('p', 'p'), l('g', 'p')] as never)?.id).toBe('p')
    // 아이(아이 폰): 아이 줄 하나
    expect(pickMine([{ id: 'k', relation: 'child' }, G] as never, null, [l('g', 'k')] as never)?.id).toBe('k')
    // 기억해 둔 나가 있으면 그것
    expect(pickMine([G, V] as never, 'v', [l('g', 'g'), l('g', 'v')] as never)?.id).toBe('v')
  })
  it('F-03 사람이 있던 폰이 받기 뒤 비었으면(해제) revoked', async () => {
    const store = memoryStore('local')
    await store.write('person', { id: 'p1', relation: 'self', display_name: '하늘이' })
    slowSync(store, async () => {
      await store.write('person', { id: 'p1' }, { delete: true })
    })(true)
    let gone = 0
    const synced: unknown[] = []
    await startUp({
      store,
      native: true,
      pendingLink: async () => null,
      show: () => undefined,
      synced: (me) => synced.push(me),
      revoked: () => void gone++,
    })
    expect(gone).toBe(1)
    expect(synced).toEqual([])
  })
  it('F-01 보강: 서버가 깨어날 때까지 받기를 걸지 않는다(그동안 폰 DB 읽기가 줄 서지 않게), 화면은 바로', async () => {
    const store = memoryStore('local')
    await store.write('person', { id: 'p1', relation: 'self', display_name: '하늘이' })
    const order: string[] = []
    store.sync = async () => {
      order.push('sync')
      return true
    }
    let awake!: () => void
    const shown: unknown[] = []
    const run = startUp({
      store,
      native: true,
      pendingLink: async () => null,
      show: (s) => shown.push(s),
      synced: () => order.push('synced'),
      wake: () => new Promise<void>((r) => (awake = r)),
    })
    await tick()
    expect(shown).toEqual([{ me: 'p1', link: null }])
    // 깨어나는 동안 폰 DB는 계속 읽힌다
    expect(await store.select('person')).toHaveLength(1)
    expect(order).toEqual([])
    awake()
    await run
    expect(order).toEqual(['sync', 'synced'])
  })
  it('깨우기가 실패해도(오프라인) 받기는 한다', async () => {
    const store = memoryStore('local')
    let called = false
    store.sync = async () => (called = true)
    await startUp({
      store,
      native: true,
      pendingLink: async () => null,
      show: () => undefined,
      synced: () => undefined,
      wake: async () => {
        throw new Error('offline')
      },
    })
    expect(called).toBe(true)
  })
})

describe('wakeServer', () => {
  it('공개 판 확인 주소를 no-cors로 부르고, 실패해도 던지지 않는다', async () => {
    const urls: string[] = []
    await wakeServer('https://x.test/', 1000, async (u, i) => {
      urls.push(u)
      expect(i.mode).toBe('no-cors')
      throw new Error('down')
    })
    expect(urls).toEqual(['https://x.test/v1/app/version'])
  })
  it('시간이 넘으면 끊고 돌아온다', async () => {
    const t0 = Date.now()
    await wakeServer(
      'https://x.test',
      20,
      (_u, i) => new Promise((_r, rej) => i.signal!.addEventListener('abort', () => rej(new Error('abort')))),
    )
    expect(Date.now() - t0).toBeLessThan(1000)
  })
})
