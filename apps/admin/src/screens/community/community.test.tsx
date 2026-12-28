// @vitest-environment jsdom
// UT-CMA3-01 · UT-CMA8-01 · UT-CMA8-02(화면 쪽): 병 목록 고치기 · 합치기 · 모임 열기 · 스위치 · 시험해 보기
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fx from '../../../tests/fixtures/community.json'
import { Shell } from '../../shell/Shell'

type Call = { url: string; method: string; body: Record<string, unknown> | null }

function server(over: (c: Call) => unknown = () => undefined) {
  const calls: Call[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const c = {
      url: String(input).replace('/admin/api', ''),
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : null,
    }
    calls.push(c)
    const body =
      over(c) ??
      (c.url === '/me'
        ? { alias: '운영자 A', role: 'ops', role_word: '기술운영' }
        : /guard|words|settings/.test(c.url)
          ? fx.guard
          : fx.lists)
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
  })
  return calls
}
const at = (path: string) => window.history.replaceState(null, '', path)
const last = (calls: Call[]) => calls[calls.length - 1]

describe('모임 화면(COM-1)', () => {
  // 새 크롬은 scrollIntoView가 Promise를 돌려준다. 이것이 effect의 치우기로 넘어가면 화면이 하얘진다
  beforeEach(() => {
    Element.prototype.scrollIntoView = (() => Promise.resolve()) as never
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('UT-CMA3-01 병 이름을 고치고 숨기고 합친다', async () => {
    const calls = server()
    at('/community')
    render(<Shell />)
    fireEvent.click(await screen.findByRole('button', { name: '[병 이름 1]' }))
    const edit = screen.getByLabelText('고치기')
    fireEvent.change(within(edit).getByLabelText('병 이름'), { target: { value: '[새 이름 1]' } })
    fireEvent.change(within(edit).getByLabelText(/찾는 말/), { target: { value: '[별명 1], , [별명 9]' } })
    fireEvent.click(within(edit).getByText('저장'))
    await screen.findByText(/저장했어요/)
    expect(last(calls)).toMatchObject({
      url: '/community/conditions/c1',
      method: 'PUT',
      body: { name: '[새 이름 1]', aliases: ['[별명 1]', '[별명 9]'], group_ids: ['g1', 'g2'], published: true },
    })
    // 합치기는 까닭을 적어야 눌린다
    fireEvent.change(within(edit).getByLabelText('다른 병 이름과 합치기'), { target: { value: 'c2' } })
    const merge = within(edit).getByRole('button', { name: '합치기' }) as HTMLButtonElement
    expect(merge.disabled).toBe(true)
    fireEvent.click(within(edit).getByText('같은 병'))
    fireEvent.click(merge)
    await screen.findByText('합쳤어요.')
    expect(last(calls)).toMatchObject({
      url: '/community/conditions/c1/merge',
      body: { into: 'c2', reason: '같은 병' },
    })
  })

  it('찾기는 찾는 말로도 되고, 합친 병은 고칠 수 없다', async () => {
    server()
    at('/community')
    render(<Shell />)
    await screen.findByRole('button', { name: '[병 이름 1]' })
    expect(screen.queryByRole('button', { name: '[옛 병 이름]' })).toBeNull()
    fireEvent.change(screen.getByLabelText('병 이름 · 찾는 말로 찾기'), { target: { value: '별명2' } })
    expect(screen.queryByRole('button', { name: '[병 이름 1]' })).toBeNull()
    expect(screen.getByRole('button', { name: '[병 이름 2]' })).toBeTruthy()
  })

  it('모임이 보일 병: 묶음을 한꺼번에 넣고 두 모임을 연다', async () => {
    const calls = server()
    at('/community')
    render(<Shell />)
    fireEvent.click(await screen.findByRole('button', { name: '모임이 보일 병' }))
    fireEvent.click(screen.getByRole('button', { name: '[큰 묶음 2]' }))
    fireEvent.change(screen.getByLabelText('묶음의 병을 한꺼번에 넣기'), { target: { value: 'g1' } })
    expect(screen.getByText('보일 병 2개')).toBeTruthy()
    // 저장하기 전에는 열 수 없다
    expect(screen.queryByText('환우 모임 · 환우 가족 모임 열기')).toBeNull()
    fireEvent.click(screen.getByText('저장'))
    await screen.findByText('저장했어요.')
    expect(last(calls).body?.conditions).toHaveLength(2)
    fireEvent.click(screen.getByText('시범 모임'))
    fireEvent.click(screen.getByText('환우 모임 · 환우 가족 모임 열기'))
    await screen.findByText('두 모임을 열었어요.')
    expect(last(calls)).toMatchObject({
      url: '/community/boards/b2/open',
      body: { reason: '시범 모임', kinds: ['patient', 'family'] },
    })
  })

  it('csv는 무엇이 더해지는지 먼저 보여 준다', async () => {
    const result = { rows: 3, groups: 1, conditions: 2, links: 3, aliases: 4, boards: 1 }
    const calls = server((c) => (c.url.endsWith('/import') ? { result, ...fx.lists } : undefined))
    at('/community')
    render(<Shell />)
    fireEvent.click(await screen.findByText('csv 올리기'))
    const f = new File(['나이대,구분'], 'a.csv', { type: 'text/csv' })
    fireEvent.change(screen.getByLabelText('csv 파일'), { target: { files: [f] } })
    await screen.findByText(/3줄을 읽었어요. 새 묶음 1개/)
    expect(last(calls).body).toEqual({ csv: '나이대,구분', dry_run: true })
    fireEvent.click(screen.getByText('더하기'))
    await screen.findByText('올렸어요.')
    expect(last(calls).body?.dry_run).toBe(false)
  })

  it('UT-CMA3-02 쓰임 · 등급 · 넓은 말 · 공식 글 주소는 고칠 때만 보인다', async () => {
    const calls = server()
    at('/community')
    render(<Shell />)
    await screen.findByRole('button', { name: '[병 이름 1]' })
    expect(screen.queryByLabelText(/넓은 말/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '[병 이름 1]' }))
    fireEvent.change(screen.getByLabelText(/넓은 말/), { target: { value: '[넓은 말]' } })
    fireEvent.change(screen.getByLabelText(/등급/), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText(/^쓰임/), { target: { value: 'search' } })
    fireEvent.change(screen.getByLabelText(/공식 글 주소/), { target: { value: 'https://example.org' } })
    fireEvent.click(screen.getByText('이대로 저장'))
    await screen.findByText(/저장했어요/)
    expect(last(calls).body).toMatchObject({
      broad: ['[넓은 말]'],
      grade: 2,
      usage: 'search',
      official_url: 'https://example.org',
    })
  })

  it('찾기 전용 이름은 따로 골라서 본다', async () => {
    const conditions = fx.lists.conditions.map((c) => (c.id === 'c2' ? { ...c, usage: 'search' } : c))
    server((c) => (c.url === '/community/conditions' ? { ...fx.lists, conditions } : undefined))
    at('/community')
    render(<Shell />)
    await screen.findByRole('button', { name: '[병 이름 1]' })
    expect(screen.queryByRole('button', { name: '[병 이름 2]' })).toBeNull()
    fireEvent.change(screen.getByLabelText('쓰임'), { target: { value: 'search' } })
    expect(screen.getByRole('button', { name: '[병 이름 2]' })).toBeTruthy()
  })

  it('UT-CMAC-01 비슷한 코드를 보고 사람이 잇고 뗀다', async () => {
    const rare = { source: 'rare', code: 'H1', name: '[코드 이름 1]', special: '' }
    const plain = { source: 'disease', code: 'Z00', name: '[코드 이름 2]', special: '' }
    let linked = false
    const calls = server((c) => {
      if (!c.url.endsWith('/codes')) return undefined
      if (c.method === 'PUT') linked = Boolean(c.body?.on)
      const conditions = fx.lists.conditions.map((x) =>
        x.id === 'c1' ? { ...x, codes: Number(linked), first_by_code: linked } : x,
      )
      return {
        linked: linked ? [rare] : [],
        candidates: linked ? [plain] : [rare, plain],
        lists: { ...fx.lists, conditions },
      }
    })
    at('/community')
    render(<Shell />)
    fireEvent.click(await screen.findByRole('button', { name: '[병 이름 1]' }))
    fireEvent.click(screen.getByText('병 이름과 코드 잇기 ›'))
    fireEvent.click(await screen.findByLabelText('[코드 이름 1] 잇기'))
    await screen.findByText('이었어요.')
    expect(last(calls)).toMatchObject({
      url: '/community/conditions/c1/codes',
      method: 'PUT',
      body: { source: 'rare', code: 'H1', on: true },
    })
    expect(screen.getByText('등급 첫째 · 코드')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('[코드 이름 1] 떼기'))
    await screen.findByText('뗐어요.')
    expect(last(calls).body).toMatchObject({ on: false })
  })

  it('UT-CMA8-01 스위치는 법률 검토 확인과 까닭이 있어야 켜진다', async () => {
    const calls = server()
    at('/community/guard')
    render(<Shell />)
    const box = await screen.findByLabelText('스위치')
    fireEvent.click((await within(box).findAllByText('켜기'))[0])
    const edit = screen.getByLabelText('모임 열기 고치기')
    const on = within(edit).getByRole('button', { name: '켜기' }) as HTMLButtonElement
    fireEvent.change(within(edit).getByLabelText('이유 (필수)'), { target: { value: '시범' } })
    expect(on.disabled).toBe(true)
    // 검토 전에도 여는 스위치라 '마쳤어요'라고 적게 하지 않는다
    expect(within(edit).queryByText(/법률 검토를 마쳤어요/)).toBeNull()
    fireEvent.click(within(edit).getByRole('checkbox', { name: /마치기 전에 여는 것일 수 있음/ }))
    fireEvent.click(on)
    await waitFor(() => expect(last(calls).url).toBe('/community/settings/cm_open'))
    expect(last(calls).body).toEqual({ value: 1, reason: '시범', confirm: true, legal: true })
    // 저장 뒤 고치는 칸만 닫히고 화면은 그대로
    await waitFor(() => expect(screen.queryByLabelText('모임 열기 고치기')).toBeNull())
    expect(screen.getByLabelText('스위치')).toBeTruthy()
  })

  it('UT-CMA8-03 단계가 정한 값과 따로 고친 값을 나눠 보이고, 단계를 올릴 때는 법률 검토 확인이 있어야 한다', async () => {
    const stage = {
      key: 'cm_stage',
      label: '지금 단계',
      unit: '단계',
      value: 1,
      default: 1,
      lo: 1,
      hi: 3,
      switch: false,
    }
    const settings = [
      { ...stage, staged: false, fixed: false },
      ...fx.guard.settings.map((k) => ({
        ...k,
        staged: /cm_room_/.test(k.key),
        fixed: k.key === 'cm_room_active_max',
      })),
    ]
    const calls = server((c) => (/guard|settings/.test(c.url) ? { ...fx.guard, settings } : undefined))
    at('/community/guard')
    render(<Shell />)
    const box = await screen.findByLabelText('모임 설정값')
    await within(box).findByText(/따로 고침/)
    expect(within(box).getAllByText(/단계가 정함/)).toHaveLength(1)
    fireEvent.click(within(box).getByRole('button', { name: '지금 단계' }))
    const edit = screen.getByLabelText('지금 단계 고치기')
    fireEvent.change(within(edit).getByRole('spinbutton'), { target: { value: '2' } })
    fireEvent.change(within(edit).getByLabelText('이유 (필수)'), { target: { value: '열린 시범' } })
    const save = within(edit).getByRole('button', { name: '저장' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.click(within(edit).getByRole('checkbox'))
    fireEvent.click(save)
    await waitFor(() => expect(last(calls).url).toBe('/community/settings/cm_stage'))
    expect(last(calls).body).toEqual({ value: 2, reason: '열린 시범', confirm: true, legal: true })
  })

  it('UT-CMA8-04 설정값 표의 켜고 끄는 값은 숫자가 아니라 켬 · 끔으로 보이고 단추로 바꾼다', async () => {
    const pick = {
      key: 'cm_pick_open',
      label: '새 병 고르기 화면 열기',
      unit: '끔/켬',
      value: 0,
      default: 0,
      lo: 0,
      hi: 1,
      switch: false,
      staged: false,
      fixed: false,
    }
    const calls = server((c) =>
      /guard|settings/.test(c.url) ? { ...fx.guard, settings: [...fx.guard.settings, pick] } : undefined,
    )
    at('/community/guard')
    render(<Shell />)
    const box = await screen.findByLabelText('모임 설정값')
    const name = await within(box).findByRole('button', { name: pick.label })
    expect([...name.closest('tr')!.cells].slice(2).map((x) => x.textContent)).toEqual(['끔', '끔', '끔 · 켬'])
    fireEvent.click(name)
    const edit = screen.getByLabelText(`${pick.label} 고치기`)
    expect(within(edit).queryByRole('spinbutton')).toBeNull()
    fireEvent.change(within(edit).getByLabelText('이유 (필수)'), { target: { value: '모두에게' } })
    fireEvent.click(within(edit).getByRole('button', { name: '켜기' }))
    await waitFor(() => expect(last(calls).url).toBe('/community/settings/cm_pick_open'))
    expect(last(calls).body).toMatchObject({ value: 1, reason: '모두에게' })
  })

  it('UT-CMA8-02 시험해 보기는 걸린 까닭만 보여 준다', async () => {
    const calls = server((c) =>
      c.url === '/community/words/try' ? { hits: [{ kind: 'block', by: 'phone', word: '' }] } : undefined,
    )
    at('/community/guard')
    render(<Shell />)
    fireEvent.change(await screen.findByLabelText('시험할 글'), { target: { value: '아무 글' } })
    fireEvent.click(screen.getByText('시험'))
    expect(await screen.findByText('보낼 수 없는 글이에요')).toBeTruthy()
    expect(screen.getByText('막기 · 전화번호 모양')).toBeTruthy()
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(1)
  })
})
