// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiRequest, ApiResponse } from '../api/client'
import { findConditions, findKey, sameCondition } from './conditionFind'
import { conditionDemo } from './conditionDemo'
import {
  askForName,
  asksStage,
  bandOf,
  groupOf,
  refreshConditions,
  setConditionApi,
  type ConditionList,
  type CondItem,
} from './conditionList'
import { isSame, parseConds, readNotes, saveNotes } from './personConditions'

// 병 이름은 지어낸 것만 쓴다
const c = (id: string, name: string, aliases: string[] = [], broad: string[] = []): CondItem => ({
  id,
  name,
  aliases,
  broad,
})
const list: ConditionList = {
  version: 'v1',
  ages: { adult: 20, elder: 65 },
  groups: [
    { id: 'g1', band: 'adult', name: '가', ask: 'care', conditions: ['1', '2'] },
    { id: 'g2', band: 'kid', name: '나', ask: 'none', conditions: ['1', '3'] },
  ],
  conditions: [
    c('1', '가나다병', ['에이비병', 'ABC'], ['다병']),
    c('2', '큰가나다병', [], ['다병']),
    c('3', '라마바 · 사아 증후군'),
    c('4', '파하 (타카병)'),
    c('5', '카타'),
  ],
  merged: { old: '1' },
}
const names = (q: string, within?: string[]) => findConditions(list, q, within).map((h) => h.item.id)

describe('병 이름 찾기 규칙(명세 v4.109)', () => {
  it('UT-OP7s-01: ① 이름이 똑같으면 그 이름만 — 아래 단계는 보지 않는다', () => {
    expect(names('가나다병')).toEqual(['1'])
    expect(names(' 가나 다-병 ')).toEqual(['1'])
    expect(findConditions(list, '가나다병')[0].step).toBe(1)
  })
  it('UT-OP7s-02: ② 찾는 말이 똑같으면 그 병, 넓은 말이면 이어진 이름 모두', () => {
    expect(findConditions(list, 'abc')).toMatchObject([{ item: { id: '1' }, via: 'ABC', step: 2 }])
    expect(names('다병')).toEqual(['1', '2'])
    expect(sameCondition(list, '다병')).toBeNull()
    expect(sameCondition(list, 'ABC')?.id).toBe('1')
  })
  it('UT-OP7s-03: ③ 앞부분 · ④ 안에 든 글 · 나뉜 낱말 · 적는 도중의 낱자', () => {
    expect(names('라마')).toEqual(['3'])
    expect(names('사아')).toEqual(['3'])
    expect(names('타카병')).toEqual(['4'])
    expect(names('라맙')).toEqual(['3']) // '라마바'를 적는 도중
    expect(names('나다')).toEqual(['1', '2'])
  })
  it('UT-OP7s-04: ⑤ 초성 · ⑥ 한두 글자 틀림(두 글자 낱말은 견주지 않음) · 없는 이름', () => {
    expect(names('ㄱㄴㄷㅂ')).toEqual(['1'])
    expect(names('ㄱ')).toEqual([])
    expect(names('가너다병')).toEqual(['1'])
    expect(names('카티')).toEqual([])
    expect(names('전혀다른이름')).toEqual([])
    expect(names('')).toEqual([])
  })
  it('묶음 안에서만 찾기', () => {
    expect(names('다병', ['2'])).toEqual(['2'])
  })
  it('견주는 글: 기호 · 전각 · 대소문자 · 낱자', () => {
    expect(findKey('Ａ-b (1)·ㄱㄴ')).toBe('ab1ㄱㄴ')
  })
  it('이름 1,500개에서 글자마다 0.1초 안', () => {
    const big: ConditionList = {
      ...list,
      conditions: Array.from({ length: 1500 }, (_, i) => c(String(i), `지어낸 긴 병 이름 ${i}번 증후군`)),
    }
    findConditions(big, '준비') // 색인은 한 번만 만든다
    const t = performance.now()
    findConditions(big, '없는병이름증후근')
    expect(performance.now() - t).toBeLessThan(100)
  })
})

