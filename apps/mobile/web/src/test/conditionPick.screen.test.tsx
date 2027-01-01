// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noteSwitches } from '../app/switches'
import { conditionDemo } from '../data/conditionDemo'
import { setConditionApi } from '../data/conditionList'
import { readNotes } from '../data/personConditions'
import { MyInfo } from '../screens/Settings'
import { Onboarding } from '../screens/Onboarding'
import { makeCtx, OFF, phoneBack, renderWith, type Ctx } from './render'

/** 병 이름 넣기(COM-2, 명세 v4.109 OP7 · OP7k · OP7s · OP7n · OP7q · CMD1 · CMD2 · X7h). 병 이름은 지어낸 것만 */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const id = (x: string) => screen.getByTestId(x)
const all = (x: string) => screen.queryAllByTestId(x)
const click = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const tap = (x: string) => click(id(x))
const type = async (x: string, value: string) => {
  await act(async () => {
    fireEvent.change(id(x), { target: { value } })
  })
}
const row = (x: string, text: string) => all(x).find((e) => e.textContent?.includes(text))!
const sent = vi.fn(async () => ({ status: 204, data: null }))
const list = conditionDemo()
const YEAR = new Date().getFullYear()

beforeEach(() => {
  noteSwitches({ cond_pick: true })
  sent.mockClear()
  setConditionApi(sent as never, list)
})
afterEach(() => setConditionApi(null))

