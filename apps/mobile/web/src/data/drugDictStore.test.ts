import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadDict, refreshDict, resetDictMemory } from './drugDictStore'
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
})
