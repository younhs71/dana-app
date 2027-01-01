// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Row } from '../bridge/core'
import { PLACE_DICT } from '../test/placeDict'
import { DrugDict } from './drugDict'
import { noteSwitches } from '../app/switches'
import {
  addPlace,
  askSince,
  bandOf,
  bookOf,
  countPlaces,
  ETC,
  FIRST_LIST,
  firstNames,
  fitFirst,
  inOrder,
  oftenOf,
  placeAsks,
  readAsk,
  refit,
  refitPlan,
  noteGone,
  registerPlaces,
  tipsOf,
  untouched,
} from './places'
import { runScenarios } from './scenarioRun'
import { memoryStore, todayIso } from './store'

const dict = new DrugDict(PLACE_DICT)
const load = async () => dict
const P = 'p1'
const names = (rows: Row[]) => rows.map((r) => String(r.name))

async function seed(o: { conds?: { name: string; id?: string }[]; meds?: string[]; born?: number } = {}) {
  const s = memoryStore(P)
  const old = new Date('2026-12-01T09:00:00').toISOString()
  await s.write('person', {
    id: P,
    birth_year: o.born ?? 1980,
    created_at: old,
    conditions: JSON.stringify(o.conds ?? []),
  })
  await s.write('chat_room', { id: 'r1', person_id: P, kind: 'yeonami' })
  for (const [i, name] of FIRST_LIST.entries())
    await s.write('symptom_place', { id: `d${i}`, person_id: P, name, sort_order: i, visible: true, important: false })
  if (o.meds) {
    await s.write('med_bundle', { id: 'b1', person_id: P, status: 'active', created_at: old })
    for (const m of o.meds) await s.write('medication', { id: `m-${m}`, person_id: P, bundle_id: 'b1', name: m })
  }
  return s
}
const list = async (s: Awaited<ReturnType<typeof seed>>) =>
  inOrder(await s.select('symptom_place', { person_id: P })).filter((r) => r.visible)
const hurt = (s: Awaited<ReturnType<typeof seed>>, id: string, place: string, day: string) =>
  s.write('symptom_record', {
    id,
    person_id: P,
    place_name: place,
    local_date: day,
    started_at: `${day}T03:00:00.000Z`,
    created_at: `${day}T03:00:00.000Z`,
  })

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-28T14:00:00'))
})

describe('처음 목록 맞추기(FR-SYT-005)', () => {
  it('병 둘 · 약 둘까지 채우고 밀려난 기본 말은 숨긴다', async () => {
    const s = await seed({ conds: [{ name: '병 이름 1' }], meds: ['A약정10mg', 'B약정5mg'] })
    expect(await fitFirst(s, P, load)).toBe(true)
    // 약: 머리는 앞에 있어 건너뛰고, 두 약에 함께 적힌 메스꺼움 다음에 설사
    expect(names(await list(s))).toEqual(['머리', '배', '열', '피곤함', '변비', '메스꺼움', '설사', ETC])
    const hidden = (await s.select('symptom_place', { person_id: P })).filter((r) => !r.visible)
    expect(names(hidden).sort()).toEqual(['목', '어지러움', '팔·다리'].sort())
  })

  it('약만 있으면 남는 자리는 채우는 말로 일곱 곳', async () => {
    const s = await seed({ meds: ['C약정5mg'] })
    await fitFirst(s, P, load)
    expect(names(await list(s))).toEqual(['머리', '배', '열', '졸림', '메스꺼움', '어지러움', '피곤함', ETC])
  })

  it('병도 약도 없으면 · 사전에 없는 약뿐이면 지금 목록 그대로', async () => {
    for (const meds of [undefined, ['처음 보는 이름정']]) {
      const s = await seed({ meds })
      expect(await fitFirst(s, P, load)).toBe(false)
      expect(names(await list(s))).toEqual(FIRST_LIST)
    }
  })

  it('쓰던 사람은 그대로: 기록이 있거나 · 목록을 고쳤거나 · 오래된 사람', async () => {
    const a = await seed({ meds: ['A약정10mg'] })
    await hurt(a, 'x', '배', '2026-12-20')
    const b = await seed({ meds: ['A약정10mg'] })
    await b.write('symptom_place', { id: 'd0', important: true })
    const c = await seed({ meds: ['A약정10mg'] })
    await c.write('person', { id: P, created_at: '2026-01-01T00:00:00Z' })
    for (const s of [a, b, c]) {
      const before = JSON.stringify(await s.select('symptom_place', {}))
      expect(await fitFirst(s, P, load)).toBe(false)
      expect(JSON.stringify(await s.select('symptom_place', {}))).toBe(before)
    }
  })

  it('사전을 못 받았으면 맞추지 않고, 한 번 맞추면 다시 맞추지 않는다', async () => {
    const s = await seed({ meds: ['A약정10mg'] })
    expect(await fitFirst(s, P, async () => null)).toBe(false)
    expect(await fitFirst(s, P, load)).toBe(true)
    expect(await fitFirst(s, P, load)).toBe(false)
  })

  it('두 폰이 함께 맞춰도 같은 말은 같은 번호', async () => {
    const [a, b] = [await seed({ meds: ['C약정5mg'] }), await seed({ meds: ['C약정5mg'] })]
    await fitFirst(a, P, load)
    localStorage.clear()
    await fitFirst(b, P, load)
    expect((await list(a)).map((r) => r.id)).toEqual((await list(b)).map((r) => r.id))
  })
})