describe('병 목록 받기와 나이대', () => {
  const answer = (status: number, data: unknown) =>
    vi.fn(async () => ({ status, data })) as unknown as <T>(r: ApiRequest) => Promise<ApiResponse<T>>
  afterEach(() => setConditionApi(null))

  it('UT-OP7-05: 태어난 해로 나이대가 정해지고, 모르면 어른', () => {
    const y = new Date().getFullYear()
    expect([y - 19, y - 20, y - 64, y - 65, null].map((v) => bandOf(list, v))).toEqual([
      'kid',
      'adult',
      'adult',
      'elder',
      'adult',
    ])
    expect(groupOf(list, 'kid', '1')?.id).toBe('g2')
    expect(groupOf(list, 'elder', '2')?.id).toBe('g1')
    expect([asksStage(list, 'adult', '1'), asksStage(list, 'kid', '1'), asksStage(list, 'adult', '')]).toEqual([
      true,
      false,
      false,
    ])
  })
  it('판이 같거나 못 받거나 빈 목록이면 있던 것을 그대로 둔다', async () => {
    const got = () => localStorage.getItem('dana.conditions')
    setConditionApi(answer(200, list))
    await refreshConditions()
    const first = got()
    expect(JSON.parse(first!).version).toBe('v1')
    for (const [s, d] of [
      [200, { version: 'v1', same: true }],
      [503, null],
      [200, { ...list, version: 'v2', conditions: [] }],
    ] as const) {
      const call = answer(s, d)
      setConditionApi(call)
      await refreshConditions()
      expect(call).toHaveBeenCalledWith({ method: 'GET', path: '/v1/community/conditions?version=v1' })
      expect(got()).toBe(first)
    }
    localStorage.clear()
  })
  it('UT-OP7n-02: 이름 보내기는 이름과 묶음만, 같은 이름은 한 번만. 못 보내면 다음에 다시', async () => {
    const call = answer(204, null)
    setConditionApi(answer(503, null))
    await askForName('[새 병]', 'g1')
    setConditionApi(call)
    await askForName('[새 병]', 'g1')
    await askForName('[새 병]', null)
    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith({
      method: 'POST',
      path: '/v1/community/names',
      body: { name: '[새 병]', cond_group_id: 'g1' },
    })
    localStorage.clear()
  })
})

describe('사람의 병 이름', () => {
  it('IT-COM-24: 번호 없는 옛 기록도 그대로 읽고, 이름이나 번호로 같은 병을 안다', () => {
    expect(parseConds('[{"name":"가나다병","year":2019}]')).toEqual([{ name: '가나다병', year: 2019 }])
    expect(parseConds('깨진 글')).toEqual([])
    const item = list.conditions[0]
    expect(isSame(list, { name: '가나다 병', year: null }, item)).toBe(true)
    expect(isSame(list, { name: '옛 이름', year: null, id: 'old' }, item)).toBe(true)
    expect(isSame(list, { name: '옛 이름', year: null, id: '2' }, item)).toBe(false)
  })
  it('치료 상황은 사람마다 이 폰에만 두고, 뺀 병의 답은 지운다', () => {
    const a = { name: '가나다병', year: null, id: '1' }
    saveNotes('p1', [a], { '1': { stage: 'done' }, 지운병: { group: 'g1' } })
    expect(readNotes('p1')).toEqual({ '1': { stage: 'done' } })
    expect(readNotes('p2')).toEqual({})
    saveNotes('p1', [], readNotes('p1'))
    expect(readNotes('p1')).toEqual({})
  })
  it('견본 목록에는 진짜 병 이름이 없다', () => {
    expect(conditionDemo().conditions.every((x) => /^\[병 이름 \d+\]$/.test(x.name))).toBe(true)
  })
})