async function toOP7(born = YEAR - 40) {
  const r = renderWith(<Onboarding onDone={vi.fn()} />, makeCtx())
  for (const x of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next'])
    await tap(x)
  await type('OP2-year', String(born))
  await tap('OP2-chip-female')
  await tap('OP2-next')
  expect(at()).toBe('OP7')
  return r
}

describe('처음 시작 OP7', () => {
  it('스위치가 꺼져 있으면 지금 화면(칩 12개) 그대로', async () => {
    noteSwitches({ cond_pick: false })
    await toOP7()
    expect(id('OP7-condition')).toBeTruthy()
    expect(all('OP7-search')).toHaveLength(0)
  })

  it('UT-OP7-01: 찾기 칸 · 나이대 묶음 다섯과 더 보기 · 혼자면 이름 없이 묻는다', async () => {
    await toOP7()
    expect(screen.getByText('어떤 병으로 약을 먹나요?')).toBeTruthy()
    expect(all('OP7-group')).toHaveLength(5)
    expect(all('OP7-group')[0].textContent).toContain('암 · 혈액병 이름 12개')
    expect(id('OP7-more').textContent).toContain('심장 · 콩팥 · 폐, 호르몬 · 당뇨, 마음 · 잠, 여러 병을 함께')
    await tap('OP7-more')
    expect(all('OP7-group')).toHaveLength(9)
  })

  it('UT-OP7-02: 고르지 않고 넘어가면 병은 비어 있다', async () => {
    await toOP7()
    await tap('OP7-unknown')
    expect(at()).toBe('MN1')
  })

  it('UT-OP7k-01: 아이 · 청소년은 소아암 · 혈액이 맨 위', async () => {
    await toOP7(YEAR - 17)
    expect(screen.getByText('아이 · 청소년 묶음에서 고르기')).toBeTruthy()
    expect(all('OP7-group')[0].textContent).toContain('소아암 · 혈액')
  })

  it('UT-OP7-04 · UT-OP7-05: 안 고르고 [다음]을 누르면 알려 주고, 고르면 개수가 보이고 OP8로', async () => {
    await toOP7()
    expect(id('OP7-next').matches(OFF)).toBe(true)
    await tap('OP7-next')
    expect(at()).toBe('OP7')
    expect(screen.getByRole('status').textContent).toBe('병을 하나 골라 주세요')
    await click(all('OP7-group')[1]) // 묻지 않는 묶음
    expect(at()).toBe('CMD2')
    await click(all('CMD2-name')[0])
    await click(all('CMD2-name')[1])
    await tap('CMD2-next')
    expect(all('OP7-picked')).toHaveLength(2)
    expect(id('OP7-next').textContent).toBe('2개 골랐어요 · 다음')
    await click(all('OP7-picked')[0])
    expect(id('OP7-next').textContent).toBe('1개 골랐어요 · 다음')
    await tap('OP7-next')
    expect(at()).toBe('OP8')
  })

  it('CMD2: 여러 개 고름 · 안 고르면 알려 줌 · 폰 뒤로는 고르지 않고 돌아감 · 체크를 풀면 뺌', async () => {
    await toOP7()
    await click(all('OP7-group')[1])
    await tap('CMD2-next')
    expect(at()).toBe('CMD2')
    await click(all('CMD2-name')[0])
    expect(all('CMD2-name')[0].getAttribute('aria-checked')).toBe('true')
    await act(async () => void phoneBack())
    expect(at()).toBe('OP7')
    expect(all('OP7-picked')).toHaveLength(0)
    await click(all('OP7-group')[1])
    await click(all('CMD2-name')[0])
    await tap('CMD2-next')
    await click(all('OP7-group')[1])
    expect(all('CMD2-name')[0].getAttribute('aria-checked')).toBe('true')
    await click(all('CMD2-name')[0])
    await tap('CMD2-next')
    expect(all('OP7-picked')).toHaveLength(0)
  })

  it('UT-OP7q-01: 묻기로 정한 묶음이면 병마다 한 번 묻고, 답은 이 폰에만 남는다', async () => {
    const r = await toOP7()
    await click(all('OP7-group')[0])
    await click(all('CMD2-name')[0])
    await click(all('CMD2-name')[1])
    await tap('CMD2-next')
    expect(at()).toBe('OP7q')
    await tap('OP7q-next')
    expect(screen.getByRole('status').textContent).toBe('하나를 골라 주세요')
    await tap('OP7q-stage-done')
    await tap('OP7q-next')
    expect(at()).toBe('OP7q') // 두 번째 병
    expect(id('OP7q-stage-done').getAttribute('aria-checked')).toBe('false')
    await tap('OP7q-skip')
    expect(all('OP7-picked')).toHaveLength(2)
    // 이미 고른 병은 다시 묻지 않는다
    await click(all('OP7-group')[0])
    await tap('CMD2-next')
    expect(at()).toBe('OP7')
    await tap('OP7-next')
    await tap('OP8-next')
    await tap('OP8-next')
    for (const x of ['MN1-later', 'OP5a-alone']) await tap(x)
    const p = (await r.store.select('person', {}))[0]
    expect(JSON.parse(String(p.conditions))).toEqual([
      { name: '[병 이름 11]', year: YEAR - 1, id: 'demo-11' },
      { name: '[병 이름 12]', year: YEAR - 1, id: 'demo-12' },
    ])
    expect(readNotes(String(p.id))).toEqual({ 'demo-11': { stage: 'done' } })
    expect(sent).not.toHaveBeenCalledWith(expect.objectContaining({ method: 'POST' }))
  })

  it('UT-OP7-03: 목록을 못 받은 폰은 흔한 이름과 직접 적기로 이어 간다', async () => {
    setConditionApi(null)
    await toOP7()
    expect(screen.getByText('연결되면 목록이 보여요')).toBeTruthy()
    await tap('OP7-search')
    await type('OP7s-search', '[없는 병]')
    expect(at()).toBe('OP7n')
    await tap('OP7n-next')
    expect(id('OP7-picked').textContent).toBe('[없는 병] ×')
  })
})

describe('병 이름 찾기 OP7s · OP7n', () => {
  const find = async (q: string) => {
    await toOP7()
    await tap('OP7-search')
    expect(at()).toBe('OP7s')
    await type('OP7s-search', q)
  }

  it('UT-CMD2-02 · UT-OP7s-03: 넓은 말이면 이어진 이름을 모두 보이고, 사람이 하나를 눌러야 정해진다', async () => {
    await find('[찾는 말]')
    expect(screen.getByText('이 가운데 있나요? 4개')).toBeTruthy()
    expect(row('OP7s-hit', '11]').textContent).toContain('암 · 혈액 · 다른 이름 [찾는 말]')
    await tap('OP7s-next')
    expect(at()).toBe('OP7s')
    await click(row('OP7s-hit', '12]'))
    await tap('OP7s-next')
    expect(at()).toBe('OP7q')
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      '입원 치료 중이에요',
      '통원 치료 중이에요한 달에 한 번 이상',
      '통원 치료 중이에요한 달에 한 번보다 뜸하게',
      '치료를 마쳤어요',
    ])
    await tap('OP7q-stage-monthly')
    await tap('OP7q-next')
    expect(id('OP7-picked').textContent).toBe('[병 이름 12] ×')
    expect(sent).not.toHaveBeenCalledWith(expect.objectContaining({ method: 'POST' }))
  })

  it('UT-OP7n-01: 없는 이름은 적은 그대로 · 큰 묶음은 안 골라도 됨 · 보내기를 안 켜면 아무것도 안 감', async () => {
    await find('[적은 병 이름]')
    expect(at()).toBe('OP7n')
    expect(screen.queryByText('여러 병을 함께')).toBeNull()
    await tap('OP7n-next')
    expect(at()).toBe('OP7')
    expect(id('OP7-picked').textContent).toBe('[적은 병 이름] ×')
    expect(sent).not.toHaveBeenCalledWith(expect.objectContaining({ method: 'POST' }))
  })

  it('UT-OP7n-02: 보내기를 켜면 이름과 묶음만 간다', async () => {
    await find('[적은 병 이름]')
    await tap('OP7n-chip-adult-2')
    await tap('OP7n-send')
    await tap('OP7n-next')
    expect(sent).toHaveBeenCalledWith({
      method: 'POST',
      path: '/v1/community/names',
      body: { name: '[적은 병 이름]', cond_group_id: 'adult-2' },
    })
  })

  it('UT-CMD2-01: 목록에 있는 이름을 적은 대로 두려 하면 이어 드릴지 묻는다', async () => {
    await find('병 이름 40')
    await tap('OP7s-none')
    expect(at()).toBe('OP7n')
    await tap('OP7n-next')
    expect(screen.getByText('[병 이름 40]로 이어 드릴까요?')).toBeTruthy()
    await tap('OP7n-same')
    expect(id('OP7-picked').textContent).toBe('[병 이름 40] ×')
  })

  it('× 로 지우고, 뒤로는 앞 화면으로', async () => {
    await find('[적은 병 이름]')
    await tap('OP7n-clear')
    expect(at()).toBe('OP7s')
    await tap('OP7s-back')
    expect(at()).toBe('OP7')
  })
})

