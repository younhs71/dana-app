// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fx from '../../../tests/fixtures/community_ops.json'
import lists from '../../../tests/fixtures/community.json'
import { Shell } from '../../shell/Shell'

/** 모임 운영 화면(COM-5): CMAH · CMA5 · CMA2 · CMA1 · CMA4 · CMA6 · CMA7. 규칙은 서버 시험이 본다 */
type Call = { url: string; method: string; body: Record<string, unknown> | null }
let calls: Call[] = []
let checks: Record<string, unknown>[] = []
const answer = (url: string): unknown => {
  if (url === '/me') return { alias: '운영자 A', role: 'ops', role_word: '기술운영' }
  if (/\/messages|\/say/.test(url)) return fx.words
  if (/\/rooms\/[^/]+\/case$/.test(url)) return { case_id: 'k1' }
  if (/\/checks\//.test(url)) return fx.watch
  if (/\/rooms\/[^/]+\/(pause|ok)$|watch/.test(url)) return { ...fx.watch, checks }
  if (/\/cases\/[^/]+$/.test(url)) return fx.case
  if (/cases/.test(url)) return fx.cases
  if (/today|stage/.test(url)) return fx.today
  if (/notices|questions/.test(url)) return { id: 'n4', ...fx.notices }
  if (/posts|picked/.test(url)) return fx.posts
  if (/stickers|packs/.test(url)) return fx.stickers
  if (/names/.test(url)) return fx.names
  if (/community\/(groups|rooms|requests)/.test(url)) return fx.groups
  return lists.lists
}
beforeEach(() => {
  calls = []
  checks = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(input).replace('/admin/api', '')
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null })
    return Promise.resolve(new Response(JSON.stringify(answer(url)), { status: 200 }))
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const open = (path: string) => {
  window.history.replaceState(null, '', path)
  render(<Shell />)
}
const sent = () => calls.filter((c) => c.method !== 'GET').at(-1)
const button = (name: string | RegExp, at: HTMLElement = document.body) => within(at).getByRole('button', { name })
const press = (name: string | RegExp, at?: HTMLElement) => fireEvent.click(button(name, at))
const why = (text: string, at: HTMLElement = document.body) =>
  fireEvent.change(within(at).getByLabelText('이유 (필수)'), { target: { value: text } })

describe('모임 운영', () => {
  it('UT-CMAH-01 메뉴에서 운영 한 장이 먼저 열리고, 단계 올리기는 법률 검토와 이유가 있어야 눌린다', async () => {
    open('/')
    fireEvent.click(await screen.findByRole('link', { name: /모임/ }))
    await screen.findByText('살펴볼 신호 3건')
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toHaveLength(9)
    expect(document.body.textContent).toContain('가입자 132명 / 기준 10,000명')
    press('2단계로 올리기')
    const stage = screen.getByLabelText('지금 단계')
    const go = () => within(stage).getAllByRole('button', { name: '2단계로 올리기' }).at(-1) as HTMLButtonElement
    why('사람이 늘어서', stage)
    expect(go().disabled).toBe(true)
    fireEvent.click(within(stage).getByRole('checkbox'))
    fireEvent.click(go())
    await screen.findByText(/7일 뒤에 바뀌어요/)
    expect(sent()).toMatchObject({ url: '/community/stage', body: { to: 2, reason: '사람이 늘어서', legal: true } })
  })

  it('UT-CMA2-01 대화는 단추를 눌러야 받고, 한마디와 검토로 넘기기를 한다', async () => {
    open('/community/watch/r1')
    await screen.findByText('H-031', { exact: false })
    expect(calls.some((c) => c.url.includes('/messages'))).toBe(false)
    press('대화 보기')
    await screen.findByText('첫 입원 때 뭘 챙기셨어요?')
    fireEvent.change(screen.getByLabelText(/이름으로 한마디/), { target: { value: '도와드릴까요?' } })
    press('보내기')
    await screen.findByText('보냈어요.')
    expect(sent()).toMatchObject({ url: '/community/rooms/r1/say', body: { text: '도와드릴까요?' } })
    const said = screen.getByText('쪽지 주시면 싸게 드려요').closest('li')!
    press('검토로 넘기기', said)
    press('판매가 의심됨', said)
    press('이 말을 검토로', said)
    await screen.findByText(/신고된 말 1개 중/)
    expect(window.location.pathname).toBe('/community/cases/k1')
  })

  it('자동 점검을 켜면 안 본 보고가 보이고, 봤어요를 누르면 사라진다', async () => {
    const at = '2026-12-27T09:00:00+09:00'
    checks = [{ id: 'c1', room_id: 'r1', from: at, to: at, summary: '입원 준비 이야기가 많았어요', worry: 1 }]
    open('/community/watch')
    await screen.findByText('자동 점검 보고')
    expect(document.body.textContent).toContain('입원 준비 이야기가 많았어요 · 걱정되는 말 1개')
    press('봤어요')
    await screen.findByText('본 것으로 했어요.')
    expect(sent()?.url).toBe('/community/checks/c1/seen')
    expect(screen.queryByText('자동 점검 보고')).toBeNull()
  })

  it('대화방을 멈추려면 이유가 있어야 한다', async () => {
    open('/community/watch/r1')
    await screen.findByText('H-031', { exact: false })
    expect((button('대화방 잠깐 멈춤') as HTMLButtonElement).disabled).toBe(true)
    why('다툼')
    press('대화방 잠깐 멈춤')
    await screen.findByText('모두 읽기만 할 수 있어요.')
    expect(sent()).toMatchObject({ url: '/community/rooms/r1/pause', body: { on: true, reason: '다툼' } })
  })

  it('UT-CMA1-01 내보내기는 본인에게 보일 까닭과 이유를, 다시 못 들어오게는 확인한 것까지 있어야 한다', async () => {
    open('/community/cases/k1')
    const box = await screen.findByLabelText('고른 건')
    await within(box).findByText('어떻게 할까요?')
    fireEvent.click(within(box).getByLabelText('다시 못 들어오게'))
    why('판매 글을 세 번 올림', box)
    const go = button('다시 못 들어오게', box) as HTMLButtonElement
    expect(go.disabled).toBe(true)
    fireEvent.click(within(box).getByLabelText('판매'))
    expect(go.disabled).toBe(false)
    fireEvent.change(within(box).getByLabelText('본인에게 보이는 까닭'), { target: { value: '' } })
    expect(go.disabled).toBe(true)
    fireEvent.click(within(box).getByLabelText('내보내기 · 30일'))
    fireEvent.change(within(box).getByLabelText('본인에게 보이는 까닭'), { target: { value: 'sell' } })
    press('내보내기 · 30일', box)
    await screen.findByText('내보냈어요.')
    expect(calls.find((c) => c.url.endsWith('/decide'))?.body).toEqual({
      result: 'remove',
      shown: 'sell',
      ban: null,
      reason: '판매 글을 세 번 올림',
    })
  })

  it('UT-CMA5-01 요청받은 병의 모임을 열고, 대화방 한도를 바꾼다', async () => {
    open('/community/groups')
    await screen.findByText('[병 이름 5]')
    fireEvent.click(screen.getByText('요청이 많음'))
    press('[병 이름 5] 모임 열기')
    await screen.findByText('두 모임을 열었어요.')
    expect(sent()).toMatchObject({ url: '/community/requests/c5/open', body: { reason: '요청이 많음' } })
    press('[큰 묶음 1] 환우 가족 모임')
    const room = screen.getByText(/대화방 1 ·/).closest('details')!
    fireEvent.change(within(room).getByLabelText('모두 한도'), { target: { value: '' } })
    fireEvent.change(within(room).getByLabelText('30일 안에 온 사람 한도'), { target: { value: '0' } })
    why('제한 없이', room)
    press('한도 바꾸기', room)
    await screen.findByText('바꿨어요.')
    expect(sent()).toMatchObject({ url: '/community/rooms/r1', body: { active_max: 0, total_max: null } })
  })

  it('UT-CMA4-01 안내를 저장하고 올린다. 오늘의 질문은 차례를 바꾼다', async () => {
    open('/community/notices')
    press(await screen.findByText('1월 1일 새벽 점검 안내').then((e) => e.textContent!))
    const edit = screen.getByLabelText('안내 쓰기')
    fireEvent.change(within(edit).getByLabelText('내용'), { target: { value: '2시부터 쉬어요' } })
    press('폰에서 미리 보기', edit)
    expect(within(edit).getByLabelText('폰에서 보이는 글').textContent).toContain('2시부터 쉬어요')
    press('올리기', edit)
    await screen.findByText('올렸어요.')
    const done = calls.filter((c) => c.method !== 'GET')
    expect(done.map((c) => [c.method, c.url])).toEqual([
      ['PUT', '/community/notices/n4'],
      ['POST', '/community/notices/n4/up'],
    ])
    expect(done[0].body).toMatchObject({ body: '2시부터 쉬어요', scope: 'all' })
    press('요즘 힘이 된 말은 무엇인가요? 아래로')
    await screen.findByText('바꿨어요.')
    expect(sent()).toMatchObject({ url: '/community/questions/q1/move', body: { up: false } })
  })

  it('UT-CMA6-01 고른 글을 맨 위에 올리고 차례를 바꾼다', async () => {
    open('/community/picked')
    press((await screen.findByText('학교에 병을 어떻게 알렸는지')).textContent!)
    press('맨 위에 올리기')
    await screen.findByText('맨 위에 올렸어요.')
    expect(sent()).toMatchObject({ url: '/community/boards/b1/picked', body: { posts: ['p1', 'p2', 'p3'] } })
    press('약 먹기 싫어할 때 해 본 것 위로')
    await screen.findByText('차례를 바꿨어요.')
    expect(sent()?.body).toEqual({ posts: ['p2', 'p1'] })
  })

  it('UT-CMA7-01 보내온 이름을 있는 병에 잇고, 이모티콘을 숨기고 옮긴다', async () => {
    open('/community/stickers')
    fireEvent.change(await screen.findByLabelText('[적은 병 이름 1] 이을 병'), { target: { value: 'c1' } })
    press('[적은 병 이름 1] 잇기')
    await screen.findByText(/이었어요/)
    expect(sent()).toMatchObject({ url: '/community/names/tie', body: { key: 'a', condition_id: 'c1' } })
    press('토닥토닥 숨기기')
    await screen.findByText('바꿨어요.')
    expect(sent()).toMatchObject({ url: '/community/stickers/s1', body: { name: '토닥토닥', published: false } })
  })
})
