// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noteSwitches } from '../app/switches'
import { DrugDict } from '../data/drugDict'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { PlaceList, SymptomRecord } from '../screens/Body'
import { ChatRoom } from '../screens/ChatRoom'
import { ElderSick } from '../screens/ElderSick'
import { KidShell } from '../screens/Kid'
import { KidRoom } from '../screens/KidRoom'
import { PLACE_DICT } from './placeDict'
import { OFF, renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 아픈 곳 고르기(명세 v4.110): S1 · S1o · S9 · S9w · S9e · C2w · S9r · C2d · C2m · K5 · E3 */
const dict = vi.hoisted(() => ({ now: null as unknown }))
vi.mock('../data/drugDictStore', async (orig) => ({
  ...(await orig<typeof import('../data/drugDictStore')>()),
  loadDict: async () => dict.now,
}))

const flush = (ms = 40) => act(async () => void (await settle(ms)))
const tap = async (t: string | Element) => {
  await act(async () => void fireEvent.click(typeof t === 'string' ? screen.getByTestId(t) : t))
  await flush()
}
const type = async (text: string) => {
  await act(async () => void fireEvent.change(screen.getByLabelText('불편한 곳'), { target: { value: text } }))
}
const btn = (name: string | RegExp) => screen.getByRole('button', { name })
const tiles = () => within(screen.getByRole('group', { name: '어디' })).getAllByRole('button')
const texts = (els: Element[]) => els.map((e) => e.textContent)
const places = async (ctx: Ctx, person: string) =>
  (await ctx.store.select('symptom_place', { person_id: person })).filter((r) => !r.deleted_at)
const day = (n: number) => todayIso(new Date(Date.now() - n * 86_400_000))

let ctx: Ctx
let me: string
beforeEach(async () => {
  localStorage.clear()
  dict.now = new DrugDict(PLACE_DICT)
  noteSwitches({ place_pick: true })
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 14, 5) })
  ;({ ctx, me } = await selfCtx())
})
afterEach(() => vi.useRealTimers())

async function ill(person: string, meds: string[], conds: string[] = []) {
  await ctx.store.write('person', {
    id: person,
    created_at: new Date(Date.now() - 86_400_000).toISOString(),
    conditions: JSON.stringify(conds.map((name) => ({ name }))),
  })
  const bundle_id = newId()
  const at = new Date(Date.now() - 3600_000).toISOString()
  await ctx.store.write('med_bundle', {
    id: bundle_id,
    person_id: person,
    name: '약',
    status: 'active',
    created_at: at,
  })
  for (const name of meds) await ctx.store.write('medication', { id: newId(), person_id: person, bundle_id, name })
}
async function hurt(person: string, name: string, days: number[]) {
  for (const d of days)
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: person,
      place_name: name,
      local_date: day(d),
      started_at: `${day(d)}T01:00:00.000Z`,
      created_at: `${day(d)}T01:00:00.000Z`,
      entered_by: person,
    })
}
/** 서버가 내려 주는 SC19 · SC20 */
async function defs() {
  const row = (code: string, text: string, buttons: [string, string][]) =>
    ctx.store.write('scenario_def', {
      id: code,
      code,
      text,
      priority: 5,
      enabled: true,
      bypass_quiet: false,
      buttons: buttons.map(([label, action]) => ({ label, action })),
    })
  await row('SC19', '일주일 동안 이런 곳을 적으셨어요\n{places}\n자주 아픈 곳으로 등록하면 맨 앞에 보여 드려요', [
    ['등록하기', 'register_places'],
    ['골라서 등록', 'pick_places'],
    ['나중에 할게요', 'later'],
  ])
  await row('SC20', '적을 곳을 {n}개 더해 둘까요?\n{places}\n꼭 생긴다는 뜻은 아니에요', [
    ['더하기', 'add_places'],
    ['괜찮아요', 'hide_places'],
  ])
}

