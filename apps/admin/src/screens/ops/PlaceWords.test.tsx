// @vitest-environment jsdom
// 아픈 곳 고르기(앱 명세 v4.110) N11 '아픈 곳 말': 말 고치기 · 숨기기 · 병에 잇기(출처 필수) · 옛 서버면 안 보임
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PlaceData } from '../../api/places'
import { PlaceWords } from './PlaceWords'

const DATA: PlaceData = {
  on: false,
  words: [
    {
      code: 'numb_hand',
      name: '손 저림',
      kid_name: '손이 찌릿찌릿해요',
      doc_words: ['감각이상', '저림'],
      find_words: ['손끝'],
      hold_kind: null,
      base_ord: null,
      fill_ord: null,
      ord: 3,
      enabled: true,
    },
  ],
  links: [],
  conditions: [{ id: 'c1', name: '[병 이름 1]' }],
  groups: [{ id: 'g1', band: 'adult', name: '[묶음 1]' }],
  drugs: { all: 10, read: 4 },
}
type Call = { url: string; method: string; body: Record<string, unknown> | null }
function server(body: unknown) {
  const calls: Call[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
    calls.push({
      url: String(url).replace('/admin/api', ''),
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
  })
  return calls
}
const open = async () => {
  render(<PlaceWords />)
  fireEvent.click(await screen.findByText('펴기'))
}
const off = (name: string, box: HTMLElement) =>
  (within(box).getByRole('button', { name }) as HTMLButtonElement).disabled

describe('아픈 곳 말', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('말을 고치고 숨긴다', async () => {
    const calls = server(DATA)
    await open()
    fireEvent.click(screen.getByRole('button', { name: '손 저림' }))
    const box = screen.getByLabelText('말 고치기')
    fireEvent.change(within(box).getByLabelText(/비슷한 말/), { target: { value: '손끝, , 찌릿' } })
    fireEvent.click(within(box).getByLabelText(/찾기와 권하기에 보임/))
    fireEvent.click(within(box).getByText('저장'))
    await screen.findByText('저장했어요.')
    expect(calls.at(-1)).toMatchObject({
      url: '/places/words/numb_hand',
      method: 'PUT',
      body: { name: '손 저림', find_words: ['손끝', '찌릿'], ord: 3, enabled: false },
    })
  })

  it('병에 이으려면 출처 주소가 있어야 한다', async () => {
    const calls = server(DATA)
    await open()
    fireEvent.click(screen.getByText('병에 잇기'))
    const box = screen.getByLabelText('이음 고치기')
    fireEvent.change(within(box).getByLabelText('병 · 묶음'), { target: { value: 'g:g1' } })
    fireEvent.change(within(box).getByLabelText('말'), { target: { value: 'numb_hand' } })
    expect(off('저장', box)).toBe(true)
    fireEvent.change(within(box).getByLabelText(/출처 주소/), { target: { value: 'https://example.org/a' } })
    expect(off('저장', box)).toBe(false)
    fireEvent.click(within(box).getByText('저장'))
    await screen.findByText('저장했어요.')
    expect(calls.at(-1)).toMatchObject({
      url: '/places/links',
      method: 'POST',
      body: { word_code: 'numb_hand', condition_id: null, cond_group_id: 'g1', rate: null },
    })
  })

  it('이음 csv는 무엇이 더해지는지 먼저 보여 주고, 더하기를 눌러야 저장한다', async () => {
    const calls = server({ ...DATA, result: { rows: 3, added: 2, skipped: 1 } })
    await open()
    fireEvent.click(screen.getByText('이음 csv 올리기'))
    const box = screen.getByLabelText('이음 csv 올리기')
    expect(off('더하기', box)).toBe(true)
    const f = new File(['대상,이름'], 'a.csv', { type: 'text/csv' })
    fireEvent.change(within(box).getByLabelText('이음 csv 파일'), { target: { files: [f] } })
    await within(box).findByText(/새로 잇기 2개 · 병 목록에 없어 건너뜀 1개/)
    expect(calls.at(-1)).toMatchObject({ url: '/places/links/import', body: { csv: '대상,이름', dry_run: true } })
    fireEvent.click(within(box).getByText('더하기'))
    await within(box).findByText('올렸어요. 새로 이은 말 2개예요.')
    expect(calls.at(-1)!.body).toEqual({ csv: '대상,이름', dry_run: false })
    expect(off('더하기', box)).toBe(true)
  })

  it('병 목록에 있는 줄이 하나도 없으면 까닭을 보이고 더하기를 막는다', async () => {
    server({ ...DATA, result: { rows: 95, added: 0, skipped: 95 } })
    await open()
    fireEvent.click(screen.getByText('이음 csv 올리기'))
    const box = screen.getByLabelText('이음 csv 올리기')
    const f = new File(['대상,이름'], 'a.csv', { type: 'text/csv' })
    fireEvent.change(within(box).getByLabelText('이음 csv 파일'), { target: { files: [f] } })
    await within(box).findByText(/병 목록 csv를 먼저 올려 주세요/)
    expect(off('더하기', box)).toBe(true)
  })

  it('이미 다 이은 파일은 비율과 출처를 맞출 수 있게 더하기가 열려 있다', async () => {
    server({ ...DATA, result: { rows: 95, added: 0, skipped: 0 } })
    await open()
    fireEvent.click(screen.getByText('이음 csv 올리기'))
    const box = screen.getByLabelText('이음 csv 올리기')
    const f = new File(['대상,이름'], 'a.csv', { type: 'text/csv' })
    fireEvent.change(within(box).getByLabelText('이음 csv 파일'), { target: { files: [f] } })
    await within(box).findByText(/새로 잇기 0개/)
    expect(off('더하기', box)).toBe(false)
  })

  it('이 자료를 모르는 서버면 칸이 없다', async () => {
    server({})
    const { container } = render(<PlaceWords />)
    await Promise.resolve()
    expect(container.textContent).toBe('')
  })
})