describe('나이대(명세 v4.140): 어르신 말은 어르신 화면을 고른 사람에게', () => {
  const who = (o: Record<string, unknown>): Row => ({
    id: P,
    phone_kind: 'own',
    birth_year: 1950,
    large_text: false,
    ...o,
  })
  beforeEach(() => noteSwitches({ elder_ui: true }))

  it('고르지 않았으면 나이가 많아도 어른, 골랐으면 나이가 젊어도 어르신', () => {
    expect(bandOf(who({}))).toBe('adult')
    expect(bandOf(who({ large_text: null }))).toBe('adult')
    expect(bandOf(who({ large_text: true }))).toBe('elder')
    // 폰 저장소에서는 참이 1로 올 수 있다
    expect(bandOf(who({ large_text: 1, birth_year: 1985 }))).toBe('elder')
    expect(bandOf(who({ large_text: true, birth_year: null }))).toBe('elder')
  })

  it('아이 · 스스로 쓰지 않는 사람 · 어르신 화면이 꺼진 폰은 어르신 말이 아니다', () => {
    expect(bandOf(who({ large_text: true, phone_kind: 'child' }))).toBe('kid')
    expect(bandOf(who({ large_text: true, birth_year: 2016 }))).toBe('kid')
    expect(bandOf(who({ large_text: true, phone_kind: null }))).toBe('adult')
    expect(bandOf(who({ birth_year: null }))).toBeNull()
    noteSwitches({ elder_ui: false })
    expect(bandOf(who({ large_text: true }))).toBe('adult')
  })
})

describe('병 · 약에서 온 말', () => {
  const book = bookOf(dict)!
  it('바로 이은 말이 먼저, 없으면 나이에 맞는 묶음. 마음에 관한 말은 뺀다', () => {
    const say = (c: { name: string; id?: string }[], band: 'kid' | 'adult' | 'elder' | null) =>
      book.fromConditions(c, band).map((t) => t.word.name)
    expect(say([{ name: '병 이름 1' }], 'adult')).toEqual(['피곤함', '변비'])
    expect(say([{ name: '바뀐 이름', id: 'c0' }], 'adult')).toEqual(['피곤함', '변비'])
    expect(say([{ name: '병이름2' }], 'kid')).toEqual(['설사'])
    expect(say([{ name: '병이름2' }], 'elder')).toEqual(['졸림'])
    expect(say([{ name: '모르는 병' }], 'adult')).toEqual([])
  })
  it('그만 먹은 묶음의 약은 쓰지 않는다', async () => {
    const s = await seed({ meds: ['A약정10mg'] })
    expect((await tipsOf(s, P, dict, book)).drugs.length).toBe(2)
    await s.write('med_bundle', { id: 'b1', status: 'ended' })
    expect((await tipsOf(s, P, dict, book)).drugs).toEqual([])
    expect(firstNames(book, [], [])).toBeNull()
  })
  it('S1o 찾기: 이름 → 비슷한 말. 마음 · 급한 말도 찾으면 나온다', () => {
    expect(book.search('저려')[0]).toMatchObject({ like: '손발이 저려요', word: { name: '손 저림' } })
    expect(book.search('배')[0].word.name).toBe('배')
    expect(book.search('기분')[0].word.name).toBe('기분이 가라앉음')
    expect(book.search('설사해요')[0].word.name).toBe('설사')
    expect(book.search(' ')).toEqual([])
  })
})

