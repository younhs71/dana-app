// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { LegalText } from '../screens/AppInfo'
import { SymptomRecord } from '../screens/Body'
import { PillFinder } from '../screens/DrugFind'
import { TakenTimeSheet } from '../screens/Dose'
import { MyInfo } from '../screens/Settings'
import { setLook } from '../ui/look'
import { makeCtx, renderWith } from './render'

/** 시험 지시문 v0.37 회신 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

async function family() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, people, me }
}

beforeEach(() => setLook({ view: 'all' }))

describe('v0.37', () => {
  it('D-114: 색은 두 가지까지, 셋째는 안내만', async () => {
    const { ctx, me } = await family()
    renderWith(<PillFinder onPick={vi.fn()} onClose={vi.fn()} />, ctx, me, me)
    const names = ['하얀', '노란', '주황']
    names.forEach((n) => fireEvent.click(screen.getByRole('button', { name: n })))
    const on = names.filter((n) => screen.getByRole('button', { name: n }).getAttribute('aria-pressed') === 'true')
    expect(on).toEqual(['하얀', '노란'])
    expect(screen.getByTestId('MD1b-color-max')).toBeTruthy()
  })

  it('D-108: 처리방침의 # · ## · - 는 글 모양으로', () => {
    const { container } = render(<LegalText body={'# 제목\n\n## 1. 무엇\n- 하나\n- 둘\n본문'} />)
    expect(container.querySelector('h2')?.textContent).toBe('제목')
    expect(container.querySelector('h3')?.textContent).toBe('1. 무엇')
    expect(container.querySelectorAll('li').length).toBe(2)
    expect(container.textContent).not.toContain('#')
  })

  it('D-106: 한 단계씩이면 S1을 곳 → 얼마나 → 언제 하나씩', async () => {
    const { ctx, me } = await family()
    setLook({ view: 'step' })
    renderWith(<SymptomRecord onBack={vi.fn()} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('S1-step').textContent).toContain('1/3')
    expect(screen.queryByText('얼마나')).toBeNull()
    fireEvent.click(document.querySelector('.tiles .tile')!)
    expect(screen.getByTestId('S1-step').textContent).toContain('2/3')
    expect(screen.queryByText('기록하기')).toBeNull()
    fireEvent.click(screen.getByTestId('S1-step-back'))
    expect(screen.getByTestId('S1-step').textContent).toContain('1/3')
  })

  it('D-115: 보기만 가족은 내 정보 칸이 꺼지고 까닭', async () => {
    const { ctx, people, me } = await family()
    const kid = await people.createOther({
      display_name: 'Mina',
      birth_year: 1990,
      relation: 'other',
      phone_kind: 'own',
    })
    const link = (await ctx.store.select('care_link', { person_id: kid, guardian_id: me }))[0]
    await ctx.store.write('care_link', { id: link.id, permission: 'view' })
    renderWith(<MyInfo onBack={vi.fn()} />, ctx, me, kid)
    await settle()
    expect(screen.getByTestId('X7-readonly').textContent).toContain('보기만이라 바꿀 수 없어요')
    expect((screen.getByLabelText('부르는 이름') as HTMLInputElement).closest('fieldset')?.disabled).toBe(true)
  })

  it('I-054: 먹은 시각 시트는 적힌 시각으로 열림', () => {
    const now = new Date('2026-12-07T09:00:00')
    render(
      <TakenTimeSheet
        dose={{ id: 'd', plannedAt: '2026-12-07T08:00', status: 'taken' } as never}
        current="2026-12-07T08:05:00"
        onPick={vi.fn()}
        onClose={vi.fn()}
        now={() => now}
      />,
    )
    expect(screen.getByTestId('C10-current').textContent).toContain('8:05')
    expect((screen.getByLabelText('먹은 시각 직접') as HTMLInputElement).value).toBe('08:05')
  })
})