const s1 = async (person = me) => {
  const editList = vi.fn()
  const onBack = vi.fn()
  renderWith(<SymptomRecord onBack={onBack} onImportant={vi.fn()} editList={editList} />, ctx, me, person)
  await flush()
  return { editList, onBack }
}

describe('S1 처음 적을 때', () => {
  it('병과 약에 맞춘 목록과 안내 한 줄, 왜 이 곳인가요(약 이름은 안 적음)', async () => {
    await ill(me, ['A약정10mg', 'B약정5mg'], ['병 이름 1'])
    await s1()
    expect(texts(tiles())).toEqual(['머리', '배', '열', '피곤함', '변비', '메스꺼움', '설사', '그 밖 ›'])
    await tap(btn('왜 이 곳인가요? ›'))
    const why = screen.getByTestId('screen-S9w').textContent!
    expect(why).toContain('머리 · 배 · 열누구에게나 보여 드려요')
    expect(why).toContain('피곤함 · 변비병 이름 1이 있는 사람들이')
    expect(why).toContain('메스꺼움 · 설사넣으신 약의')
    expect(why).toContain('약이나 병 때문인지는 다나가 알 수 없어요')
    expect(why).not.toContain('A약')
  })

  it('두 번째로 열면 안내 줄이 없고 목록은 그대로', async () => {
    await ill(me, ['A약정10mg'])
    await s1()
    expect(screen.getByTestId('S1-tip')).toBeTruthy()
    const before = texts(tiles())
    document.body.innerHTML = ''
    await s1()
    expect(screen.queryByTestId('S1-tip')).toBeNull()
    expect(texts(tiles())).toEqual(before)
  })

  it('스위치가 꺼져 있으면 목록도 그 밖도 지금 그대로', async () => {
    noteSwitches({ place_pick: false })
    await ill(me, ['A약정10mg'], ['병 이름 1'])
    await s1()
    expect(texts(tiles())).toEqual(['머리', '배', '어지러움', '목', '피곤함', '열', '팔·다리', '그 밖'])
    await tap(btn('그 밖'))
    expect(btn('그 밖').getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByTestId('screen-S1o')).toBeNull()
  })

  it('S1o: 비슷한 말로 찾아 적으면 그 밖 앞에 골라진 채, 기록하면 목록에 남는다', async () => {
    await s1()
    await tap('S1-etc')
    expect(screen.getByTestId('S1o-ok').matches(OFF)).toBe(true)
    await type('저려')
    expect(texts(screen.getAllByTestId('S1o-result'))).toEqual([
      '손 저림비슷한 말 · 손발이 저려요',
      "적은 대로 쓰기 '저려'목록에 없어도 그대로 남아요",
    ])
    await tap(screen.getAllByTestId('S1o-result')[0])
    await tap('S1o-ok')
    expect(texts(tiles()).slice(-2)).toEqual(['손 저림', '그 밖 ›'])
    expect(btn('손 저림').getAttribute('aria-pressed')).toBe('true')
    expect(await places(ctx, me)).toHaveLength(8) // 아직 저장 전
    await tap(btn(/^3심함/))
    await tap(btn('기록하기'))
    const row = (await places(ctx, me)).find((p) => p.name === '손 저림')!
    expect(row.visible).toBe(true)
    expect((await ctx.store.select('symptom_record', {}))[0]).toMatchObject({ place_id: row.id, place_name: '손 저림' })
  })

  it('곳이 많아도 두 줄(여덟 칸)까지만. 중요 증상은 남고, 나머지는 그 밖 ›에서 고르면 칸에 보인다(희성님 12/28)', async () => {
    for (const [i, name] of ['무릎', '허리', '손목'].entries())
      await ctx.store.write('symptom_place', {
        id: newId(),
        person_id: me,
        name,
        sort_order: 20 + i,
        visible: true,
        important: name === '손목',
      })
    await s1()
    const first = ['머리', '배', '어지러움', '목', '피곤함', '열']
    expect(texts(tiles())).toEqual([...first, '손목 · 중요', '그 밖 ›'])
    await tap('S1-etc')
    expect(texts(screen.getAllByTestId('S1o-result')).map((t) => t!.replace('지금 목록에 있어요', ''))).toEqual([
      '팔·다리',
      '무릎',
      '허리',
    ])
    await tap(screen.getAllByTestId('S1o-result')[1])
    await tap('S1o-ok')
    expect(texts(tiles())).toEqual([...first.slice(0, 5), '무릎', '손목 · 중요', '그 밖 ›'])
    expect(btn('무릎').getAttribute('aria-pressed')).toBe('true')
    await tap(btn('머리'))
    expect(texts(tiles())).toContain('무릎')
    expect((await places(ctx, me)).filter((p) => p.visible !== false)).toHaveLength(11) // 목록은 그대로
  })

  it('S1o: 다음에도 보이기를 끄면 이번 기록에만. 있는 이름은 새로 만들지 않는다', async () => {
    await s1()
    await tap('S1-etc')
    await type('무릎 뒤')
    await tap(screen.getAllByTestId('S1o-result')[0])
    await tap('S1o-keep')
    await tap('S1o-ok')
    await tap(btn(/^3심함/))
    await tap(btn('기록하기'))
    expect((await places(ctx, me)).find((p) => p.name === '무릎 뒤')?.visible).toBe(false)
    document.body.innerHTML = ''
    await s1()
    expect(texts(tiles())).not.toContain('무릎 뒤')
    await tap('S1-etc')
    await type('팔다리')
    expect(screen.getAllByTestId('S1o-result')).toHaveLength(1)
    await tap(screen.getAllByTestId('S1o-result')[0])
    await tap('S1o-ok')
    expect(btn('팔·다리').getAttribute('aria-pressed')).toBe('true')
    expect(await places(ctx, me)).toHaveLength(9)
  })
})

