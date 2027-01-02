// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyLarge } from '../app/elder'
import { noteSwitches } from '../app/switches'
import { keptMemo, setFamilyMemoApi } from '../data/familyMemo'
import { familyMemoDemo, type MemoDemo } from '../data/familyMemoDemo'
import { memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { KidRoom } from '../screens/KidRoom'
import { DEFAULT_LOOK, setLook } from '../ui/look'
import { makeCtx, phoneBack, renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'
import { room } from './scenarioH.kit'

/** 환자 방 가족 메모(명세 v4.160 · B4 v4.139 FM1~FM3). 시험 제목에 시나리오 ID를 둔다 */
const DAD = 'dad'
let api: MemoDemo
let who = ''
const flush = (ms = 20) => act(async () => void (await settle(ms)))
const click = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el)
    await settle(10)
  })
}
const tap = (id: string) => click(screen.getByTestId(id))
const type = (id: string, value: string) =>
  act(async () => void fireEvent.change(screen.getByTestId(id), { target: { value } }))
const text = () => document.body.textContent ?? ''
const at = () => [...document.querySelectorAll('[data-testid^="screen-"]')].map((e) => e.getAttribute('data-testid'))
const has = (id: string) => screen.queryAllByTestId(id).length > 0
const hold = (el: Element) =>
  act(async () => {
    fireEvent.contextMenu(el)
    await settle(5)
  })

beforeEach(() => {
  who = ''
  api = familyMemoDemo(() => who)
  setFamilyMemoApi(api)
})

const link = (ctx: Ctx, person: string, guardian: string, name: string, permission = 'manage') =>
  ctx.store.write('care_link', {
    id: newId(),
    person_id: person,
    guardian_id: guardian,
    guardian_name: name,
    permission,
  })
const say = (ctx: Ctx, person: string, sender: string, body: string, more: object = {}) =>
  ctx.store.write('chat_message', {
    id: newId(),
    person_id: person,
    sender_kind: sender === person ? 'person' : 'guardian',
    sender_id: sender,
    kind: 'memo',
    body,
    created_at: new Date().toISOString(),
    ...more,
  })
/** 환자 본인 폰. family면 아빠가 연결돼 있다 */
async function patient(family: boolean, seed = family) {
  const { ctx, me } = await selfCtx()
  who = me
  if (family) await link(ctx, me, DAD, '아빠')
  if (seed) api.seed(me, 'mom', DAD)
  return { ctx, me, show: async () => (renderWith(room(), ctx, me, me), await flush(40)) }
}
/** 보호자 폰: 엄마가 챙기는 하늘이(아이 폰이 있으면 F3) */
async function guardian(kind: 'own' | 'child', permission = 'manage') {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = mom
  who = mom
  const kid = await people.createOther({
    display_name: '하늘이',
    birth_year: 2016,
    relation: 'child',
    phone_kind: kind,
  })
  for (const l of await ctx.store.select('care_link', { person_id: kid }))
    await ctx.store.write('care_link', { id: l.id, permission })
  await link(ctx, kid, DAD, '아빠')
  api.seed(kid, mom, DAD)
  const no = vi.fn()
  const show = async () => {
    renderWith(kind === 'child' ? <KidRoom onBack={no} settings={no} phrases={no} /> : room(), ctx, mom, kid)
    await flush(40)
  }
  return { ctx, mom, kid, show }
}