describe('더하기 · 등록', () => {
  it('더한 곳은 그 밖 앞, 같은 이름은 다시 만들지 않고 숨겨 둔 곳은 다시 보인다', async () => {
    const s = await seed()
    await addPlace(s, P, '무릎')
    expect(names(await list(s)).slice(-2)).toEqual(['무릎', ETC])
    expect((await addPlace(s, P, ' 팔 다리')).id).toBe('d6')
    await s.write('symptom_place', { id: 'd3', visible: false })
    await addPlace(s, P, '목')
    expect(names(await list(s)).slice(-2)).toEqual(['목', ETC])
    expect(await s.select('symptom_place', {})).toHaveLength(9)
  })
  it('등록하면 고른 차례로 맨 앞, 나머지는 그대로. 기록 줄이 남고 자주 아픈 곳으로 읽힌다', async () => {
    const s = await seed()
    await s.write('symptom_place', { id: 'd1', important: true })
    await registerPlaces(s, P, P, ['피곤함', '손 저림', '배'])
    const now = await list(s)
    expect(names(now)).toEqual(['피곤함', '손 저림', '배', '머리', '어지러움', '목', '열', '팔·다리', ETC])
    expect(now[2].important).toBe(true)
    const msgs = await s.select('chat_message', {})
    expect(msgs[0].body).toBe('자주 아픈 곳 등록 · 피곤함 · 손 저림 · 배')
    expect(oftenOf(msgs).has('손저림')).toBe(true)
    expect(untouched(await s.select('symptom_place', {}))).toBe(false)
  })
})

const DEFS = [
  ['SC19', '일주일 동안 이런 곳을 적으셨어요\n{places}\n등록하면 맨 앞에 보여 드려요'],
  ['SC20', '적을 곳을 {n}개 더해 둘까요?\n{places}\n꼭 생긴다는 뜻은 아니에요'],
]
async function ask(s: Awaited<ReturnType<typeof seed>>) {
  for (const [code, text] of DEFS)
    await s.write('scenario_def', { id: code, code, text, priority: 5, enabled: true, buttons: ['x'] })
  await runScenarios(s, P, { placeAsks: await placeAsks(s, P, load) }, ['SC19', 'SC20'])
  return (await s.select('chat_message', {})).filter((m) => m.scenario_code)
}
const day = (n: number) => todayIso(new Date(Date.now() - n * 86_400_000))

describe('대화방에서 권하기(FR-SYT-007 · 008)', () => {
  it('7일째에, 두 번 넘게 적은 곳을 많은 차례로 세 곳까지. 마음 · 그 밖은 뺀다', async () => {
    const s = await seed()
    const put = async (place: string, days: number[]) => {
      for (const d of days) await hurt(s, `${place}${d}`, place, day(d))
    }
    await put('배', [6, 5, 1])
    await put('기분이 가라앉음', [4, 3, 2, 1])
    await put(ETC, [4, 3, 2, 1])
    await put('머리', [2])
    expect(await ask(s)).toEqual([]) // 6일째
    await put('목', [7])
    const [m] = await ask(s)
    expect(readAsk(m.body, DEFS[0][1])).toEqual({
      head: '일주일 동안 이런 곳을 적으셨어요',
      places: [{ name: '배', n: 3 }],
      note: '등록하면 맨 앞에 보여 드려요',
    })
    expect(countPlaces(await s.select('symptom_record', {}), askSince(new Date())).find((x) => x.name === '목')).toBe(
      undefined,
    )
  })

  it('나중에 할게요 → 일주일 뒤 한 번만 더. 등록했으면 다시 묻지 않는다', async () => {
    const s = await seed()
    const more = async () => {
      for (const d of [0, 1, 8]) await hurt(s, `배${day(d)}`, '배', day(d))
    }
    const turns: number[] = []
    for (let i = 0; i < 30; i++) {
      await more()
      const got = await ask(s)
      turns.push(got.length)
      for (const m of got) await s.write('chat_message', { id: m.id, state: 'answered' })
      vi.setSystemTime(new Date(Date.now() + 86_400_000))
    }
    expect([turns[0], turns[6], turns[7], turns[29]]).toEqual([1, 1, 2, 2])

    const t = await seed()
    for (const d of [0, 1, 8]) await hurt(t, `배${d}`, '배', day(d))
    await registerPlaces(t, P, P, ['배'])
    expect(await ask(t)).toEqual([])
  })

  it('새 약을 넣은 뒤에만, 목록에도 숨겨 둔 곳에도 없는 말을 두 개까지', async () => {
    const s = await seed({ meds: ['A약정10mg'] })
    await hurt(s, 'x', '배', '2026-12-26')
    expect(await ask(s)).toEqual([]) // 처음 적기 전에 넣은 약
    const add = async (id: string, meds: string[]) => {
      await s.write('med_bundle', { id, person_id: P, status: 'active', created_at: new Date().toISOString() })
      for (const m of meds) await s.write('medication', { id: `${id}-${m}`, person_id: P, bundle_id: id, name: m })
    }
    await add('b2', ['A약정10mg'])
    expect(await ask(s)).toEqual([]) // 먹던 약을 다시 받음
    vi.setSystemTime(new Date('2026-12-28T15:00:00'))
    await add('b3', ['B약정5mg'])
    await s.write('symptom_place', { id: 'h', person_id: P, name: '메스꺼움', visible: false, sort_order: 20 })
    const [m] = await ask(s)
    expect(m.subject_key).toBe('scenario:SC20:b3')
    expect(readAsk(m.body, DEFS[1][1])).toMatchObject({
      head: '적을 곳을 1개 더해 둘까요?',
      places: [{ name: '설사', n: null }],
    })
    expect((await ask(s)).length).toBe(1)
  })
})