describe('내 정보 X7h → CMD1', () => {
  const OLD = [{ name: '[옛 병]', year: 2019 }]
  async function open(): Promise<Ctx> {
    const ctx = makeCtx()
    ctx.me.id = 'p1'
    await ctx.store.write('person', {
      id: 'p1',
      display_name: '하늘이',
      birth_year: YEAR - 40,
      relation: 'self',
      phone_kind: 'own',
      conditions: JSON.stringify(OLD),
    })
    renderWith(<MyInfo onBack={vi.fn()} focus="cond" />, ctx, 'p1', 'p1')
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))))
    return ctx
  }
  const saved = async (ctx: Ctx) => JSON.parse(String((await ctx.store.select('person', { id: 'p1' }))[0].conditions))

  it('UT-X7h-01 · UT-X7h-02 · UT-CMD1-01: 옛 병 이름과 해는 그대로 두고 더한다. 해는 나중에 적는다', async () => {
    const ctx = await open()
    expect(screen.getByText(/2019년 진단/)).toBeTruthy()
    await tap('X7h-add')
    expect(at()).toBe('CMD1')
    expect(all('CMD1-picked')).toHaveLength(0)
    await tap('CMD1-next') // 고른 것이 없으면 알려 줌
    expect(at()).toBe('CMD1')
    await click(all('CMD1-group')[1])
    await click(all('CMD2-name')[0])
    await tap('CMD2-next')
    expect(all('CMD1-picked')).toHaveLength(1)
    await tap('CMD1-next')
    expect(at()).toBe('X7h')
    expect(await saved(ctx)).toEqual([...OLD, { name: '[병 이름 23]', year: null, id: 'demo-23' }])
    expect(screen.getByText('처음 진단받은 해를 아직 안 적었어요')).toBeTruthy()
    await tap('X7h-year')
    await tap('TPY-ok')
    expect((await saved(ctx))[1].year).toBe(YEAR)
  })

  it('UT-CMD1-02: 관리자 웹에서 묶음이 바뀌어도 고른 병은 그대로', async () => {
    const ctx = await open()
    await act(async () =>
      setConditionApi(sent as never, {
        ...list,
        groups: list.groups.map((g) => ({ ...g, conditions: [] })),
      }),
    )
    expect(screen.getByText(/2019년 진단/)).toBeTruthy()
    expect(await saved(ctx)).toEqual(OLD)
  })

  it('건너뛰기는 아무것도 바꾸지 않는다', async () => {
    const ctx = await open()
    await tap('X7h-add')
    await click(all('CMD1-group')[1])
    await click(all('CMD2-name')[0])
    await tap('CMD2-next')
    await tap('CMD1-side')
    expect(at()).toBe('X7h')
    expect(await saved(ctx)).toEqual(OLD)
  })
})