describe('가족 메모 탭이 보이는 폰', () => {
  it('UT-FM-01(환자 혼자): 탭도 가운데 줄도 없고, 말을 길게 눌러도 창이 안 뜬다', async () => {
    const { ctx, me, show } = await patient(false)
    await say(ctx, me, me, '오늘 졸려')
    await show()
    expect(has('FM1-tab-memo')).toBe(false)
    expect(has('C2-memo-line')).toBe(false)
    await hold(screen.getByText('오늘 졸려'))
    expect(at()).not.toContain('screen-FM1h')
  })
  it('UT-FM-02(환자, 가족이 빠짐): 남은 메모가 있으면 탭이 보인다', async () => {
    const { show } = await patient(false, true)
    await show()
    expect(has('FM1-tab-memo')).toBe(true)
  })
  it('UT-FM-03(환자+가족): 대화가 먼저 열리고, 새 메모 수는 탭을 열면 사라진다', async () => {
    const { show } = await patient(true)
    await show()
    expect(screen.getByTestId('FM1-tab-talk').getAttribute('aria-current')).toBe('page')
    expect(screen.getByLabelText('새 메모 2개')).toBeTruthy()
    await tap('FM1-tab-memo')
    expect(text()).toContain('나와 연결된 가족만 봐요 · 모임에는 보이지 않아요')
    expect(has('C1-chat')).toBe(false)
    await tap('FM1-tab-talk')
    expect(has('C1-chat')).toBe(true)
    expect(screen.queryByLabelText(/새 메모/)).toBeNull()
    expect(api.calls.filter((c) => c.path.endsWith('/read'))).toHaveLength(1)
  })
  it('UT-FM-04(어르신 화면): 탭이 없고 서버도 부르지 않는다', async () => {
    const { ctx, me, show } = await patient(true)
    await ctx.store.write('person', { id: me, large_text: true })
    noteSwitches({ elder_ui: true })
    applyLarge(true)
    await show()
    expect(at().join()).toMatch(/screen-E2/)
    expect(has('FM1-tab-memo')).toBe(false)
    expect(api.calls).toHaveLength(0)
    noteSwitches({ elder_ui: false })
    setLook({ ...DEFAULT_LOOK })
  })
  it('UT-FM-05(보호자 · 아이 방 F3): 탭이 있고, 아주 아픔 카드가 뜨면 감추고 대화를 보인다', async () => {
    const { ctx, kid, mom, show } = await guardian('child')
    await show()
    await tap('FM1-tab-memo')
    expect(at()).toEqual(['screen-FM1'])
    expect(text()).toContain('하늘이와 연결된 가족만 봐요')
    const rec = newId()
    await act(async () => {
      await ctx.store.write('symptom_record', {
        id: rec,
        person_id: kid,
        place_name: '배',
        severity_word: 'c_very',
        severity: 5,
        started_at: new Date().toISOString(),
        local_date: new Date().toLocaleDateString('sv-SE'),
        entered_via: 'child_phone',
      })
      await say(ctx, kid, 'x', '하늘이가 많이 아프대요', {
        sender_kind: 'system',
        sender_id: null,
        kind: 'news',
        state: 'open',
        subject_key: `alert:risk:${rec}:${mom}`,
      })
      fireEvent(window, new Event('focus'))
      await settle(20)
    })
    if (!has('F3-ack')) {
      document.body.innerHTML = ''
      await show()
    }
    expect(has('F3-ack')).toBe(true)
    expect(has('FM1-tab-memo')).toBe(false)
    expect(has('F3-chat')).toBe(true)
  })
  it('UT-FM-06: 가운데 줄은 시각 · 제목 · 쓴 사람, 내가 쓴 것은 이름 없이. 누르면 그 메모', async () => {
    const { show } = await guardian('child')
    await show()
    const lines = screen.getAllByTestId('C2-memo-line').map((e) => e.textContent)
    expect(lines.some((l) => /^\d{1,2}:\d{2} 가족 메모 남김 · 다음 검사 전에 지킬 것 ›$/.test(l!))).toBe(true)
    expect(lines.some((l) => l!.endsWith('입맛 없을 때 잘 먹은 것 · 아빠 ›'))).toBe(true)
    await click(screen.getAllByTestId('C2-memo-line').at(-1)!)
    expect(at()).toEqual(['screen-FM3'])
    act(() => void phoneBack())
    expect(has('F3-chat')).toBe(true)
  })
  it('UT-FM-07: 대화 보관 기간이 지난 줄은 대화에 안 보이고 목록에는 있다', async () => {
    const { show } = await guardian('own')
    api.memos[2].at = new Date(Date.now() - 800 * 86_400_000).toISOString()
    await show()
    expect(text()).not.toContain('속이 울렁거릴 때')
    await tap('FM1-tab-memo')
    expect(text()).toContain('속이 울렁거릴 때')
  })
})