describe('쓰던 목록 다시 맞추기(S9f)', () => {
  const book = bookOf(dict)!
  const planOf = async (s: Awaited<ReturnType<typeof seed>>) =>
    refitPlan(s, P, book, await tipsOf(s, P, dict, book), new Date('2026-12-28T12:00:00'))

  it('새 목록에 없는 옛 기본 곳만 숨기고, 쓰던 곳은 차례 그대로 앞에 둔다. 두 번째는 바꿀 것이 없다', async () => {
    const s = await seed({ meds: ['A약정10mg', 'B약정5mg'], conds: [{ name: '병 이름 1' }] })
    await addPlace(s, P, '무릎')
    await hurt(s, 'h1', '목', '2026-12-27')
    await hurt(s, 'h2', '목', '2026-12-28')
    await hurt(s, 'h3', '어지러움', '2026-12-28')
    const before = (await s.select('symptom_place', {})).length
    const plan = (await planOf(s))!
    expect(plan).toEqual({
      stay: ['머리', '배', '목', '피곤함', '열', '무릎'],
      fresh: ['변비', '메스꺼움', '설사'],
      hide: ['어지러움', '팔·다리'],
    })
    expect((await s.select('symptom_place', {})).length).toBe(before) // 보여 주기만 할 때는 쓰지 않는다
    await refit(s, P, plan)
    expect(names(await list(s))).toEqual([...plan.stay, ...plan.fresh, ETC])
    expect((await s.select('symptom_record', {})).length).toBe(3)
    expect(await planOf(s)).toBeNull()
  })
  it('중요 · 카드가 있는 곳은 남기고, 숨기거나 지운 곳은 다시 꺼내지 않는다', async () => {
    const s = await seed({ meds: ['B약정5mg'] })
    await s.write('symptom_place', { id: 'd2', important: true })
    await s.write('symptom_place', { id: 'd6', sick_card: '카드' })
    await s.write('symptom_place', { id: 'd0', visible: false })
    noteGone(P, '설사')
    const plan = (await planOf(s))!
    expect(plan.stay).toEqual(expect.arrayContaining(['어지러움', '팔·다리']))
    expect(plan.fresh).toEqual(['메스꺼움'])
    await refit(s, P, plan)
    expect(names(await list(s))).not.toContain('머리')
  })
  it('병도 약도 없으면 권하지 않는다', async () => {
    expect(await planOf(await seed())).toBeNull()
  })
  it('보여 준 뒤에 더한 곳은 숨기지 않는다', async () => {
    const s = await seed({ meds: ['B약정5mg'], conds: [{ name: '병 이름 1' }] })
    const plan = (await planOf(s))!
    await addPlace(s, P, '손목')
    await refit(s, P, plan)
    expect(names(await list(s))).toContain('손목')
  })
})