describe('S9 아픈 곳 목록', () => {
  const list = async (person = me) => {
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, me, person)
    await flush()
  }
  const names = () => texts(screen.getAllByTestId('S9-name')).map((t) => t!.replace('›', ''))

  it('더해 볼 만한 곳을 누르면 맨 뒤에 더해지고, 숨기면 숨겨 둔 곳으로', async () => {
    await ill(me, ['B약정5mg'])
    await list()
    expect(names()).toEqual(['머리', '배', '어지러움', '목', '피곤함', '열', '팔·다리'])
    expect(texts(screen.getAllByTestId('S9-more'))).toEqual(['＋ 설사', '＋ 메스꺼움'])
    await tap(screen.getAllByTestId('S9-more')[0])
    expect(names().at(-1)).toBe('설사')
    await tap(screen.getAllByTestId('S9-name')[0])
    await tap('S9e-visible')
    await tap(within(screen.getByTestId('screen-S9e')).getByLabelText('닫기'))
    expect(names()[0]).toBe('배')
    expect(screen.getByTestId('S9-hidden').textContent).toContain('머리')
  })

  it('S9f: 기록이 있는 사람도 바뀔 것을 먼저 보고 눌러야 목록이 새로 맞춰진다', async () => {
    await ill(me, ['B약정5mg'], ['병 이름 1'])
    await hurt(me, '머리', [3])
    await list()
    const old = names()
    await tap('S9-refit')
    const sheet = screen.getByTestId('screen-S9f').textContent!
    expect(sheet).toContain('새로 보여요')
    expect(sheet).toContain('숨겨 둔 곳으로 가요')
    await tap('S9f-no')
    expect(names()).toEqual(old)
    await tap('S9-refit')
    await tap('S9f-ok')
    expect(names()).not.toEqual(old)
    expect(names()).toContain('변비')
    expect(screen.queryByTestId('S9-refit')).toBeNull()
    expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1)
  })

  it('화살표와 위 · 아래 단추로 차례를 바꾼다. 중요 · 지우기', async () => {
    await list()
    await act(async () => void fireEvent.keyDown(screen.getAllByTestId('S9-grip')[1], { key: 'ArrowUp' }))
    await flush()
    expect(names().slice(0, 3)).toEqual(['배', '머리', '어지러움'])
    await tap(btn('배 아래로'))
    expect(names().slice(0, 3)).toEqual(['머리', '배', '어지러움'])
    await tap(screen.getAllByTestId('S9-name')[0])
    expect(screen.getByTestId('S9e-important').getAttribute('aria-checked')).toBe('false')
    await tap('S9e-important')
    expect(names()[0]).toBe('머리중요 증상')
    await tap('S9e-delete')
    await tap('S9e-delete-ok')
    expect(names()[0]).toBe('배')
  })

  it('보기만인 보호자는 바꿀 수 없다', async () => {
    await ctx.store.write('care_link', { id: 'l', person_id: 'p2', guardian_id: me, permission: 'view' })
    await ctx.store.write('person', { id: 'p2', display_name: '하늘' })
    await ctx.store.write('symptom_place', { id: 'x', person_id: 'p2', name: '배', sort_order: 0, visible: true })
    await ill('p2', ['B약정5mg'], ['병 이름 1'])
    await hurt('p2', '배', [3])
    await list('p2')
    expect(screen.getByTestId('S9-readonly').textContent).toBe('보기만이라 바꿀 수 없어요')
    expect(screen.getByTestId('S9-add').matches(OFF)).toBe(true)
    // 바뀔 곳이 있어 줄은 보여도 누를 수 없다
    expect(screen.getByTestId('S9-refit').matches(OFF)).toBe(true)
    await tap('S9-refit')
    expect(screen.queryByTestId('screen-S9f')).toBeNull()
  })
})

