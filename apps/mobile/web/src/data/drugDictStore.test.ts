import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadDict, noteDictVersion, refreshDict, resetDictMemory } from './drugDictStore'
import type { DictFile } from './drugDict'

const FILE: DictFile = { v: 1, updated_at: 'x', items: [['1', '가상가나정', '가상가나정', null, 0]] }

describe('약 이름 사전 보관', () => {
  beforeEach(() => resetDictMemory())

  it('받으면 바로 맞추기에 쓸 수 있다(저장소가 없어도)', async () => {
    const get = vi.fn(async () => FILE)
    await refreshDict(get)
    expect(get).toHaveBeenCalledOnce()
    expect((await loadDict())?.match('가상가나정')?.itemSeq).toBe('1')
  })

  it('받기가 실패해도 조용히 넘어간다(사진 읽기는 사전 없이)', async () => {
    await refreshDict(async () => {
      throw new Error('offline')
    })
    expect(await loadDict()).toBeNull()
  })

  it('UT-CMN09-01 · IT-V4-013N 서버 사전 판이 그대로면 7일 안에는 다시 받지 않고, 판이 바뀌면 바로 받는다(F-06)', async () => {
    const mem = new Map<string, unknown>()
    const req = <T>(v: T) => {
      const r: { result: T; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void } = { result: v }
      queueMicrotask(() => r.onsuccess?.())
      return r
    }
    const store = { get: (k: string) => req(mem.get(k)), put: (v: unknown, k: string) => void mem.set(k, v) }
    const tx = () => {
      const t: { objectStore: () => typeof store; oncomplete?: () => void; onerror?: () => void } = {
        objectStore: () => store,
      }
      queueMicrotask(() => t.oncomplete?.())
      return t
    }
    vi.stubGlobal('indexedDB', { open: () => req({ transaction: tx, createObjectStore: () => store }) })
    const ls = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => ls.get(k) ?? null,
      setItem: (k: string, v: string) => void ls.set(k, v),
    })
    noteDictVersion('"100"')
    const get = vi.fn(async () => FILE)
    await refreshDict(get, 1000)
    await refreshDict(get, 2000)
    expect(get).toHaveBeenCalledTimes(1)
    noteDictVersion('"200"')
    await refreshDict(get, 3000)
    expect(get).toHaveBeenCalledTimes(2)
    vi.unstubAllGlobals()
  })
})