describe('목록 FM1', () => {
  it('UT-FM-10: 카드 차례 · 종류 이름 · 칩으로 고르기 · 고른 것이 비었을 때', async () => {
    const { show } = await guardian('own')
    await show()
    await tap('FM1-tab-memo')
    const cards = screen.getAllByTestId('FM1-post').map((e) => e.textContent!)
    expect(cards[0]).toContain('병원에서 들은 말 · 엄마')
    expect(cards[0]).toContain('댓글 2')
    expect(cards).toHaveLength(3)
    await tap('FM1-chip-topic-food')
    expect(screen.getAllByTestId('FM1-post')).toHaveLength(1)
    await tap('FM1-chip-topic-life')
    expect(text()).toContain('이 종류로 남긴 메모가 없어요')
  })
  it('UT-FM-11: 하나도 없으면 안내만(칩 없음)', async () => {
    const { show } = await guardian('own')
    api.memos = []
    await show()
    await tap('FM1-tab-memo')
    expect(has('FM1e')).toBe(true)
    expect(has('FM1-chip-topic-all')).toBe(false)
  })
  it('UT-FM-12: 연결이 없으면 안내와 다시 보기, 다시 이어지면 보인다', async () => {
    const { show } = await guardian('own')
    api.fail = 'offline'
    await show()
    await tap('FM1-tab-memo')
    expect(text()).toContain('연결되면 가족 메모가 보여요')
    api.fail = null
    await tap('FM1-retry')
    expect(screen.getAllByTestId('FM1-post')).toHaveLength(3)
  })
  it('UT-FM-13: 스무 개씩 더 보기', async () => {
    const { kid, mom, show } = await guardian('own')
    api.memos = Array.from({ length: 45 }, (_, i) => ({
      ...api.memos[0],
      person: kid,
      writer: mom,
      id: `n${i}`,
      at: new Date(Date.now() - i * 60_000).toISOString(),
    }))
    await show()
    await tap('FM1-tab-memo')
    expect(screen.getAllByTestId('FM1-post')).toHaveLength(20)
    await tap('FM1-more')
    expect(screen.getAllByTestId('FM1-post')).toHaveLength(40)
    await tap('FM1-more')
    expect(screen.getAllByTestId('FM1-post')).toHaveLength(45)
    expect(has('FM1-more')).toBe(false)
  })
})

describe('쓰기 FM2 · 길게 누르기 FM1h', () => {
  it('UT-FM-20: 빈 것을 하나씩 알려 주고, 남기면 보기로. 쓰다 만 글은 이 폰에 남는다', async () => {
    const { kid, show } = await guardian('own')
    await show()
    await tap('FM1-tab-memo')
    await tap('FM1-next')
    await tap('FM2-next')
    expect(text()).toContain('어떤 이야기인지 골라 주세요')
    await tap('FM2-chip-topic-food')
    await tap('FM2-next')
    expect(text()).toContain('제목을 적어 주세요')
    await type('FM2-title', '잘 먹은 것')
    expect(keptMemo(kid, null)?.title).toBe('잘 먹은 것')
    act(() => void phoneBack())
    await flush()
    await tap('FM1-next')
    expect((screen.getByTestId('FM2-title') as HTMLInputElement).value).toBe('잘 먹은 것')
    await type('FM2-body', '시원한 국수')
    await tap('FM2-next')
    expect(at()).toEqual(['screen-FM3'])
    expect(text()).toContain('시원한 국수')
    expect(keptMemo(kid, null)).toBeNull()
    act(() => void phoneBack())
    await flush()
    expect(screen.getAllByTestId('FM1-post')).toHaveLength(4)
  })
  it('UT-FM-21: 가족 말을 길게 누르면 창, 가족 메모로 남기기는 그 말을 옮겨 오고 대화는 그대로', async () => {
    const { ctx, kid, show } = await guardian('child')
    await say(ctx, kid, DAD, '검사 전날 금식이래')
    await show()
    await hold(screen.getByText('검사 전날 금식이래'))
    expect(at()).toContain('screen-FM1h')
    expect(document.querySelector('.fm-quote')!.textContent).toMatch(/^아빠 · \d{1,2}:\d{2}검사 전날 금식이래$/)
    await tap('FM1h-action-memo')
    expect((screen.getByTestId('FM2-body') as HTMLTextAreaElement).value).toBe('검사 전날 금식이래')
    act(() => void phoneBack())
    await flush()
    expect(text()).toContain('검사 전날 금식이래')
  })
  it('UT-FM-22: 환자가 제 말을 길게 눌러 복사', async () => {
    const { ctx, me, show } = await patient(true)
    await say(ctx, me, me, '오늘 졸려')
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }))
    await show()
    await hold(screen.getByText('오늘 졸려'))
    await tap('FM1h-action-copy')
    vi.unstubAllGlobals()
    expect(writeText).toHaveBeenCalledWith('오늘 졸려')
    expect(at()).not.toContain('screen-FM1h')
  })
  it('UT-FM-23: 동의를 거둔 환자 방은 까닭 한 줄, 글은 그대로', async () => {
    const { show } = await guardian('own')
    await show()
    await tap('FM1-tab-memo')
    await tap('FM1-next')
    await tap('FM2-chip-topic-etc')
    await type('FM2-title', '제목')
    await type('FM2-body', '내용')
    api.fail = { status: 403, code: 'FAM0020' }
    await tap('FM2-next')
    expect(text()).toContain('가족과 같이 보기를 켜야 쓸 수 있어요')
    expect((screen.getByTestId('FM2-body') as HTMLTextAreaElement).value).toBe('내용')
  })
})

