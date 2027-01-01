import { describe, expect, it } from 'vitest'
import type { ConditionList } from '../conditionList'
import { findGroups, linked, type MyConds } from './groupPick'
import type { CmGroup, GroupList } from './groups'

const list: ConditionList = {
  version: 't',
  ages: { adult: 20, elder: 65 },
  groups: [],
  conditions: [
    { id: 'c1', name: '[병 이름 1]', aliases: ['다른이름'], broad: [] },
    { id: 'c2', name: '[병 이름 2]', aliases: [], broad: [] },
  ],
  merged: {},
}
const group = (id: string, condition: string) =>
  ({
    id,
    board_id: `b-${id}`,
    kind: 'family',
    name: id,
    status: 'ready',
    order: 0,
    now: 0,
    mine: null,
    conditions: [{ condition_id: condition, care: 'any' }],
  }) as unknown as CmGroup
const groups = { role: 'guardian', rec_max: 3, groups: [group('g1', 'c1'), group('g2', 'c2')] } as unknown as GroupList
const mine = (name: string, id?: string): MyConds => ({
  list,
  band: 'adult',
  conds: [{ name, year: null, ...(id ? { id } : {}) }],
  notes: {},
})
const ids = (m: MyConds) => linked(groups, m).map((l) => l.group.id)

describe('IT-COM-24: 번호 없는 옛 기록의 병도 모임과 이어진다', () => {
  it('이름이나 찾는 말이 목록과 똑같으면 잇는다', () => {
    expect(ids(mine('[병 이름 1]'))).toEqual(['g1'])
    expect(ids(mine('다른 이름'))).toEqual(['g1'])
    expect(findGroups(groups, mine('다른이름'), null).near.map((g) => g.id)).toEqual(['g1'])
  })
  it('번호가 있으면 번호로 잇고, 이름이 일부만 같으면 잇지 않는다', () => {
    expect(ids(mine('바뀐 이름', 'c2'))).toEqual(['g2'])
    expect(ids(mine('[병 이름'))).toEqual([])
  })
})
