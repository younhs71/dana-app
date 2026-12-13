import { describe, expect, it } from 'vitest'
import { memoryStore } from '../data/store'
import { pickMine, startUp } from './startup'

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
})