describe('보기 · 댓글 FM3', () => {
  const open = async (kind: 'own' | 'child' = 'own', permission?: string) => {
    const g = await guardian(kind, permission)
    await g.show()
    await tap('FM1-tab-memo')
    return g
  }
  it('UT-FM-30: 댓글 달기 · 답글 · 공감 · 내 댓글만 지우기 · 답글 달린 것은 자리만', async () => {
    await open()
    await click(screen.getAllByTestId('FM1-post')[0])
    expect(screen.queryAllByTestId('FM3-drop')).toHaveLength(0)
    await type('FM3-composer-text', '네 알겠어요')
    await tap('FM3-composer-send')
    expect(text()).toContain('댓글 3')
    await click(screen.getAllByTestId('FM3-answer').at(-1)!)
    expect(text()).toContain('엄마에게 답글')
    await type('FM3-composer-text', '고마워')
    await tap('FM3-composer-send')
    expect(screen.getAllByTestId('FM3-comment').at(-1)!.className).toBe('reply')
    expect(screen.getAllByTestId('FM3-answer')).toHaveLength(3)
    await click(screen.getAllByTestId('FM3-like')[1])
    expect(screen.getAllByTestId('FM3-like')[1].textContent).toBe('공감 1')
    await click(screen.getAllByTestId('FM3-drop')[0])
    expect(text()).toContain('지운 댓글이에요')
  })
  it('UT-FM-31: 내 메모만 고치기 · 지우기, 지우면 목록과 가운데 줄에서 사라짐', async () => {
    await open()
    await click(screen.getAllByTestId('FM1-post')[1])
    expect(has('FM3-menu')).toBe(false)
    act(() => void phoneBack())
    await flush()
    await click(screen.getAllByTestId('FM1-post')[0])
    await tap('FM3-menu')
    await tap('FM3m-action-edit')
    expect(text()).toContain('고쳐서 남기기')
    await type('FM2-title', '고친 제목')
    await tap('FM2-next')
    expect(text()).toContain('고친 제목')
    expect(text()).toContain('· 고침')
    await tap('FM3-menu')
    await tap('FM3m-action-remove')
    expect(text()).toContain('댓글도 함께 지워지고 되돌릴 수 없어요')
    await tap('FM3x-next')
    await flush()
    expect(screen.getAllByTestId('FM1-post')).toHaveLength(2)
    await tap('FM1-tab-talk')
    expect(text()).not.toContain('고친 제목')
  })
  it('UT-FM-32: 진료 때 물어보기는 이 환자의 물어볼 것에 담긴다', async () => {
    const { ctx, kid } = await open()
    await click(screen.getAllByTestId('FM1-post')[0])
    await tap('FM3-visit')
    expect(text()).toContain('가족 메모에서 본 말')
    await type('CMG4q-body', '물은 마셔도 되나요?')
    await tap('CMG4q-next')
    expect(text()).toContain('의사에게 물어볼 것에 담았어요')
    const { SHEET_QUESTION } = await import('../data/sheetItems')
    expect((await ctx.store.select(SHEET_QUESTION, { person_id: kid }))[0].body).toBe('물은 마셔도 되나요?')
  })
  it('UT-FM-33(보기만 보호자): 메모는 쓸 수 있고 진료 때 물어보기는 없다', async () => {
    await open('own', 'view')
    expect(has('FM1-next')).toBe(true)
    await click(screen.getAllByTestId('FM1-post')[0])
    expect(has('FM3-composer-text')).toBe(true)
    expect(has('FM3-visit')).toBe(false)
  })
  it('UT-FM-34: 그사이 지워진 메모', async () => {
    await open()
    api.memos = []
    await click(screen.getAllByTestId('FM1-post')[0])
    expect(text()).toContain('지워진 메모예요')
  })
})
