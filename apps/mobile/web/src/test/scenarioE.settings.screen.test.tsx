// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { Display } from '../screens/Display'
import { MyInfo } from '../screens/Settings'
import { DEFAULT_LOOK, getLook, setLook } from '../ui/look'
import { getTextSize, setTextSize } from '../ui/textSize'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'
import { OFF } from './render'

/** 시나리오 단위 자동 시험(화면 X6 · 내 정보 X7 · 동의 거두기 · 기록 모두 지우기) */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const byId = (id: string) => screen.getByTestId(id)

describe('X6 화면', () => {
  it('UT-X6-02: 글자 크게 → 바로 커지고(html 표시) 앱을 다시 열어도(저장값) 유지', async () => {
    setLook({ ...DEFAULT_LOOK })
    setTextSize('normal')
    const { ctx, me } = await selfCtx()
    renderWith(<Display onBack={vi.fn()} />, ctx, me, me)
    await act(async () => {
      await settle()
    })
    await click(byId('X6-chip-size-large'))
    expect(document.documentElement.dataset.size).toBe('large')
    expect(getTextSize()).toBe('large')
  })
  it('UT-X6-03: 크게 보기 켬 → 크게 보기 표시가 html에 붙고 글자 크기 값보다 앞선다', async () => {
    setLook({ ...DEFAULT_LOOK })
    setTextSize('small')
    const { ctx, me } = await selfCtx()
    renderWith(<Display onBack={vi.fn()} />, ctx, me, me)
    await act(async () => {
      await settle()
    })
    await click(screen.getByText('크게 보기').closest('button') as HTMLElement)
    expect(getLook().large).toBe(true)
    expect('large' in document.documentElement.dataset).toBe(true)
    // 크게 보기는 글자 크기 칩과 따로 켜진다(글자 크기 값은 건드리지 않음)
    expect(getTextSize()).toBe('small')
    setLook({ ...DEFAULT_LOOK })
    setTextSize('normal')
  })
})

describe('X7 내 정보 · 동의 · 지우기', () => {
  async function granted() {
    const { ctx, me } = await selfCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    await people.consent(me, me, ['share', 'sensitive', 'overseas'], true)
    return { ctx, me }
  }
  it('UT-X7c-03: 동의 거두기 → 거둘게요 → 거둔 동의 경고 띠', async () => {
    const { ctx, me } = await granted()
    renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, me, me)
    await act(async () => {
      await settle()
    })
    expect(screen.queryByText(/거둔 동의가 있어/)).toBeNull()
    await click(screen.getAllByText('거두기')[0])
    await click(screen.getByText('거둘게요'))
    await waitFor(() => expect(screen.getByText(/거둔 동의가 있어/)).toBeTruthy())
  })
  it('UT-X7c-04: 거둔 동의 다시 동의 → 동의해요 → 경고 띠가 사라진다', async () => {
    const { ctx, me } = await granted()
    renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, me, me)
    await act(async () => {
      await settle()
    })
    await click(screen.getAllByText('거두기')[0])
    await click(screen.getByText('거둘게요'))
    await waitFor(() => expect(screen.getByText(/거둔 동의가 있어/)).toBeTruthy())
    // D-1221-04: 다시 동의하면 거둔 동안 적은 기록도 올라간다 — '이 폰에만 남아요'라고 하지 않는다
    expect(screen.getByText(/거둔 동의가 있어/).textContent).toContain('거둔 동안 이 폰에 적은 기록도 서버에 올라가')
    expect(screen.getByText(/거둔 동의가 있어/).textContent).not.toContain('이 폰에만 남아요')
    await click(screen.getByText('다시 동의'))
    expect(screen.getByText(/거둔 동안 이 폰에만 있던 기록도 함께 올라가/)).toBeTruthy()
    await click(screen.getByText('동의해요'))
    await waitFor(() => expect(screen.queryByText(/거둔 동의가 있어/)).toBeNull())
  })
  it('UT-X7e-02: 확인 체크 없이 → 모두 지우기 비활성', async () => {
    const { ctx, me } = await granted()
    renderWith(<MyInfo focus="erase" onBack={vi.fn()} />, ctx, me, me)
    await act(async () => {
      await settle()
    })
    await click(screen.getByText('내 기록 모두 지우기'))
    expect((screen.getByText('모두 지우기') as HTMLButtonElement).matches(OFF)).toBe(true)
    await click(screen.getByText('되살릴 수 없다는 것을 알아요'))
    expect((screen.getByText('모두 지우기') as HTMLButtonElement).disabled).toBe(false)
  })
  it('UT-X7e-03: 아이 기록 모두 지우기 → "지웠어요. m월 d일에 서버에서도 완전히 지워져요"', async () => {
    const { ctx, me } = await granted()
    const people = memoryPeople(ctx.store, ctx.me)
    const kid = await people.createOther({
      display_name: '별이',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    renderWith(<MyInfo focus="erase" onBack={vi.fn()} />, ctx, me, kid)
    await act(async () => {
      await settle()
    })
    await click(screen.getByText(/별이의 기록 모두 지우기/, { selector: 'button' }))
    await click(screen.getByText('되살릴 수 없다는 것을 알아요'))
    await click(screen.getByText('모두 지우기'))
    await waitFor(() => expect(screen.getByText(/지웠어요\. \d+월 \d+일에 서버에서도 완전히 지워져요/)).toBeTruthy())
  })
})