describe('대화방에서 권하기', () => {
  const room = async (person = me) => {
    const go = vi.fn()
    renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={go} />, ctx, me, person)
    await flush(80)
    return go
  }
  const week = async (person = me) => {
    await hurt(person, '머리', [8, 1])
    await hurt(person, '배', [5, 4, 2, 0])
    await hurt(person, '손 저림', [3, 2, 1])
    await defs()
  }

  it('C2w → 등록하기 → C2d 기록 줄과 목록 고치기. 다시 열어도 묻지 않는다', async () => {
    await week()
    const go = await room()
    const ask = screen.getByTestId('C2w-ask')
    expect(texts([...ask.querySelectorAll('dl > div')])).toEqual(['배4번', '손 저림3번'])
    await tap(btn('등록하기'))
    expect(screen.getByTestId('C2-record-line').textContent).toContain('자주 아픈 곳 등록 · 배 · 손 저림')
    expect(screen.getByText('등록해 뒀어요. 다음에 적을 때 맨 앞에 보여 드릴게요')).toBeTruthy()
    await tap('C2d-edit')
    expect(go).toHaveBeenCalledWith('places')
    const rows = (await places(ctx, me)).sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
    expect(rows.slice(0, 3).map((r) => r.name)).toEqual(['배', '손 저림', '머리'])
    expect((await ctx.store.select('chat_message', { scenario_code: 'SC19' })).length).toBe(1)
  })

  it('S9r: 두 번 넘게 적은 곳은 골라진 채, 하나도 없으면 단추가 꺼진다', async () => {
    await week()
    await room()
    await tap(btn('골라서 등록'))
    expect(screen.getAllByTestId('S9r-place').map((b) => [b.textContent, b.getAttribute('aria-checked')])).toEqual([
      ['✓배일주일에 4번', 'true'],
      ['✓손 저림일주일에 3번', 'true'],
      ['머리일주일에 1번', 'false'],
    ])
    await tap(screen.getAllByTestId('S9r-place')[0])
    await tap(screen.getAllByTestId('S9r-place')[1])
    expect(screen.getByTestId('S9r-ok').matches(OFF)).toBe(true)
    await tap(screen.getAllByTestId('S9r-place')[2])
    expect(screen.getByTestId('S9r-ok').textContent).toBe('1곳 등록하기')
    await tap('S9r-ok')
    expect(screen.getByTestId('C2-record-line').textContent).toContain('자주 아픈 곳 등록 · 머리')
  })

  it('나중에 할게요는 닫기만. 스위치가 꺼지면 묻지 않는다', async () => {
    await week()
    noteSwitches({ place_pick: false })
    await room()
    expect(screen.queryByTestId('C2w-ask')).toBeNull()
    document.body.innerHTML = ''
    noteSwitches({ place_pick: true })
    await room()
    await tap(btn('나중에 할게요'))
    expect((await ctx.store.select('chat_message', { scenario_code: 'SC19' }))[0].state).toBe('answered')
    expect(screen.queryByRole('button', { name: '등록하기' })).toBeNull()
    expect(await places(ctx, me)).toHaveLength(8)
  })

  it('C2m: 새 약 뒤 괜찮아요를 누른 말은 숨겨 둔 곳으로', async () => {
    await hurt(me, '배', [2])
    await defs()
    await ill(me, ['B약정5mg'])
    await room()
    expect(screen.getByTestId('C2m-ask').textContent).toContain('적을 곳을 2개 더해 둘까요?')
    expect(screen.getByTestId('C2m-ask').textContent).not.toContain('B약')
    await tap(btn('괜찮아요'))
    const rows = await places(ctx, me)
    expect(rows.filter((r) => !r.visible).map((r) => r.name)).toEqual(['설사', '메스꺼움'])
  })

  it('아이 방: 아이 폰에는 없고 대신 적는 보호자가 열 때 묻는다', async () => {
    const people = memoryPeople(ctx.store, ctx.me)
    const kid = await people.createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    await week(kid)
    renderWith(<KidRoom onBack={vi.fn()} settings={vi.fn()} phrases={vi.fn()} places={vi.fn()} />, ctx, me, kid)
    await flush(80)
    await tap(btn('등록하기'))
    expect(screen.getByTestId('C2-record-line').textContent).toContain('자주 아픈 곳 등록 · 배 · 손 저림')
    expect(screen.getByTestId('C2d-edit')).toBeTruthy()
  })
})

describe('아이 폰 · 어르신 폰', () => {
  it('K5: 같은 목록을 아이 말로, 기록에는 어른 말. 다른 곳은 바로 K6', async () => {
    const people = memoryPeople(ctx.store, ctx.me)
    const kid = await people.createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    localStorage.setItem('dana.kidIntro', JSON.stringify({ p: kid, v: '1' }))
    renderWith(<KidShell />, ctx, kid)
    await flush()
    await tap(btn(/아파요/))
    const cards = [...document.querySelectorAll('.kid-pick .btn')]
    expect(texts(cards)).toEqual(['머리', '배', '어지러움', '목', '피곤해요', '열이 나요', '팔·다리', '다른 곳'])
    await tap(cards[4])
    await tap('K6-ok')
    expect((await ctx.store.select('symptom_record', { person_id: kid }))[0].place_name).toBe('피곤함')
  })

  it('E3: 처음 열면 맞춘 목록, 그 밖은 바로 E4', async () => {
    await ill(me, ['C약정5mg'])
    renderWith(<ElderSick onBack={vi.fn()} onHome={vi.fn()} editList={vi.fn()} phones={vi.fn()} />, ctx, me, me)
    await flush()
    expect(texts(screen.getAllByTestId('E3-place'))).toEqual([
      '머리',
      '배',
      '열',
      '졸림',
      '메스꺼움',
      '어지러움',
      '피곤함',
      '그 밖',
    ])
    await tap(screen.getAllByTestId('E3-place')[7])
    expect(screen.getByTestId('screen-E4')).toBeTruthy()
  })
})
